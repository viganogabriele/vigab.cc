import { createEnv } from "@t3-oss/env-nextjs"
import { z } from "zod"
import { readSecret } from "./lib/secret-files"
import { parseSiteUrl } from "./lib/site-url"

const PORT = 6111

const flag = z.enum(["true", "false"]).optional()

/** Skip reading `*_FILE` paths during builds when validation is disabled. */
const secret = (name: string) =>
  process.env.SKIP_ENV_VALIDATION ? process.env[name] : readSecret(name)

/** Every problem on its own line, with the name of the variable. */
export const describeIssues = (
  issues: readonly { message: string; path?: readonly unknown[] }[]
) =>
  issues
    .map(({ message, path }) => `  ${path?.join(".")}: ${message}`)
    .join("\n")

// coerce is needed for non-string values, because k8s supports only string env
export const env = createEnv({
  server: {
    PORT: z.coerce.number().min(1).max(65535).default(PORT),
    NODE_ENV: z.enum(["development", "production"]).default("development"),
    // Where the site lives: `PUBLIC_URL` is the whole address, for example
    // "http://192.168.1.10:6111"; `DOMAIN` is only the host and means HTTPS.
    // One of them is required to start in production (see `startup.ts`), but
    // not to build. Read them only through `lib/site.ts`; client components
    // use `useSiteUrl()` and `useDomain()`.
    PUBLIC_URL: z
      .string()
      .refine(
        (publicUrl) => parseSiteUrl({ publicUrl }) !== null,
        "Write only the origin, like https://links.example.com (subpaths are not supported)"
      )
      .optional(),
    DOMAIN: z
      .string()
      .refine(
        (domain) => parseSiteUrl({ domain }) !== null,
        "This is not a domain, like links.example.com"
      )
      .optional(),
    // What visitors read as the name of the site: the host when it is not set.
    SITE_NAME: z.string().max(60).optional(),
    SITE_DESCRIPTION: z.string().max(200).optional(),
    // A square picture: an address, a `data:` URL or a file on the server.
    SITE_LOGO: z.string().optional(),
    // Whoever changes the program must offer their source code to the users.
    SOURCE_URL: z
      .string()
      .url()
      .refine(
        (value) => /^https?:\/\//i.test(value),
        "SOURCE_URL must start with http:// or https://"
      )
      .optional(),

    // Who answers for the data of the visitors, shown at /privacy.
    PRIVACY_CONTROLLER: z.string().max(200).optional(),
    PRIVACY_CONTACT: z.string().max(200).optional(),
    PRIVACY_HOSTING: z.string().max(4000).optional(),
    // Optional: other domains that also point here, separated by commas. Every
    // short link opens on them too, and a link can have a code of its own there.
    EXTRA_DOMAINS: z.string().optional(),
    DB_HOST: z.string().optional(),
    DB_PORT: z.coerce.number().min(1).max(65535).default(5432),
    DB_USER: z.string().optional(),
    DB_PASS: z.string().optional(),
    DB_NAME: z.string().min(3).optional(),
    DB_URL: z.string().url().optional(),

    // Local development only: bypass the sign-in on /admin, actions, and /api when
    // NODE_ENV === "development" and ALLOW_ANONYMOUS_LOCAL_ADMIN === "true".
    // Strictly ignored in production.
    ALLOW_ANONYMOUS_LOCAL_ADMIN: z.enum(["true", "false"]).optional(),

    // Encrypted iron-session cookie secret (at least 32 characters) and OIDC
    // issuer/client settings.
    // Validated when present but deliberately optional at the schema level:
    // `next build` evaluates route modules while collecting page data, so a
    // hard requirement here would break builds (e.g. Vercel previews) and
    // take down public short-link redirects. Missing values are handled at
    // runtime instead: `/admin`, `/api`, and Server Actions fail closed
    // (see `isOIDCConfigured()` in `src/lib/auth.ts`).
    SESSION_SECRET: z.string().min(32).optional(),
    // Sign-in with the username and password of one admin account. Unset: on
    // only when no OIDC variable is set, so an installation that uses a
    // provider never opens a second door by itself.
    LOCAL_SIGN_IN: flag,
    // Roles are resolved at sign-in and stored in the session, so this is also
    // the longest time a role removed in the IdP can keep working.
    SESSION_TTL_MINUTES: z.coerce.number().int().min(5).max(1440).optional(),
    SESSION_TTL_DAYS: z.coerce.number().int().min(1).max(365).default(1),
    OIDC_URL: z.string().url().optional(),
    OIDC_CLIENT_ID: z.string().min(1).optional(),
    // Optional: omit for public PKCE clients; set for confidential clients.
    OIDC_CLIENT_SECRET: z.string().min(1).optional(),
    OIDC_SCOPE: z.string().optional(),
    // How the client secret is sent. Unset: in the body, or in the header for
    // providers that only accept that.
    OIDC_CLIENT_AUTH: z
      .enum(["client_secret_post", "client_secret_basic"])
      .optional(),
    // Refuse accounts whose email the provider does not declare verified
    // (boolean email_verified=true), even when using ALLOWED_SUBS or group roles.
    OIDC_REQUIRE_VERIFIED_EMAIL: flag,
    // Also end the session of the provider when signing out here.
    OIDC_LOGOUT: flag,
    OIDC_REDIRECT_URI: z.string().url().optional(),

    // Access policy. At least one of these or ROLE_* must be set,
    // otherwise signed-in users receive no role (fail closed).
    // ALLOWED_EMAILS: comma-separated, case-insensitive. When set, only these
    // verified emails (boolean email_verified=true) can receive a role; without
    // ROLE_* they receive `admin`.
    ALLOWED_EMAILS: z.string().min(1).optional(),
    // ALLOWED_SUBS: comma-separated OIDC `sub` values. An extra gate that works
    // the same way; when both are set, both must match.
    ALLOWED_SUBS: z.string().min(1).optional(),
    // Optional OIDC claim -> role mapping (ready for URLs + Bio Pages).
    ROLES_CLAIM: z.string().min(1).default("groups"),
    ROLE_ADMIN: z.string().min(1).optional(),
    ROLE_URLS: z.string().min(1).optional(),
    ROLE_BIO: z.string().min(1).optional(),
    ROLE_VIEWER: z.string().min(1).optional(),

    // Secret key for the HMAC used to derive the daily, per-link visitor hash
    // that estimates unique clicks without cookies. Keep it secret and stable.
    // Optional: when unset we fall back to SESSION_SECRET so deployments keep
    // working, but a dedicated secret is recommended. Never hardcode it.
    ANALYTICS_HASH_SECRET: z.string().min(16).optional(),
    // Shared with Vercel Cron, which sends it as a bearer token to
    // /api/cron/*. Without it the daily jobs refuse to run.
    CRON_SECRET: z.string().min(16).optional(),
    // Optional: raises GitHub's limit of 60 requests an hour per address, for
    // the stars on repository cards. A token without any scope is enough.
    GITHUB_TOKEN: z.string().min(1).optional(),
    // Optional: the request header in which a trusted proxy/CDN writes the
    // visitor's IP address (e.g. "cf-connecting-ip"). When set it is used
    // EXCLUSIVELY, so visitors without it all count as one address for the
    // password limit. Name only a header the proxy always overwrites. Unset:
    // X-Forwarded-For (its last entry outside Vercel), else X-Real-IP.
    CLIENT_IP_HEADER: z.string().optional(),
    // Optional override for the request header a trusted proxy/CDN uses to
    // expose the visitor's country (e.g. "cf-ipcountry"). When set it is used
    // EXCLUSIVELY (no fallback to other, client-settable headers). Set it to
    // the header of the proxy that faces the visitor: when unset, a visitor
    // can send "cf-ipcountry" unless Cloudflare proxies the domain.
    // Country-level only — never city/GPS.
    GEO_COUNTRY_HEADER: z.string().optional(),
  },

  runtimeEnv: {
    PORT: process.env.PORT,
    PUBLIC_URL: process.env.PUBLIC_URL,
    // Vercel knows the domain of the project by itself.
    DOMAIN:
      process.env.DOMAIN ||
      (process.env.VERCEL
        ? process.env.VERCEL_PROJECT_PRODUCTION_URL
        : undefined),
    SITE_NAME: process.env.SITE_NAME,
    SITE_DESCRIPTION: process.env.SITE_DESCRIPTION,
    SITE_LOGO: process.env.SITE_LOGO,
    SOURCE_URL: process.env.SOURCE_URL,
    PRIVACY_CONTROLLER: process.env.PRIVACY_CONTROLLER,
    PRIVACY_CONTACT: process.env.PRIVACY_CONTACT,
    PRIVACY_HOSTING: process.env.PRIVACY_HOSTING,
    EXTRA_DOMAINS: process.env.EXTRA_DOMAINS,
    DB_HOST: process.env.DB_HOST,
    DB_PORT: process.env.DB_PORT,
    DB_USER: process.env.DB_USER,
    DB_PASS: secret("DB_PASS"),
    DB_NAME: process.env.DB_NAME,
    NODE_ENV: process.env.NODE_ENV,
    DB_URL: secret("DB_URL") || secret("DATABASE_URL"),
    ALLOW_ANONYMOUS_LOCAL_ADMIN: process.env.ALLOW_ANONYMOUS_LOCAL_ADMIN,
    SESSION_SECRET: secret("SESSION_SECRET"),
    SESSION_TTL_MINUTES: process.env.SESSION_TTL_MINUTES,
    SESSION_TTL_DAYS: process.env.SESSION_TTL_DAYS,
    LOCAL_SIGN_IN: process.env.LOCAL_SIGN_IN,
    OIDC_URL: process.env.OIDC_URL,
    OIDC_CLIENT_ID: process.env.OIDC_CLIENT_ID,
    OIDC_CLIENT_SECRET: secret("OIDC_CLIENT_SECRET"),
    OIDC_SCOPE: process.env.OIDC_SCOPE,
    OIDC_CLIENT_AUTH: process.env.OIDC_CLIENT_AUTH,
    OIDC_REQUIRE_VERIFIED_EMAIL: process.env.OIDC_REQUIRE_VERIFIED_EMAIL,
    OIDC_LOGOUT: process.env.OIDC_LOGOUT,
    OIDC_REDIRECT_URI: process.env.OIDC_REDIRECT_URI,
    ALLOWED_EMAILS: process.env.ALLOWED_EMAILS,
    ALLOWED_SUBS: process.env.ALLOWED_SUBS,
    ROLES_CLAIM: process.env.ROLES_CLAIM,
    ROLE_ADMIN: process.env.ROLE_ADMIN,
    ROLE_URLS: process.env.ROLE_URLS,
    ROLE_BIO: process.env.ROLE_BIO,
    ROLE_VIEWER: process.env.ROLE_VIEWER,
    ANALYTICS_HASH_SECRET: secret("ANALYTICS_HASH_SECRET"),
    CRON_SECRET: secret("CRON_SECRET"),
    GITHUB_TOKEN: secret("GITHUB_TOKEN"),
    CLIENT_IP_HEADER: process.env.CLIENT_IP_HEADER,
    GEO_COUNTRY_HEADER: process.env.GEO_COUNTRY_HEADER,
  },

  onValidationError: (issues) => {
    throw new Error(`These settings are not valid:\n${describeIssues(issues)}`)
  },

  /**
   * By default, this library will feed the environment variables directly to
   * the Zod validator.
   *
   * This means that if you have an empty string for a value that is supposed
   * to be a number (e.g. `PORT=` in a ".env" file), Zod will incorrectly flag
   * it as a type mismatch violation. Additionally, if you have an empty string
   * for a value that is supposed to be a string with a default value (e.g.
   * `DOMAIN=` in an ".env" file), the default value will never be applied.
   *
   * In order to solve these issues, we recommend that all new projects
   * explicitly specify this option as true.
   */
  emptyStringAsUndefined: true,
  skipValidation: !!process.env.SKIP_ENV_VALIDATION,
})
