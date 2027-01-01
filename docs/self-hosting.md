# Self-hosting

Everything needed to run vigab.cc in production. For a first look on your own
machine, the [quick start](../README.md#quick-start) is enough.

- [Requirements](#requirements)
- [Configuration](#configuration)
- [Database](#database)
- [Authentication](#authentication)
- [Docker](#docker)
- [Behind a proxy](#behind-a-proxy)
- [Vercel deployment](#vercel-deployment)
- [Security and privacy notes](#security-and-privacy-notes)
- [Rolling back bio card customization](#rolling-back-bio-card-customization)

## Requirements

- PostgreSQL
- An OpenID Connect provider, such as [Pocket ID](https://pocket-id.org), for
  dashboard sign-in
- Docker, or Node.js 24+ with pnpm 10+

## Configuration

[`.env.example`](../.env.example) lists every variable with its meaning. A
minimal production setup:

```env
DOMAIN=links.example.com
DB_URL=postgresql://user:password@db.example.com:5432/vigab?sslmode=verify-full

OIDC_URL=https://auth.example.com
OIDC_CLIENT_ID=...
# Omit for public PKCE clients, set for confidential clients
OIDC_CLIENT_SECRET=...

# Generate each secret with: openssl rand -base64 48
SESSION_SECRET=
ANALYTICS_HASH_SECRET=
CRON_SECRET=

# Who can sign in: see Authentication
ALLOWED_EMAILS=you@example.com
```

For CI builds that do not have runtime secrets available, use
`SKIP_ENV_VALIDATION=true`. Do not use it in production: it also disables the
startup database initialization.

## Database

The application creates and updates its tables on startup, except on Vercel (see
below). To do it by hand, run `pnpm db:migrate`.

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

## Authentication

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

With `ALLOWED_EMAILS`, the provider must supply boolean `email_verified: true`
alongside the address in the same response (UserInfo takes precedence, and MCP
uses UserInfo). Before upgrading, check this or switch to `ALLOWED_SUBS` alone.
Existing email-based sessions must sign out and sign back in after upgrading.

`ALLOWED_SUBS` holds OIDC `sub` values. Use it when you share the IdP with other
people: the email claim is not a stable identifier, because it can change or be
unverified, while `sub` always means the same account. Read your own `sub` at
`/session` while signed in.

Roles are resolved at sign-in, so a role removed in the IdP stops working when
the session expires (`SESSION_TTL_DAYS`, default 1). Set `SESSION_TTL_MINUTES`
(5–1440) to override the lifetime for new sessions. An account removed from
`ALLOWED_EMAILS` or `ALLOWED_SUBS` loses access as soon as the new value is
deployed. To end all sessions at once, change `SESSION_SECRET`.

Example secrets (values starting with `replace-with`) count as not configured:
sign-in stays closed until you set a real `SESSION_SECRET`.

For local dashboard work without an IdP, set both `NODE_ENV=development` and
`ALLOW_ANONYMOUS_LOCAL_ADMIN=true`. This development-only opt-in bypasses the
session check locally and is strictly ignored in production.

## Docker

Every push to `main` publishes an image to the GitHub Container Registry:

```bash
docker run --env-file .env -p 127.0.0.1:6111:6111 \
  ghcr.io/viganogabriele/vigab.cc:latest
```

To build it yourself, run `pnpm docker:build` and use the image `vigab-cc`. Inside
a container `localhost` is the container itself, so `DB_URL` needs the host name
of the database.

Keep `DOMAIN`, the OIDC callback URL (`/auth/openiddict`), and the public
deployment URL aligned.

## Behind a proxy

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

## Conversions

A link that tracks conversions adds `?vgb=<code>` to its destination. Your site
then calls `POST /api/conversions` with
`{"ref": "<value of vgb>", "event": "signup"}` and an API token that can do only
that.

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

## Rolling back bio card customization

Finish deploying the new readers before saving fixed light or dark schemes or
pictures on links and embeds. Older releases reject pages with those values.
Before a rollback, pause edits and use the current editor to restore affected
schemes to Theme or Auto and remove link and embed pictures, including their
alt text. Keep a backup if you want to restore them later. If an older release
reported a failed rename, check the stored slug before retrying and invalidate
both page paths.

### JSON request limits

REST writes reject JSON arrays with more than 4,096 entries or bodies with
more than 75,000 total object properties and array entries (HTTP 413). Only
`/bio/folders/restore` takes longer arrays, up to that total.
These limits apply after JSON parsing. Configure a request byte limit at the
reverse proxy as well, allowing room for uploads: images sent as raw bytes can
take 4 MiB.
