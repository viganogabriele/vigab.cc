# Signing in

The dashboard and the API are always closed to people who are not signed in.
There are two ways in.

| | Password | OpenID Connect |
| --- | --- | --- |
| Needs | nothing | a provider, such as Keycloak, Authelia or Google |
| People | one admin | as many as you want, with [roles](#who-gets-in-and-with-which-role) |
| Second factor | no | what the provider offers |
| [MCP server](mcp.md) | no | yes, with some providers |

A new installation starts with the password. As soon as you set one of the
`OIDC_*`, `ALLOWED_*` or `ROLE_*` variables it is off, unless you also set
`LOCAL_SIGN_IN=true` to offer both.

## With a password

1. Open `/admin`. The page asks for a **setup code**.
2. Find the code in the log of the server, for example with
   `docker compose logs app`. It proves that you run the server: whoever reaches
   a new site first cannot take it over without it.
3. Type it, and choose a username and a password of at least 12 characters.

The code works once. The log shows it again when the server restarts, or when
someone opens `/admin` (at most every ten minutes), until the account exists.

Five failures in 15 minutes block an address, and a hundred block everybody until
the 15 minutes are over. Change the password in the settings of the dashboard:
that ends every other session.

### Lost password

On the server, this prints a new random password, ends all sessions and lifts the
block after too many failures:

```bash
# with Docker Compose
docker compose exec app node scripts/admin.ts reset-password

# without Docker, in the folder of the project (requires Node.js 24)
sudo node --env-file=/etc/links.env scripts/admin.ts reset-password

# on Vercel, from your computer with Node.js 24 and DB_URL pointing to your database
DB_URL="postgresql://..." node scripts/admin.ts reset-password
```

## With OpenID Connect

Create a client (sometimes called an application) in your provider:

- type: web application, authorization code with PKCE (`S256`)
- redirect address: `https://links.example.com/auth/openiddict`
  (`/auth/callback` works too)
- scopes: `openid`, `profile`, `email`, and `groups` if you use groups

Then set:

```env
OIDC_URL=https://auth.example.com
OIDC_CLIENT_ID=links
OIDC_CLIENT_SECRET=...        # not for a public client
ALLOWED_EMAILS=you@example.com
```

`OIDC_URL` is the issuer: `<OIDC_URL>/.well-known/openid-configuration` must
answer. In production it must use HTTPS.

### Who gets in, and with which role

Without a rule nobody does, even after a successful sign-in, because many
providers let anyone make an account.

- **`ALLOWED_EMAILS`** and **`ALLOWED_SUBS`** list the accounts that can get in.
  With both, an account must be on both. Without `ROLE_*` they are admins.
- **`ROLE_ADMIN`**, **`ROLE_URLS`**, **`ROLE_BIO`** and **`ROLE_VIEWER`** give a
  role to those who have a certain value in the claim `ROLES_CLAIM` (`groups` by
  default). With a list too, both must match.

| Role | Can |
| --- | --- |
| admin | do everything, also API tokens and webhooks |
| urls | manage links |
| bio | manage bio pages |
| viewer | look at both, change nothing |

`ROLES_CLAIM` can be:

- the name of a claim with a list of names, as text or as objects with a `name`;
- the path of a claim inside another, such as `realm_access.roles`;
- a claim whose keys are the roles, as Zitadel sends them;
- `email`, for providers without groups: `ROLE_VIEWER=bob@example.com`.

**An email is not always proof of who someone is.** With `ALLOWED_EMAILS` or
`ROLES_CLAIM=email`, the provider must return boolean `email_verified: true`
alongside the address in the same response (UserInfo takes precedence, and MCP
uses UserInfo). If your provider does not verify emails, use `ALLOWED_SUBS` or
group roles instead. Your own `sub` is shown at `/session` while you are signed
in. Set `OIDC_REQUIRE_VERIFIED_EMAIL=true` to require verified emails for
`ALLOWED_SUBS` and group roles too.

Roles are read when someone signs in, so a role taken away in the provider stops
working when the session ends (`SESSION_TTL_DAYS`, or `SESSION_TTL_MINUTES` for
5–1440 minutes). Someone removed from a list is out as soon as the server
restarts with the new value. A new `SESSION_SECRET` ends all sessions at once.

### Providers

Only what is marked as tested was tried with this program. The rest comes from the
documentation of the providers: corrections are welcome.

| Provider | Settings | |
| --- | --- | --- |
| **Pocket ID** | `OIDC_URL=https://id.example.com`. Groups work as they are. | In use by the maintainer |
| **Keycloak** | `OIDC_URL=https://auth.example.com/realms/<realm>`. Realm roles: `ROLES_CLAIM=realm_access.roles`, and in the client scope `roles` turn on “Add to ID token” or “Add to userinfo” for the mapper “realm roles”. | Tested with version 26.4: roles, `ALLOWED_EMAILS`, both kinds of `OIDC_CLIENT_AUTH`, verified emails and `OIDC_LOGOUT` |
| **Authelia** | `OIDC_URL=https://auth.example.com`. Its clients expect `OIDC_CLIENT_AUTH=client_secret_basic`, unless you set `token_endpoint_auth_method: client_secret_post`. For groups allow the scope `groups`. | Not tested |
| **Authentik** | `OIDC_URL=https://auth.example.com/application/o/<slug>/`. It says that no email is verified, unless you change its mapping, so use group roles (in the scope `profile`) or `ALLOWED_SUBS`, and do not set `OIDC_REQUIRE_VERIFIED_EMAIL`. | Not tested |
| **Zitadel** | Turn on the roles in the token of the project, then `ROLES_CLAIM=urn:zitadel:iam:org:project:roles`. | Not tested |
| **Google** | `OIDC_URL=https://accounts.google.com`. It has no groups: use `ALLOWED_EMAILS`, or `ROLES_CLAIM=email`. | Not tested |
| **GitHub** | Not supported: it is not an OpenID Connect provider for signing people in. Put one in between, such as Keycloak or Authentik. | |

### When it does not work

- **Back at the sign-in page with “access was denied”:** the log of the server has
  the reason. `invalid_client` often means that the provider wants the other
  `OIDC_CLIENT_AUTH`.
- **“You do not have permission”:** no rule matched. Look at `/session`, and at what
  the provider puts in the claim.
- **The provider refuses the redirect address:** it must be the same as
  `<address>/auth/openiddict`, with the protocol. Check `PUBLIC_URL` or `DOMAIN`.
