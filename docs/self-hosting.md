# Self-hosting

One server program and one PostgreSQL database: no Redis, no other service.
Choose the way that suits you.

- [Docker Compose](#docker-compose), the quickest
- [HTTPS](#https)
- [Docker with your own database](#docker-with-your-own-database)
- [Node.js without Docker](#nodejs-without-docker)
- [Coolify, Dokploy, Railway and similar](#coolify-dokploy-railway-and-similar)
- [Vercel](#vercel)

Then: [behind a proxy](#behind-a-proxy), [daily jobs](#daily-jobs),
[backups](#backups), [upgrades](#upgrades),
[common problems](#common-problems) and [limits](#limits).

Every setting is in [Configuration](configuration.md), and the ways to sign in
are in [Signing in](sign-in.md).

## Docker Compose

You need Docker with Compose 2.24 or newer, on `amd64` or `arm64`.

```bash
mkdir links && cd links
curl -fsSLO https://raw.githubusercontent.com/viganogabriele/vigab.cc/main/compose.yaml
docker compose up -d
docker compose logs app
```

After a few seconds the log shows a setup code. Open <http://localhost:6111/admin>, type it, and choose
a username and a password.

The first start makes random secrets and keeps them in the volume `secrets`; the
data is in the volume `database`. Nothing has a password written in this
repository.

To change something, write it in a file named `.env` in the same folder, then run
`docker compose up -d` again.

### On your local network

```env
PUBLIC_URL=http://192.168.1.10:6111
LISTEN=0.0.0.0:6111
```

`PUBLIC_URL` is the address that people type, here the one of the computer that
runs Docker. Without HTTPS, anyone on the same network can read the password
while you type it: do this only at home or in another network you trust, never on
the internet.

## HTTPS

**With Compose.** Point the domain to your server, open the ports 80 and 443, and
write this in `.env`:

```env
DOMAIN=links.example.com
COMPOSE_PROFILES=https
```

`docker compose up -d` then also starts [Caddy](https://caddyserver.com), which
gets a certificate and renews it. The app itself stays reachable only from the
server.

**With a proxy you already have.** Leave `COMPOSE_PROFILES` out, and send the
domain to `127.0.0.1:6111`. For Caddy that is all:

```caddyfile
links.example.com {
  reverse_proxy 127.0.0.1:6111
}
```

For nginx, inside the `server` block with your certificate:

```nginx
location / {
  proxy_pass http://127.0.0.1:6111;
  proxy_set_header Host $host;
  proxy_set_header X-Forwarded-Host $host;
  proxy_set_header X-Forwarded-Proto $scheme;
  proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
  client_max_body_size 5m;
}
```

The host must arrive unchanged: the dashboard refuses changes that seem to come
from another site.

## Docker with your own database

```bash
docker run -d --name links --restart unless-stopped \
  --env-file .env -p 127.0.0.1:6111:6111 \
  ghcr.io/viganogabriele/vigab.cc:latest
```

with this `.env`:

```env
PUBLIC_URL=https://links.example.com
DB_URL=postgresql://user:password@db.example.com:5432/links?sslmode=verify-full
# openssl rand -base64 48
SESSION_SECRET=
```

Inside a container `localhost` is the container itself, so `DB_URL` needs the name
or the address of the database. The tables are created at the first start.

| Tag | What it is |
| --- | --- |
| `latest` | the last release |
| `0.2.0`, `0.2` | one release, or the last of a series |
| `main` | the last change, not released yet |

To build the image yourself: `docker build -t links .`

## Node.js without Docker

You need Node.js 24, pnpm 10 and PostgreSQL.

```bash
sudo useradd --system --home /srv/links --shell /usr/sbin/nologin links
git clone https://github.com/viganogabriele/vigab.cc.git /srv/links
cd /srv/links
git checkout "$(git describe --tags --abbrev=0)"   # the last release
pnpm install --frozen-lockfile
SKIP_ENV_VALIDATION=true pnpm build
cp -r public .next/standalone/
cp -r .next/static .next/standalone/.next/
mkdir -p .next/standalone/.next/cache
sudo chown -R links:links .next/standalone/.next/cache
```

Write the settings in `/etc/links.env`, readable only by root, as in
[Docker with your own database](#docker-with-your-own-database). A service for
systemd, in `/etc/systemd/system/links.service`:

```ini
[Unit]
Description=Short links
After=network-online.target postgresql.service
Wants=network-online.target

[Service]
User=links
WorkingDirectory=/srv/links/.next/standalone
EnvironmentFile=/etc/links.env
Environment=NODE_ENV=production PORT=6111 HOSTNAME=127.0.0.1
ExecStart=/usr/bin/node server.js
Restart=on-failure
NoNewPrivileges=true

[Install]
WantedBy=multi-user.target
```

The user needs to write in `/srv/links/.next/standalone/.next/cache`. Then
`systemctl enable --now links`, and `journalctl -u links` shows the setup code.

## Coolify, Dokploy, Railway and similar

There is no ready template: these are the settings that matter, and they were not
tried on each platform.

- **Platforms that run Compose files** (Coolify, Dokploy): use
  [`compose.yaml`](../compose.yaml) without the `https` profile, because the
  platform brings its own proxy. Set `PUBLIC_URL`, and send the domain to the
  service `app`, port 6111. Remove `ports` if the platform does not want them.
- **Platforms that run one image** (Railway and others): use
  `ghcr.io/viganogabriele/vigab.cc:latest`, add a PostgreSQL database, and set
  `PUBLIC_URL`, `DB_URL` and `SESSION_SECRET`. The port is in `PORT`.
- Health check: `/api/health`, which answers 200 when the database works too.
- Keep one instance (see [Limits](#limits)).
- Read [Behind a proxy](#behind-a-proxy) for the address of visitors.

## Vercel

1. Fork this repository and import the fork. `vercel.json` already has the build
   command and the daily job.
2. Add a PostgreSQL database, such as Neon, and set `DB_URL` (or `DATABASE_URL`).
3. Set `SESSION_SECRET`, `ANALYTICS_HASH_SECRET` and `CRON_SECRET`, each with its
   own output of `openssl rand -base64 48`.
4. Set `DOMAIN` if it is not the production domain of the project.
5. Deploy to production. The setup code is in the runtime logs after you open
   `/admin`.

Only production builds change the tables, after the build has worked. Previews
expect a database that is ready: for a separate one, run `pnpm db:migrate` with
its variables. Do not give previews the database of the real site.

Tell the app which proxy faces your visitors:

| Setup | `GEO_COUNTRY_HEADER` | `CLIENT_IP_HEADER` |
| --- | --- | --- |
| Vercel alone, or Cloudflare as DNS only | `x-vercel-ip-country` | leave unset |
| Cloudflare proxy in front of Vercel | `cf-ipcountry` | `cf-connecting-ip` |

In the second setup, visitors who reach the deployment without Cloudflare, for
example at its `*.vercel.app` address, can write both headers themselves. Close
that way in, for example with a Vercel Firewall rule that accepts only
Cloudflare's addresses.

## Behind a proxy

The app uses the address of visitors to limit password attempts and to estimate
unique visitors. **On the internet, run it behind a reverse proxy that writes
`X-Forwarded-For`, and make the proxy the only way in.** A server exposed directly
cannot tell visitors apart, because each of them can write any address in that
header. The limit for everybody together still holds.

| Setup | What to set |
| --- | --- |
| One reverse proxy (Caddy, nginx, Traefik) | Nothing: the app uses the last `X-Forwarded-For` entry, the one your proxy wrote. |
| A CDN or load balancer, then a reverse proxy | `CLIENT_IP_HEADER` with the header in which the first one writes the address of the visitor. Without it, the last entry is the address of the CDN, and its visitors share one limit. |
| Cloudflare proxy or Tunnel, with or without a reverse proxy | `CLIENT_IP_HEADER=cf-connecting-ip` and `GEO_COUNTRY_HEADER=cf-ipcountry`. Accept connections only from Cloudflare. |

- When `CLIENT_IP_HEADER` is set, the app reads nothing else. Name only a header
  that your proxy always overwrites, not one it appends to. If it is missing from
  the requests, all visitors count as one: five wrong passwords from anyone block
  a protected link for everybody for 15 minutes.
- **Countries** are known only when a proxy writes them in a header, as Cloudflare
  and Vercel do. Elsewhere they are “Unknown”: the app has no database of
  addresses, and never asks another service about a visitor.
- Without `GEO_COUNTRY_HEADER` the app reads `CF-IPCountry` and then
  `X-Vercel-IP-Country`. If neither platform is in front, a visitor can send them
  and choose a country: make the proxy remove both (the bundled `https` Caddy
  profile already does).

## Daily jobs

Once a day the app checks that destinations still answer, sends reminders and the
weekly report to webhooks, and deletes old data. A server does this by itself,
a few minutes after it starts and then every 24 hours.

On Vercel nothing runs between visits, so `vercel.json` calls
`/api/cron/check-links` instead. It needs `CRON_SECRET`: without it, a site with
no visits also keeps its last visitor hashes longer than the privacy page says.

## Backups

Everything is in the database, also pictures and PDFs. With Compose:

```bash
docker compose exec -T db pg_dump -U links -Fc links > links.dump
```

Keep `.env` too. The secrets do not need a backup: with new ones people have to
sign in again, and unique visitors of that day can count twice.

To restore, also on another server with an empty installation:

```bash
docker compose stop app
docker compose up -d --wait db
docker compose exec -T db pg_restore -U links -d links --clean --if-exists --no-owner --no-privileges < links.dump
docker compose up -d
```

Try it once before you need it.

## Upgrades

Read the [changelog](../CHANGELOG.md), make a backup, then:

```bash
docker compose pull
docker compose up -d
```

The tables are updated when the new version starts. To stay on a version until you
decide, set for example `VERSION=0.2.0`.

**To go back**, set `VERSION` to the one before and run `docker compose up -d`.
Changes of the tables only add things, so the version before usually still works;
the changelog says when it does not, and then you need the backup.

PostgreSQL itself does not upgrade between major versions (17 to 18) by changing
the image: make a backup, remove the volume, start the new one and restore.

## Common problems

**The container restarts over and over.** `docker compose logs app` names the
setting that is missing or wrong, and shows how to write it.

**`/admin` says that `SESSION_SECRET` is missing.** Set it to the output of
`openssl rand -base64 48`. Compose does this by itself.

**I sign in, and the page asks again.** The address in the browser is not the one in
`PUBLIC_URL` or `DOMAIN`. With an `https://` address the browser keeps the session
only over HTTPS.

**“Invalid Server Actions request”, or changes are refused.** The proxy changes the
host: see the nginx example in [HTTPS](#https).

**The database refuses the password after I started over.** The volume `database`
remembers the old one. `docker compose down -v` deletes **both volumes, with all
your links**, and starts from nothing.

**Links and QR codes show the wrong address.** Set `PUBLIC_URL` or `DOMAIN`, then
restart. Codes that are already printed keep the address they had.

**`/api` shows only a sentence.** The viewer of the API documentation is downloaded
from jsDelivr. Without internet, use `/openapi.json` with a viewer of your own.

**Is it healthy?** `curl http://localhost:6111/api/health` answers
`{"status":"ok"}` when the server and the database work.

## Limits

- **One instance.** Redirects and pages are kept in the memory of the server, and a
  change clears only its own copy. Two instances would work, but one could serve
  the old destination of a link for up to an hour. Vercel shares this memory, so
  there it is not a limit.
- **One admin** with a password; for more people use a provider.
- **No separate owners**: everyone with the same role sees the same links.
- The [MCP server](mcp.md) needs an OpenID Connect provider.
- **JSON request limits.** REST writes reject JSON arrays with more than 4,096
  entries or bodies with more than 75,000 total object properties and array
  entries (HTTP 413). Only `/api/bio/folders/restore` takes longer arrays, up to
  that total. These limits apply after JSON parsing: configure a request byte
  limit at the reverse proxy as well, allowing room for uploads.

## Security

- The dashboard, its actions and the API check the session and the role of every
  request, and stay closed when nothing is configured.
- API tokens are stored only as a SHA-256 hash. A token works until it expires or
  is revoked, also when whoever made it loses their role. It never opens the
  dashboard or the MCP server.
- Passwords are stored with scrypt.
- IP addresses and User-Agents of visitors are never written to the database. A
  keyed hash, different every day and for each link, recognizes repeat visits, and
  is deleted within 48 hours.
- Pages of other sites that the app reads by itself, such as feeds and
  destinations, can never be private addresses of your network.
- Found a problem? See [SECURITY.md](../SECURITY.md).

## Conversions

A link that tracks conversions adds `?vgb=<code>` to its destination. Your site
then calls `POST /api/conversions` with
`{"ref": "<value of vgb>", "event": "signup"}` and an API token that can do only
that.
