# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Purpose

`vigab.cc` is a private URL-shortener. It stores destination URLs in PostgreSQL, redirects `/<shortCode>` (or an alias) to the destination, tracks clicks with privacy-preserving analytics, and provides an authenticated dashboard for managing URLs, aliases, tags, stars, and QR-code downloads.

## Commands

```bash
pnpm install                 # install dependencies (pnpm@10.18.1 required)
pnpm dev                     # Next dev/Turbopack on port 6111
pnpm build                   # production build
pnpm check                   # Biome lint/format check
pnpm check:fix               # apply Biome fixes
pnpm exec biome ci .         # CI's Biome command
pnpm test                    # vitest run against embedded PostgreSQL (PGlite)
pnpm test:watch              # vitest watch mode
pnpm db:migrate              # apply the idempotent schema to the configured DB
```

CI runs `pnpm exec biome ci .`, `pnpm test` and `pnpm run build` with `SKIP_ENV_VALIDATION=true`. On Vercel the build command is `pnpm vercel-build`, which runs `pnpm db:migrate` after a successful production build; preview builds never migrate.

## Architecture

### Entry points

```text
src/app/[shortCode]/route.ts          cached lookup, 307 redirect, click recording after response
src/app/admin/page.tsx                session-gated dashboard
src/app/api/[...ts-rest]/route.ts     authenticated REST implementation, base path /api
src/app/auth/login/route.ts           OIDC PKCE S256 login redirect
src/app/auth/openiddict/route.ts      OIDC callback (also aliased at /auth/callback)
src/app/auth/logout/route.ts          session logout
src/app/session/route.ts              session inspection endpoint
src/app/api/route.tsx                 Scalar API docs at /api
src/app/openapi.json/route.ts         OpenAPI doc generated from contract
```

### Library

```text
src/lib/contract.ts          ts-rest routes — the API source of truth
src/lib/url-service.ts       all DB operations on urls/url_aliases/url_tags
src/lib/analytics-service.ts click recording + aggregated analytics queries
src/lib/analytics-schema.ts  Zod schemas for analytics tables
src/lib/geo.ts               country detection from request IP
src/lib/db.ts                pg.Pool singleton (serverless-tuned); ensureDatabaseInitialized()
src/lib/db-schema.ts         DATABASE_BOOTSTRAP_SQL: the whole idempotent schema
src/lib/url-cache.ts         Data Cache for redirect lookups + per-code invalidation
src/lib/auth.ts              OIDC (openid-client v6 + iron-session v9) and role/permission mapping
src/lib/api-auth.ts          REST API session/role authorization helper
src/lib/schemas.ts           Zod types for DB rows and API responses
src/lib/validations.ts       Zod input schemas (create, patch, tags)
src/lib/qr-config.ts         QR option source of truth
src/env.ts                   @t3-oss/env-nextjs validated env definition
src/hooks/urls.ts            TanStack Query hooks for the dashboard
```

### Change cascade

When changing an API: update `contract.ts` → `validations.ts`/`schemas.ts` → `url-service.ts` or `analytics-service.ts` → `src/app/api/[...ts-rest]/route.ts`. Schema changes go in `DATABASE_BOOTSTRAP_SQL` in `db-schema.ts` as idempotent SQL. Every mutation that changes which code resolves where must call `revalidateUrlCodes()` with the affected codes.

## Database

Uses `pg.Pool` with raw SQL; no ORM. Connection: `DB_URL` (or `DATABASE_URL`), or component vars `DB_HOST`/`DB_PORT`/`DB_USER`/`DB_PASS`/`DB_NAME`.

Tables and their cascade behaviour:

- `urls` — primary records; `url_aliases.url_id` and `url_tags.url_id` cascade on delete.
- `url_aliases` — alias codes pointing to a `urls` row.
- `url_tags` — tags per URL.
- `click_analytics_buckets` — aggregated click + unique-visitor counts per (url_id, alias_id, bucket_type, bucket_start). `alias_id = -2` tracks clicks from the bio page, `-1` is the link-wide scope, `0` is the primary code, and `>0` is a specific alias id.
- `click_country_analytics` — per-day country breakdown (no PII stored).
- `daily_unique_click_dedup` — transient HMAC hashes used for same-day unique dedup; purged after `DEDUP_RETENTION_DAYS` (1 day). IPs and User-Agents are **never written to any table**.

Schema changes go in `DATABASE_BOOTSTRAP_SQL` in `db-schema.ts` as idempotent SQL; there is no migration history. It runs via `pnpm db:migrate` (production Vercel builds run it after `next build`) and, outside Vercel, once at startup from `src/instrumentation.ts`. Code must therefore not query new tables during `next build`. `SKIP_ENV_VALIDATION` also skips startup initialization (suitable for builds, not runtime).

## Authentication and authorization

OIDC with PKCE `S256` (`openid-client` v6) and encrypted cookies (`iron-session` v9, default TTL 1 day via `SESSION_TTL_DAYS`) in `src/lib/auth.ts`. Supports both public and confidential clients (`OIDC_CLIENT_SECRET` optional), and maps `ROLES_CLAIM` (default `groups`) onto `admin`, `urls`, `bio`, and `viewer` roles. `ALLOWED_EMAILS` restricts which accounts can receive any role (and grants `admin` when no `ROLE_*` variables are set); with neither configured nobody receives a role. Roles are stored in the session at sign-in, so the TTL bounds how long a role revoked in the IdP keeps working.

For local dashboard work without OIDC, set `ALLOW_ANONYMOUS_LOCAL_ADMIN=true` while `NODE_ENV=development`. Both conditions are required; in production `/admin`, Server Actions (`src/lib/actions.ts`), and `/api/*` (`src/app/api/[...ts-rest]/route.ts`) always require an authenticated session with the appropriate `urls:read` / `urls:write` permissions and fail closed if OIDC is unconfigured.

## Routing and URL behaviour

- Static Next routes take precedence over `[shortCode]`.
- `getUrlByShortCode()` accepts both primary codes and alias codes.
- `next.config.ts` has a `beforeFiles` rewrite mapping `/` to `https://vigab-links.vercel.app`.
- Short URLs are always `https://${env.NEXT_PUBLIC_DOMAIN}/${short_code}`. `NEXT_PUBLIC_DOMAIN` is read from `process.env.DOMAIN` in `src/env.ts`; setting only `NEXT_PUBLIC_DOMAIN` is ineffective.
- Custom codes: 2–25 chars `[a-zA-Z0-9_-]`; `admin`, `api`, `auth`, `privacy`, `session`, `_next` are reserved for new codes/aliases/renames (`RESERVED_SHORT_CODES` in `validations.ts`). Generated codes: 8-char nanoid. Alias codes use the same validation and are checked against both primary codes and other aliases. Generated codes are redrawn up to 5 times on collision.
- `PUT`/`DELETE` on `/urls/:shortCode` targets the **primary** code; they do not work via alias.
- Click recording is fire-and-forget (`recordClickSafely` never throws; errors only log).

## Analytics

`AnalyticsService` (singleton `analyticsService`) is the only path for recording and querying clicks. It uses HMAC-SHA256 keyed with `ANALYTICS_HASH_SECRET` (falls back to `SESSION_SECRET`) to produce a daily rotating visitor hash — no cookies, no fingerprinting. `geo.ts` extracts the country from `CF-IPCountry` (or similar headers).

Tests live next to the code (`*.test.ts`). DB-backed tests use PGlite through `resetDatabase()` in `src/lib/test-postgres.ts`, which loads the real `DATABASE_BOOTSTRAP_SQL`.

## Environment

- Required for dashboard/API access (unless local anonymous dev bypass is active): `OIDC_URL`, `OIDC_CLIENT_ID`, `SESSION_SECRET` (min 32 chars). They are optional in the `env.ts` schema so builds and public redirects work without them; `/admin`, `/api`, and Server Actions fail closed at runtime when any is missing.
- Optional OIDC/roles: `OIDC_CLIENT_SECRET`, `OIDC_SCOPE` (default `openid profile email`), `OIDC_REDIRECT_URI`, `SESSION_TTL_DAYS` (default `1`), `ROLES_CLAIM` (default `groups`), `ROLE_ADMIN`, `ROLE_URLS`, `ROLE_BIO`, `ROLE_VIEWER`.
- Access policy (at least one required to sign in): `ALLOWED_EMAILS` (comma-separated), `ROLE_*`.
- Domain/port: `DOMAIN` (default `vigab.cc`), `PORT` (default `6111`).
- Database: `DB_URL` or `DATABASE_URL`; or component vars (default `DB_PORT=5432`).
- Optional: `ANALYTICS_HASH_SECRET` (preferred over reusing `SESSION_SECRET`), `GEO_COUNTRY_HEADER`.

## Conventions

- `@/` imports for `src/`, strict TypeScript, 2-space / no-semicolon / Biome formatting, ES5 trailing commas.
- `cn()` for conditional Tailwind class composition; reuse shadcn primitives from `src/components/ui/`.
- Biome explicitly excludes `src/app/globals.css` and `src/components/ui/*` — edit intentionally, expect no auto-formatting.
- Client-only code must be in `"use client"` components. The dashboard fetches `/api/...` directly; there is no generated API client.
- Do not edit `.next/`, `next-env.d.ts`, or `tsconfig.tsbuildinfo`.

## Before finishing

- Update every affected contract, validation, handler, service, and UI path.
- For URL/alias changes: verify primary-code and alias behaviour, collision handling, and redirect/click effects.
- Schema changes must be idempotent and compatible with existing databases.
- Run `pnpm exec biome ci .` and `pnpm build` (or state why either cannot run).
