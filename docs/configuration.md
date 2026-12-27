# Configuration

Every setting is an environment variable. With Compose they go in a file named
`.env` next to `compose.yaml`; [`.env.example`](../.env.example) is a starting
point. Restart the server after a change (`docker compose up -d`).

**You need only two of them**: the address of the site and the database. Compose
sets the database for you.

A variable that holds a secret can also be read from a file: add `_FILE` to its
name and give the path, as in `SESSION_SECRET_FILE=/run/secrets/session`. This
works for the ones marked 📄.

## Address

| Variable | Default | Meaning |
| --- | --- | --- |
| `PUBLIC_URL` | – | The whole address where people open the site: `https://links.example.com`, or `http://192.168.1.10:6111` in a local network. This or `DOMAIN` is required. |
| `DOMAIN` | – | Only the host, such as `links.example.com`. It means HTTPS, except for `localhost`, `127.0.0.1` and `[::1]`. On Vercel it is the production domain of the project when you leave it out. |
| `EXTRA_DOMAINS` | – | More domains that point to the same server, separated by commas. Every short link opens on them too, and a link can be made for one of them only. The dashboard and the bio pages stay on the main one. |
| `PORT` | `6111` | Port the server listens on. |

The address ends up in copied links and in printed QR codes, so the server does
not guess it: without one it stops and says so.

## Database

| Variable | Default | Meaning |
| --- | --- | --- |
| `DB_URL` 📄 | – | `postgresql://user:password@host:5432/name`. `DATABASE_URL` 📄 is read too. |
| `DB_HOST` | – | Instead of `DB_URL`, in parts. |
| `DB_PORT` | `5432` | |
| `DB_NAME` | – | |
| `DB_USER` | – | |
| `DB_PASS` 📄 | – | |

The connection is **not encrypted** unless you ask for it. For a database on
another host add `?sslmode=verify-full` to `DB_URL`, or set
`PGSSLMODE=verify-full` with the separate variables: the certificate of the
server and its host name are then checked. `no-verify` encrypts without checking
the certificate. For a private certificate authority add
`sslrootcert=/path/to/ca.crt` to `DB_URL`, or set `NODE_EXTRA_CA_CERTS`.

## Name and looks

| Variable | Default | Meaning |
| --- | --- | --- |
| `SITE_NAME` | the host | Name in titles, on the sign-in page and in the installed app. |
| `SITE_DESCRIPTION` | – | Description for search engines and chats. |
| `SITE_LOGO` | a neutral icon | A square picture for the dashboard, the browser tab and QR codes: an `https://` address, a `data:` URL, or the path of a file on the server. PNG, JPEG, WebP and SVG work. |
| `SOURCE_URL` | this repository | Where the source code of your copy is. Set it if you change the program: its [license](../README.md#license) asks you to offer the changed code to the people who use the site. |

## Privacy page

`/privacy` always explains what the program stores about visitors. Who is
responsible for that is up to you, and the program does not invent it: until you
set `PRIVACY_CONTROLLER`, the page leaves those parts out and the dashboard
reminds the admin.

| Variable | Default | Meaning |
| --- | --- | --- |
| `PRIVACY_CONTROLLER` | – | Name of the person or organization responsible for the data. |
| `PRIVACY_CONTACT` | – | An email address, or the address of a contact page. |
| `PRIVACY_HOSTING` | – | Where the site runs and who else handles the data, in your own words. `\n` starts a new paragraph, and `https://` addresses become links. |

The text is a starting point, not legal advice: read the page before you
publish it, and check that it fits your case and your country.

## Signing in

See [Signing in](sign-in.md) for what to choose.

| Variable | Default | Meaning |
| --- | --- | --- |
| `SESSION_SECRET` 📄 | – | Encrypts the session cookies. At least 32 random characters: `openssl rand -base64 48`. Without it nobody can sign in. A new value ends all sessions. |
| `SESSION_TTL_DAYS` | `1` | Days before people have to sign in again. |
| `SESSION_TTL_MINUTES` | – | Overrides `SESSION_TTL_DAYS` for new sessions (5–1440 minutes). |
| `LOCAL_SIGN_IN` | see meaning | Sign-in with a username and password. Unset: on, unless a variable below shows that you use a provider. `true` offers both, `false` turns it off. |
| `OIDC_URL` | – | Address of the OpenID Connect provider (the issuer). |
| `OIDC_CLIENT_ID` | – | |
| `OIDC_CLIENT_SECRET` 📄 | – | Leave it out for a public client. |
| `OIDC_CLIENT_AUTH` | automatic | `client_secret_basic` or `client_secret_post`: how the secret is sent, if the provider refuses the usual way. |
| `OIDC_SCOPE` | `openid profile email` | `groups` is added by itself when roles come from groups and the provider has that scope. |
| `OIDC_REDIRECT_URI` | `<address>/auth/openiddict` | Only if the provider needs another one; `/auth/callback` works too. |
| `OIDC_REQUIRE_VERIFIED_EMAIL` | `false` | `true` refuses accounts whose provider does not return boolean `email_verified: true`, even with `ALLOWED_SUBS` or group roles. Always required for `ALLOWED_EMAILS` and `ROLES_CLAIM=email`. |
| `OIDC_LOGOUT` | `false` | `true` also ends the session of the provider when signing out. Allow `<address>/admin` there as the address to come back to. |
| `ALLOWED_EMAILS` | – | Emails that can get in, separated by commas. Requires boolean `email_verified: true` from the same provider response. |
| `ALLOWED_SUBS` | – | The same with the `sub` of each account, which never changes. |
| `ROLES_CLAIM` | `groups` | Claim that holds the roles. |
| `ROLE_ADMIN` | – | Values of that claim, separated by commas, that give full access. |
| `ROLE_URLS` | – | … that can manage links. |
| `ROLE_BIO` | – | … that can manage bio pages. |
| `ROLE_VIEWER` | – | … that can only look. |

## Behind a proxy

What to choose is in [Behind a proxy](self-hosting.md#behind-a-proxy).

| Variable | Default | Meaning |
| --- | --- | --- |
| `CLIENT_IP_HEADER` | last of `X-Forwarded-For` (first on Vercel), else `X-Real-IP` | Single-value header overwritten by your edge proxy with the visitor's IP address (never an appended header). |
| `GEO_COUNTRY_HEADER` | `CF-IPCountry`, then `X-Vercel-IP-Country` | Header in which your proxy writes the country of the visitor. |

## Everything else

| Variable | Default | Meaning |
| --- | --- | --- |
| `ANALYTICS_HASH_SECRET` 📄 | `SESSION_SECRET` | Key of the daily hash that recognizes repeat visits. At least 16 characters. With its own value, changing `SESSION_SECRET` does not touch the statistics. |
| `CRON_SECRET` 📄 | – | Needed on Vercel for the [daily jobs](self-hosting.md#daily-jobs). At least 16 characters. |
| `GITHUB_TOKEN` 📄 | – | Token without any scope, for the GitHub cards of bio pages. The card with a year of contributions needs it. |
| `ALLOW_ANONYMOUS_LOCAL_ADMIN` | `false` | Opens the dashboard without signing in, only with `NODE_ENV=development`. |
| `NODE_ENV` | set by the commands | `production` or `development`. |

`SKIP_ENV_VALIDATION=true` lets the program be **built** without any of these. Do
not set it on a running server: it also turns off the creation of the tables.

## Only for Compose

| Variable | Default | Meaning |
| --- | --- | --- |
| `VERSION` | `latest` | Version to run, such as `0.2.0`. |
| `LISTEN` | `127.0.0.1:6111` | Address and port of your computer where the site answers. `0.0.0.0:6111` opens it to the network. |
| `COMPOSE_PROFILES` | – | `https` adds a certificate that renews itself. |
