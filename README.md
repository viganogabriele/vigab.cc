# vigab.cc

> A self-hosted URL shortener with an authenticated dashboard, first-class
> aliases, QR codes, and privacy-conscious click analytics.

`vigab.cc` turns long URLs into short, memorable links and provides the tools to
manage them over time. It is intentionally small in scope, but built as a
production-minded full-stack application: typed API contracts, runtime
validation, PostgreSQL persistence, OpenID Connect authentication, and generated
API documentation all live in one codebase.

## Highlights

- Create generated or custom short codes and keep multiple aliases for a link.
- Organise links with tags and stars; manage everything from a responsive
  dashboard.
- Track clicks, last activity, and aggregated analytics without cookies.
- Produce downloadable plain or styled QR codes directly in the browser.
- Publish a typed REST API with live Scalar docs at `/api` and OpenAPI JSON at
  `/openapi.json`.
- Run it with PostgreSQL locally or as a small standalone Docker image.

## Why this project

This is a practical exercise in shipping and evolving a focused product rather
than a demo. The application keeps its data model explicit, owns its SQL, and
uses a single API contract to drive validation, handlers, and documentation.
That makes the codebase easy to inspect, change, and operate.

### Technical decisions at a glance

| Area | Choice | Why |
| --- | --- | --- |
| Front end | Next.js 15, React 19, TypeScript | A modern, typed full-stack application with App Router. |
| API | ts-rest + Zod | One contract for request validation, responses, and OpenAPI output. |
| Data | PostgreSQL + `pg` | Direct SQL and a transparent schema—no ORM or migration framework required. |
| Auth | OpenID Connect (`openid-client` + `iron-session`) | Standards-based PKCE sign-in (Pocket ID / OpenIddict) with encrypted session cookies and role mapping. |
| UI | Tailwind CSS, shadcn/ui, TanStack Query | Accessible primitives and responsive, cache-aware client interactions. |
| Analytics | Server-side, aggregated events | Useful link insights without cookie-based tracking. |

## Features

- **Short links and aliases** — Resolve a primary short code or any alias to
  the same destination; clicks are counted on the owning link.
- **Link management** — Create, rename, delete, tag, star, and search links
  from the authenticated dashboard.
- **Analytics** — See click volume, recent activity, and per-route aggregates.
- **QR codes** — Generate canvas-based QR codes with plain/styled and
  white/transparent variants.
- **API-first design** — Browse and try the REST API at `/api`; consume its
  generated OpenAPI document at `/openapi.json`.

## Architecture

```text
Browser dashboard ──► Next.js routes / ts-rest handler ──► UrlService ──► PostgreSQL
        │                         │                              │
        └── TanStack Query        └── OpenAPI + Scalar docs      └── URLs, aliases, tags, analytics

Short-link request ──► /[shortCode] ──► resolve code or alias ──► 307 redirect ──► count click after response
```

`src/lib/contract.ts` is the API source of truth. `UrlService` owns database
access, while Zod validates data at API and database boundaries. Database setup
and compatible schema updates run on application startup.

## Getting started

### Prerequisites

- Node.js 24+
- pnpm 10+
- PostgreSQL
- An OpenID Connect provider (such as [Pocket ID](https://pocket-id.org)) for dashboard sign-in

### Install and run

```bash
git clone <repository-url>
cd vigab.cc
pnpm install
```

Create `.env.local`:

```env
NODE_ENV=development
PORT=6111
DOMAIN=localhost:6111

DB_URL=postgresql://user:password@localhost:5432/vigab

OIDC_URL=https://auth.vigab.cc
OIDC_CLIENT_ID=...
# Optional: omit for public PKCE clients, set for confidential clients
OIDC_CLIENT_SECRET=...
SESSION_SECRET=replace-with-at-least-32-random-characters
SESSION_TTL_DAYS=1
ANALYTICS_HASH_SECRET=replace-with-a-different-long-random-secret
```

Then start the development server:

```bash
pnpm dev
```

Open `http://localhost:6111`. With a valid database configuration, the
application creates and updates its required tables on startup.

`DATABASE_URL` can be used instead of `DB_URL`; component-based PostgreSQL
variables (`DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASS`, and `DB_NAME`) are also
supported. `DOMAIN` is the value used when displaying and encoding short URLs;
setting `NEXT_PUBLIC_DOMAIN` by itself is not sufficient in this project.

### Authentication

The `/admin` dashboard, Server Actions, and `/api` routes authenticate via OpenID
Connect (`openid-client` with PKCE `S256` and `iron-session` encrypted cookies).
Callback URLs default to `https://<DOMAIN>/auth/openiddict` (or
`http://localhost:6111/auth/openiddict` locally). Access is granted only by
an explicit policy: `ALLOWED_EMAILS` (comma-separated; these accounts receive
`admin` when no `ROLE_*` variables are set) and/or `ROLE_*` variables
(`ROLE_ADMIN`, `ROLE_URLS`, `ROLE_BIO`, `ROLE_VIEWER` read from `ROLES_CLAIM`,
default `groups`). With neither, signed-in users receive no role. Roles are
resolved at sign-in, so a role removed in the IdP stops working when the
session expires (`SESSION_TTL_DAYS`, default 1).

For local dashboard work without an IdP, set both `NODE_ENV=development` and
`ALLOW_ANONYMOUS_LOCAL_ADMIN=true`. This development-only opt-in bypasses the
session check locally and is strictly ignored in production.

## Commands

```bash
pnpm dev                 # Start development server on port 6111
pnpm build               # Create a production build
pnpm start               # Serve the production build
pnpm check               # Run Biome checks
pnpm check:fix           # Apply Biome fixes
pnpm test                # Run Vitest with embedded PostgreSQL (PGlite)
pnpm db:migrate          # Initialize or upgrade the configured database
pnpm docker:build        # Build the Docker image
```

For CI builds that do not have runtime secrets available, use
`SKIP_ENV_VALIDATION=true`. Do not use it in production: it also disables the
startup database initialization.

## Vercel deployment

Use `pnpm vercel-build` for Vercel builds. It runs the idempotent database
migration after a successful production build. Preview builds expect an
initialized database and never run schema changes. To prepare a separate
preview database, run `pnpm db:migrate` with its environment loaded.
Docker and local development still initialize the database at startup.

The redirect handler uses the Next.js Data Cache for successful lookups.
Changes made through the app invalidate the affected codes. GET requests
schedule counters and analytics after the response. HEAD requests return
the same redirect without recording a visit.

## Docker

```bash
pnpm docker:build
docker run --env-file .env.local -p 6111:6111 tmsu-cc
```

Keep `DOMAIN`, the OIDC callback URL (`/auth/openiddict`), and the public
deployment URL aligned.

## Security and privacy notes

- Analytics derives a daily visitor hash server-side and does not require
  cookies; configure `ANALYTICS_HASH_SECRET` for a dedicated stable secret.
- Never commit `.env.local`, OAuth secrets, or database credentials.
- The dashboard, Server Actions, and `/api/*` endpoints enforce session and
  role permissions (`urls:read` / `urls:write`) in application code and fail
  closed in production if OIDC is not configured.

## Project lineage and credits

This project is based on the original URL shortener by
[ToTo04](https://github.com/ToTo04). It was then developed from the version
made for [PoliNetwork](https://github.com/polinet.cc).

The current iteration is maintained and expanded by **Gabriele**. It is built
through an AI-assisted, hands-on development workflow using **Claude** and
**Codex** as tools; product direction, implementation choices, reviews, and
responsibility remain with the maintainer.

The project acknowledges its upstream work clearly and aims to keep that
lineage visible as it evolves.

## License

MIT
