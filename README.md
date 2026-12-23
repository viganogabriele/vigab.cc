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
  from the authenticated dashboard. Group them in projects, write notes, archive
  what is over, change many at once, copy a link with all its options, and find
  links that lead to the same address.
- **Paths and domains** — Codes can have a path (`/events/2027`), and the links
  can also open from other domains (`EXTRA_DOMAINS`), for all links or for one.
- **History** — Every change and deletion is kept for a year with its author,
  and can be undone. The dashboard also lists the addresses people asked for
  that do not exist, ready to become links.
- **Availability and access** — Click the status of a link to extend it, turn it
  off or bring it back; keep it online until tonight, for a week or between two
  dates; limit its clicks (1 makes a one-time link), protect it with a password
  and choose where it goes when it is not available.
- **Analytics** — See click volume, recent activity, and per-route aggregates.
  **Insights** compares all links with the period before, by project, and makes
  read-only reports to share without an account. You can leave your own visits
  out.
- **Conversions** — A link that tracks them adds `?vgb=<code>` to its
  destination. Your site then calls `POST /api/conversions` with
  `{"ref": "<value of vgb>", "event": "signup"}` and an API token that can do
  only that.
- **QR codes** — 12 ready looks, or your own: shapes, gradients, frames with a
  sentence, logo or photo, transparent background. As PNG, SVG or PDF, also on
  sheets of labels to cut. One link can have a code for each place, counted
  apart from the others and from clicks. The dashboard warns when a look is hard
  to scan. Codes without a link (Wi-Fi, contact, message) are made too.
- **Query strings and UTM** — `/code?utm_source=cv` reaches the destination, and
  the dashboard edits UTM parameters for you.
- **Link preview** — Add `+` to a short URL to see where it goes.
- **Social preview** — Choose the title, description and image that chats show
  for a link.
- **Destination rules** — Send visitors elsewhere by country, device, language,
  day and hour. Split them between several versions, show a page before the
  redirect, and name a spare address for when the destination breaks.
- **Bio pages** — A main page at `/` and others such as `/cv`, in one or two
  languages. Blocks include links, countdowns, the newest entry of a feed, and
  YouTube, Spotify and Cal.com embeds that load only when pressed. 19 styles, from
  plain to glass and 3D, whose parts can be mixed. Every card can have its own
  style, and show the cover of its link on a screen, a phone, a cube or a record
  in 3D. Pressing the photo shows the QR code of the page, in its colors.
  Galleries, questions, lists, events with a calendar file, maps, booking and PDF
  cards; a search, a menu and sections that open; cards for some visitors only
  (`?via=stage`).
- **Bio drafts and versions** — Work on a page without changing what visitors
  see, share a private preview, publish at a date, and go back to an older
  version. Start from a template, a copy or a file. A page can be unlisted,
  behind a password, or lead somewhere else for a while.
- **Messages and webhooks** — Slack, Discord, Telegram, ntfy or signed JSON when
  a link breaks, is about to end, or passes a round number of clicks, and a
  summary every week. Failed deliveries are tried again.
- **Everywhere else** — A bookmarklet, the share menu of Android, a browser
  extension, Raycast, a command line and an iPhone shortcut: see
  [`tools`](tools/README.md). `/badge/<code>.svg` is a badge for a README.
- **API tokens** — Give scripts limited, revocable access to the REST API.
- **Broken links** — A daily job finds destinations that stopped answering and
  marks them in the dashboard.
- **CSV** — Export links and daily statistics, and import up to 500 links at a
  time, also from Bitly, Short.io, Dub, Rebrandly and YOURLS. Exports do not contain passwords, so the import skips links that had one
  until you fill in a `password` column, and links with no clicks left. Text cells that start like a
  spreadsheet formula (`=`, `+`, `-`, `@`) are exported with a leading
  apostrophe, which the import removes.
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
# Required for sign-in. Generate each secret with: openssl rand -base64 48
SESSION_SECRET=
SESSION_TTL_DAYS=1
# Optional: a different secret for the visitor hashes of the analytics
ANALYTICS_HASH_SECRET=

# Daily job (broken links, expired visitor hashes), sent by Vercel Cron as a
# bearer token
CRON_SECRET=

# Optional: a token without scopes, for more GitHub requests (stars on the bio)
# GITHUB_TOKEN=
```

Then start the development server:

```bash
pnpm dev
```

Open `http://localhost:6111`. The development server listens only on this
machine; to reach it from the local network, run `pnpm dev -H 0.0.0.0`. With a
valid database configuration, the application creates and updates its required
tables on startup.

`DATABASE_URL` can be used instead of `DB_URL`; component-based PostgreSQL
variables (`DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASS`, and `DB_NAME`) are also
supported. `DOMAIN` is the value used when displaying and encoding short URLs. It
is read when the server runs, so a prebuilt image works with any domain.

`EXTRA_DOMAINS` (`go.example.com,example.org`) names other domains that point to
the same deployment. They open every short link; the dashboard and the bio pages
stay on `DOMAIN`. A link can also be made for one of them only: the same code
then leads elsewhere on the others.

The database connection is **not encrypted** unless you ask for it. When the
database is on another host, add `?sslmode=verify-full` to `DB_URL`, or set
`PGSSLMODE=verify-full` with the component variables. The server certificate
and its host name are then checked, and a server without TLS is refused.
`require` does the same with the installed `pg` version (stricter than in
`psql`); `no-verify` encrypts without checking the certificate. For a private
certificate authority, add `sslrootcert=/path/to/ca.crt` to `DB_URL`, or set
`NODE_EXTRA_CA_CERTS` in the environment of the process.

### Authentication

The `/admin` dashboard, Server Actions, and `/api` routes authenticate via OpenID
Connect (`openid-client` with PKCE `S256` and `iron-session` encrypted cookies).
Callback URLs default to `https://<DOMAIN>/auth/openiddict` (or
`http://localhost:6111/auth/openiddict` locally). Access is granted only by
an explicit policy: `ALLOWED_EMAILS` and/or `ALLOWED_SUBS` (comma-separated;
these accounts receive `admin` when no `ROLE_*` variables are set) and/or
`ROLE_*` variables (`ROLE_ADMIN`, `ROLE_URLS`, `ROLE_BIO`, `ROLE_VIEWER` read
from `ROLES_CLAIM`, default `groups`). An account must be on every allowlist that
is set and, with `ROLE_*`, also in a matching group. With no policy at all,
signed-in users receive no role.

`ALLOWED_SUBS` holds OIDC `sub` values. Use it when you share the IdP with other
people: the email claim is not a stable identifier, because it can change or be
unverified, while `sub` always means the same account. Read your own `sub` at
`/session` while signed in.

Roles are resolved at sign-in, so a role removed in the IdP stops working when
the session expires (`SESSION_TTL_DAYS`, default 1). An account removed from
`ALLOWED_EMAILS` or `ALLOWED_SUBS` loses access as soon as the new value is
deployed. To end all sessions at once, change `SESSION_SECRET`.

Example secrets (values starting with `replace-with`) count as not configured:
sign-in stays closed until you set a real `SESSION_SECRET`.

For local dashboard work without an IdP, set both `NODE_ENV=development` and
`ALLOW_ANONYMOUS_LOCAL_ADMIN=true`. This development-only opt-in bypasses the
session check locally and is strictly ignored in production.

## MCP server

AI agents can manage links and the bio page through `https://<DOMAIN>/api/mcp`
(Streamable HTTP). Sign-in goes through your OIDC provider, and the signed-in
user gets the same roles as in the dashboard.

One-time setup in [Pocket ID](https://pocket-id.org/docs/guides/apis):

1. Under **Configuration → Features**, turn on **APIs** and **Client ID
   metadata documents**.
2. Under **Configuration → OIDC → Allowed metadata document URLs**, add the
   URL of each client you use:

   | Client | Metadata document URL |
   | --- | --- |
   | Claude Code | `https://claude.ai/oauth/claude-code-client-metadata` |
   | claude.ai and Claude apps | `https://claude.ai/oauth/mcp-oauth-client-metadata` |
   | Codex | `https://chatgpt.com/oauth/codex/client.json` |
   | Antigravity | `https://antigravity.google/oauth/client-metadata.json` |
   | VS Code | `https://vscode.dev/oauth/client-metadata.json` |
   | OpenCode | `https://opencode.ai/oauth/opencode/client.json` |

3. Under **APIs**, add an API with resource URI `https://<DOMAIN>/api/mcp` and a
   permission with key `mcp`.
4. Give those clients access to the API **on behalf of people**, with the `mcp`
   permission: either one by one on its **Metadata documents** tab, or with
   **Allow all metadata document clients**, which covers every URL allowed in
   step 2.

Then add the server to your agent and sign in (replace `vigab.cc` with your
domain).

**Claude Code**

```bash
claude mcp add --transport http --scope user vigab https://vigab.cc/api/mcp
claude mcp login vigab               # over SSH or on a VM: add --no-browser
```

**claude.ai and Claude apps:** add `https://vigab.cc/api/mcp` as a custom
connector.

**Codex**

```bash
codex mcp add vigab --url https://vigab.cc/api/mcp
codex mcp login vigab                # over SSH or on a VM: add --no-browser
```

**Antigravity**

```bash
agy mcp add vigab https://vigab.cc/api/mcp
```

Then open `agy`, type `/mcp`, select `vigab` and choose **Authenticate**. To
edit the file yourself, add this under `mcpServers` in
`~/.gemini/config/mcp_config.json`:

```json
"vigab": { "serverUrl": "https://vigab.cc/api/mcp" }
```

**OpenCode**

```bash
opencode mcp add --url https://vigab.cc/api/mcp --global vigab
opencode mcp auth vigab
```

**VS Code:** run **MCP: Add Server** from the Command Palette, choose **HTTP**
and enter `https://vigab.cc/api/mcp`.

### Clients without a metadata document

Pocket ID does not register clients by itself, so create one for them:

1. Add a **public** OIDC client with PKCE and the callback URL
   `http://localhost:3334/oauth/callback`, and choose who can sign in to it.
2. On the API, give that client access **on behalf of people**, with `mcp`.
3. Run it through [`mcp-remote`](https://www.npmjs.com/package/mcp-remote) as a
   local (stdio) server, with your client ID:

```bash
npx -y mcp-remote@0.19.0 https://vigab.cc/api/mcp 3334 \
  --static-oauth-client-info '{"client_id":"<client-id>"}'
```

## Commands

```bash
pnpm dev                 # Start development server on 127.0.0.1:6111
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

Tell the app which proxy faces your visitors, because it cannot find out by
itself (see [Behind a proxy](#behind-a-proxy)):

| Setup | `GEO_COUNTRY_HEADER` | `CLIENT_IP_HEADER` |
| --- | --- | --- |
| Vercel alone, or Cloudflare as DNS only | `x-vercel-ip-country` | leave unset |
| Cloudflare proxy in front of Vercel | `cf-ipcountry` | `cf-connecting-ip` |

In the second setup, visitors who reach the deployment without Cloudflare, for
example at its `*.vercel.app` address, can write both headers themselves. Close
that way in, for example with a Vercel Firewall rule that accepts only
Cloudflare's addresses.

The redirect handler uses the Next.js Data Cache for successful lookups.
Changes made through the app invalidate the affected codes. GET requests
schedule counters and analytics after the response. HEAD requests return
the same redirect without recording a visit.

## Docker

```bash
pnpm docker:build
docker run --env-file .env.local -p 127.0.0.1:6111:6111 tmsu-cc
```

Keep `DOMAIN`, the OIDC callback URL (`/auth/openiddict`), and the public
deployment URL aligned.

### Behind a proxy

**Run the container behind a reverse proxy that overwrites or appends
`X-Forwarded-For`, and make the proxy the only way to reach it.** The command
above publishes the port on the local machine only; a proxy that runs in another
container needs a shared Docker network instead. The app uses the visitor's
address to limit password attempts and to estimate unique visitors. A container
exposed directly cannot tell visitors apart, because each of them can write any
address in `X-Forwarded-For`, and no setting can fix that.

| Setup | What to set |
| --- | --- |
| One reverse proxy (Caddy, nginx, Traefik) | Nothing: the app uses the last `X-Forwarded-For` entry, the one your proxy wrote. nginx writes it only with `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;`. |
| A CDN or load balancer, then a reverse proxy | `CLIENT_IP_HEADER` with the header in which the first one writes the visitor's address. Without it, the last entry is the address of the CDN, and its visitors share one limit. |
| Cloudflare proxy or Tunnel, with or without a reverse proxy | `CLIENT_IP_HEADER=cf-connecting-ip` and `GEO_COUNTRY_HEADER=cf-ipcountry`. Accept connections only from Cloudflare. |

- When `CLIENT_IP_HEADER` is set, the app reads nothing else, and takes the first
  value if the header holds a list. Name only a header that your proxy always
  overwrites, not one it appends to.
- If that header is missing from the requests, for example because of a typing
  mistake, all visitors count as one address: five wrong passwords from anyone
  block a protected link for everybody until the 15-minute window ends, and
  unique visitors are told apart only by their browser.
- Without `GEO_COUNTRY_HEADER`, the app reads `CF-IPCountry` and then
  `X-Vercel-IP-Country`. If neither platform is in front, a visitor can send
  them and choose their own country: make the reverse proxy remove both, or set
  `GEO_COUNTRY_HEADER` to a header that it writes.

## Security and privacy notes

- Admins create API tokens in the dashboard. Send one as
  `Authorization: Bearer <token>` to `/api/*`. Only its SHA-256 is stored, and it
  keeps working until it expires or is revoked, even if the role of whoever
  created it changes. Tokens do not work on `/admin` or `/api/mcp`.
- `vercel.json` runs `/api/cron/check-links` once a day. It refuses to run until
  `CRON_SECRET` is set. Elsewhere, call it with
  `Authorization: Bearer <CRON_SECRET>`. Checks never reach private addresses.
- Analytics derives a daily visitor hash server-side and does not require
  cookies; configure `ANALYTICS_HASH_SECRET` for a dedicated stable secret.
- The privacy page promises to delete visitor hashes within 24-48 hours. The
  first visit of each UTC day deletes the expired ones. On a site without visits
  only the daily job does it, so on Vercel `CRON_SECRET` is part of that promise.
  Other servers also delete them just after every UTC midnight.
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

### Rolling back bio card customization

Finish deploying the new readers before saving fixed light or dark schemes or
pictures on links and embeds. Older releases reject pages with those values.
Before a rollback, pause edits and use the current editor to restore affected
schemes to Theme or Auto and remove link and embed pictures, including their
alt text. Keep a backup if you want to restore them later. If an older release
reported a failed rename, check the stored slug before retrying and invalidate
both page paths.
