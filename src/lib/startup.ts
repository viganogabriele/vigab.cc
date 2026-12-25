import { env } from "@/env"
import {
  getRolesConfig,
  isLocalSignInEnabled,
  isOIDCConfigured,
  isSessionSecretConfigured,
} from "./auth"
import { isPlaceholderSecret } from "./placeholder-secret"
import { isPlainHttp, siteHostname, siteUrl } from "./site"
import { isLocalHost } from "./site-url"

type Settings = Record<string, string | undefined>

/**
 * What a production server cannot start without. Guessing would be worse: the
 * address ends up in copied links and printed codes.
 */
export function missingSettings(settings: Settings = process.env): string[] {
  const missing: string[] = []
  if (!env.PUBLIC_URL && !env.DOMAIN)
    missing.push(
      "PUBLIC_URL: the address where people open this site, for example\n" +
        "  PUBLIC_URL=https://links.example.com\n" +
        "  PUBLIC_URL=http://192.168.1.10:6111   (without HTTPS, in a network you trust)"
    )
  if (!env.DB_URL && !env.DB_HOST && !settings.PGHOST)
    missing.push(
      "DB_URL: the address of the PostgreSQL database, for example\n" +
        "  DB_URL=postgresql://user:password@localhost:5432/links"
    )
  return missing
}

/** What works, but not as the owner may expect. */
export function settingsWarnings(): string[] {
  const warnings: string[] = []
  if (!isSessionSecretConfigured())
    warnings.push(
      `SESSION_SECRET ${env.SESSION_SECRET ? "is still an example" : "is not set"}: short links work, but nobody can sign in. Set it to the output of: openssl rand -base64 48`
    )
  else if (!isOIDCConfigured() && !isLocalSignInEnabled())
    warnings.push(
      "Nobody can sign in: set OIDC_URL and OIDC_CLIENT_ID, or LOCAL_SIGN_IN=true."
    )
  if (isOIDCConfigured() && !isLocalSignInEnabled() && !hasAccessPolicy())
    warnings.push(
      "Accounts of the provider get no role: set ALLOWED_EMAILS, ALLOWED_SUBS or ROLE_*."
    )
  if (env.CRON_SECRET && isPlaceholderSecret(env.CRON_SECRET))
    warnings.push("CRON_SECRET is still an example, so it is ignored.")
  if (isPlainHttp() && !isLocalHost(siteHostname()))
    warnings.push(
      `${siteUrl()} uses plain HTTP: passwords and sessions can be read on the network.`
    )
  return warnings
}

const hasAccessPolicy = () =>
  Boolean(env.ALLOWED_EMAILS || env.ALLOWED_SUBS || getRolesConfig())

/** Says in the log what is wrong with the settings, and stops if it must. */
export function checkSettings(): void {
  const missing = process.env.NODE_ENV === "production" ? missingSettings() : []
  if (missing.length > 0) {
    console.error(
      `\nThis server cannot start: these settings are missing.\n\n${missing.join("\n\n")}\n`
    )
    process.exit(1)
  }
  for (const warning of settingsWarnings()) console.warn(`Warning: ${warning}`)
}
