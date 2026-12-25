# AGENTS.md

`CLAUDE.md` is the complete guide to the architecture and the rules, for every
agent and for people: read it before you change something. This file is a summary.

## Purpose

`vigab.cc` is a self-hosted URL shortener and link-in-bio that anyone can
install: what a site shows comes from its settings, never from the code
(`src/lib/project.ts` holds the name of the project). It stores destination URLs in
PostgreSQL, redirects `/<shortCode>` (or an alias) to the destination, counts
clicks, and provides an authenticated dashboard for managing URLs, aliases,
tags, stars, and QR-code downloads. Its API contract also generates OpenAPI
documentation.

## Stack and commands

- Node.js 24 (used by CI and `Dockerfile`), TypeScript, Next.js 15 App Router,
  React 19, and Turbopack.
- PostgreSQL through `pg` and raw SQL; there is no ORM or external migration
  tool.
- `openid-client` v6 + `iron-session` v9 for OIDC PKCE authentication,
  `@ts-rest/*` for the API contract/handler, Zod for validation, TanStack Query
  for dashboard fetching, and Tailwind CSS 4 + shadcn/Radix UI.
- pnpm is required: the pinned package manager is `pnpm@10.18.1`; keep
  `pnpm-lock.yaml` in sync with dependency changes.

```bash
pnpm install                 # install dependencies
pnpm dev                     # Next dev/Turbopack on 127.0.0.1:6111 (LAN: pnpm dev -H 0.0.0.0)
pnpm build                   # production build/Turbopack
pnpm start                   # serve the production build
pnpm check                   # Biome check (the package script has no path)
pnpm check:fix               # apply Biome fixes
pnpm exec biome ci .         # CI's Biome command
pnpm build:analyze           # bundle analysis; skips env validation
pnpm docker:build            # build the production image
pnpm docker:run              # run it, publishing 6111
```

Tests are next to the code (`*.test.ts`) and run with `pnpm test`, without a
database. CI runs `pnpm exec biome ci .`, `pnpm test` and `pnpm run build` with
`SKIP_ENV_VALIDATION=true`, then builds the image and uses it with
`scripts/smoke.mjs`.

## Layout and entry points

```
src/app/                         Next routes and root layout
  [shortCode]/route.ts            short links; all the logic is in lib/open-link.ts
  admin/layout.tsx                dashboard providers (Domain, React Query, Tooltip, Sonner)
  admin/page.tsx                  session-gated dashboard page
  api/[...ts-rest]/route.ts       authenticated REST implementation, base path /api
  api/health/route.ts             database-backed health endpoint
  api/icon/route.ts               SITE_LOGO rasterizer with default icon fallback
  api/mcp/route.ts                OIDC-authenticated MCP resource server
  auth/login/route.ts             OIDC PKCE S256 login redirect
  auth/openiddict/route.ts        OIDC callback (also aliased at /auth/callback)
  auth/logout/route.ts            session logout (POST from UI, CSRF-guarded GET)
  session/route.ts                current session inspection endpoint
  api/route.tsx                   Scalar API reference at /api
  openapi.json/route.ts           generated-at-request OpenAPI document
src/lib/
  contract.ts                     ts-rest route/request/response source of truth
  validations.ts, schemas.ts      Zod input and database/API shapes
  url-service.ts                  URL business logic and SQL operations
  db.ts                           Pool and ensureDatabaseInitialized()
  db-schema.ts                    idempotent bootstrap SQL (whole schema)
  url-cache.ts                    redirect Data Cache and per-code invalidation
  auth.ts                         OIDC client, iron-session, and role/permission mapping
  local-account.ts                single local admin account, setup code, and rate limits
  secret-files.ts                 `*_FILE` secret reader for Docker/Kubernetes
  site.ts, site-url.ts            runtime site origin, host, name, and alias URL builder
  startup.ts                      production startup checks and warnings
  api-auth.ts                     REST API session/role authorization helper
  qr-config.ts                    QR option source of truth
scripts/admin.ts                  CLI password reset for the local admin account
src/components/                  dashboard and feature components
src/components/ui/               shadcn-style primitive components
src/hooks/urls.ts                dashboard API-query hooks
src/env.ts                       validated environment definition
```

`src/app/admin/layout.tsx` installs `DomainProvider`, React Query, tooltip, and
Sonner providers. Interactive components are marked `"use client"`; routes and
service code run on the server. The dashboard calls `/api/...` directly with
`fetch`; it does not use a generated API client.

## API and data architecture

Treat `src/lib/contract.ts` as the API source of truth. When changing an API,
update the contract, Zod validation/schema, `UrlService` as needed, and the
matching implementation in `src/app/api/[...ts-rest]/route.ts`. The latter
uses `createNextHandler` with `basePath: "/api"`; `/openapi.json` is generated
from the contract and `/api` displays it through Scalar.

`UrlService` owns all database access. It validates database result shapes with
`URLRecord`/`URLRecords` before returning them. URL rows have a primary code,
destination, custom/starred flags, timestamps, and `click_count`; aliases live
in `url_aliases`; tags live in `url_tags`. `url_aliases.url_id` and
`url_tags.url_id` cascade on URL deletion.

## Database and migrations

`src/lib/db.ts` creates one lazy `pg.Pool`. It prefers `DB_URL` (also sourced
from `DATABASE_URL`) and otherwise uses `DB_HOST`, `DB_PORT`, `DB_USER`,
`DB_PASS`, and `DB_NAME`.

The whole schema is one idempotent script, `DATABASE_BOOTSTRAP_SQL` in
`src/lib/db-schema.ts` (`CREATE ... IF NOT EXISTS`, `ALTER TABLE ... ADD COLUMN
IF NOT EXISTS`, the legacy `urls.tag` backfill and the analytics tables). There
is no migration history. Put compatible, idempotent changes there and preserve
the ordering of dependent tables.

`pnpm db:migrate` applies it. On Vercel, `pnpm vercel-build` runs it after a
successful production build; preview builds never migrate, so a preview
database must be migrated by hand. Outside Vercel, `src/instrumentation.ts`
runs it once at startup. Code must not query new tables during `next build`.

`SKIP_ENV_VALIDATION` suppresses startup initialization as well as env
validation, so it is suitable for builds but not a substitute for a configured
runtime database. Tests run against PGlite via `src/lib/test-postgres.ts`.

## Authentication and authorization

Authentication uses OpenID Connect (`openid-client` v6 with PKCE `S256`) and
encrypted HTTP-only cookies (`iron-session` v9, `links_session`, default TTL
1 day via `SESSION_TTL_DAYS`) in `src/lib/auth.ts`. Both public PKCE clients
(`OIDC_CLIENT_SECRET` omitted) and confidential PKCE clients
(`OIDC_CLIENT_SECRET` set) are supported.

Role mapping from `ROLES_CLAIM` (default `groups`) supports `admin`, `urls`,
`bio`, and `viewer` via `ROLE_ADMIN`, `ROLE_URLS`, `ROLE_BIO`, and
`ROLE_VIEWER`. `ALLOWED_EMAILS` (comma-separated, case-insensitive) restricts
which accounts can receive any role; without `ROLE_*` variables those accounts
receive `admin`. `ALLOWED_SUBS` is the same gate on the OIDC `sub`; both must
match when both are set. With no policy configured, signed-in users receive no
role (fail closed). Roles are stored in the session at sign-in, so the session
TTL bounds how long a role revoked in the IdP keeps working; the two allowlists
are checked again on every request. Changing `SESSION_SECRET` ends all sessions.

A site without any `OIDC_*`, `ALLOWED_*` or `ROLE_*` variable uses one admin
account with a password instead (`src/lib/local-account.ts`): a setup code from the
server log protects its creation, failures are limited, and `scripts/admin.ts`
replaces a lost password. `LOCAL_SIGN_IN` turns it on or off.

In production, `/admin`, all Server Actions in `src/lib/actions.ts`, and all
`/api/*` handlers in `src/app/api/[...ts-rest]/route.ts` fail closed if
`SESSION_SECRET` or a way to sign in is missing. For local development without an IdP, set
`ALLOW_ANONYMOUS_LOCAL_ADMIN=true` with `NODE_ENV=development`.

## Routing, domains, aliases, clicks, and QR codes

- Static Next routes take precedence over `[shortCode]`; unknown top-level
  paths are looked up by `getUrlByShortCode()`. That method accepts either
  `urls.short_code` or a matching `url_aliases.alias_code`.
- Short URLs displayed and encoded by the UI are always
  `${siteUrl()}/${short_code}` (`src/lib/site.ts`), from `PUBLIC_URL` or `DOMAIN`.
  The address is known only to the server and only at runtime: client components
  call `useSiteUrl()` and `useDomain()` (`src/components/domain-provider.tsx`) and
  never import `@/env`. Never write `https://` before a host.
- A custom code has 1–4 path segments of 2–25 characters (`[a-zA-Z0-9_-]`,
  up to 160 chars total), and may be prefixed with `host:` for `EXTRA_DOMAINS`.
  Generated primary codes are eight-character `nanoid`s. Aliases use the same
  validation and are checked against both primary codes and other aliases.
  Database unique constraints remain the final guard; generated codes are drawn
  again on a collision. Reserved top-level codes and folder prefixes live in
  `RESERVED_SHORT_CODES` and `RESERVED_FOLDERS` in `src/lib/validations.ts`.
- Updating/deleting a URL targets a **primary** `short_code`; resolving an alias
  first and then calling these methods will not update/delete by alias. Alias
  tag endpoints resolve aliases to the owning URL first.
- `/<shortCode>` records the click after the response (`recordClickSafely()`).
  Failures only log errors, and never slow a visitor down.
- QR codes are drawn as SVG by our own renderer, `src/lib/qr-render.ts`, on the
  server and in the browser. `src/lib/qr-config.ts` is the option source of
  truth (schema and ready looks); `qr-files.ts` and `pdf.ts` make PNG and PDF
  only in the browser. `src/lib/qr.test.ts` keeps the looks scannable.

## Availability and bio pages

- `AvailabilityField` is the only control for when something is online:
  shortcuts, a sentence that says the result, and dates that can be typed.
  Links and bio blocks both use it, and its words come from
  `describeAvailability()` in `availability.ts`. `LinkStatus` is the button
  that shows and changes it for one link, in the list and in the bio editor.
- `DateTimePicker` takes typed dates ("tomorrow 18:00", "+3d", "25/12"):
  `parseWhen()` in `parse-when.ts`.
- A stored password is never shown, only that there is one. New ones need
  `MIN_PASSWORD_LENGTH` characters.
- On public pages, a link or social card disappears while its short link is
  outside its dates and has no fallback. `link_window` carries those dates to
  `selectVisibleBlocks()`; `LINK_ONLY` in `bio-service.ts` lists the block
  types. Every other card stays and only the editor warns.
- Client components of the bio page must not import `bio-page-view.module.css`:
  that ships the map of class names to the browser as a script. They take their
  names through a `classes` prop.
- Styles must differ in structure, not only in color. A theme is a set of look
  options in `BIO_THEME_DETAILS`, which reach the stylesheet as `data-*` on
  `.page`; never style by theme name. `group` sorts it in the picker. Mixed
  colors go through `--light` (0 or 1), so one rule serves both sides.
- `card-art.tsx` draws the art of cards without a picture and `scene.tsx` the
  backgrounds with depth, both without images. `BRAND_COLORS` must keep a white
  icon at 3:1, which a test checks.
- `depth: "tilt"` is the only option with its own script (`tilt.ts`), which
  `ClickTracker` loads after the page and only when motion is allowed. Animate
  only `transform` and `opacity`, and give everything that moves a still
  version.
- `next/og` knows no OKLCH, `color-mix()` or variables, so `bio-image-art.tsx`
  repeats every background with plain colors: a new background needs a drawing
  there too. Bump `PREVIEW_VERSION` when the image changes.

## Environment

Use `.env.local` locally; it is ignored. `docs/configuration.md` has every
variable and its default, and a test compares it with `src/env.ts`: add a row for
each new setting. A production server does not start without an address
(`PUBLIC_URL` or `DOMAIN`) and a database; `next build` needs none of them.

Never commit `.env`, `.env.local`, credentials, OAuth secrets, or database URLs.

## Conventions and generated files

Use `@/` imports for `src/`, strict TypeScript, Zod schemas at trust boundaries,
and existing 2-space/no-semicolon/Biome formatting. Biome organizes imports and
uses ES5 trailing commas. Keep client-only browser code inside client
components. Reuse `cn()` for conditional Tailwind class composition and the
existing shadcn primitives from `src/components/ui/`.

Do not manually edit generated/ignored build artifacts: `.next/`,
`next-env.d.ts`, or `tsconfig.tsbuildinfo`. `biome.jsonc` explicitly excludes
`src/app/globals.css` and `src/components/ui/*` from checks because they are
shadcn-modified; edit them only intentionally and do not expect Biome to format
or lint them.

## Before finishing

- Update every affected contract, validation, handler, service, and UI path.
- Check primary-code and alias behavior, including collision and redirect/click
  effects, for URL changes.
- Keep schema changes idempotent and compatible with existing databases.
- Run `pnpm exec biome ci .` and `pnpm build` (or state why either cannot run).
- Confirm no ignored build output or local environment files were added.
