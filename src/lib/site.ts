import { env } from "@/env"
import { hostOf, parseSiteUrl, type SiteUrl } from "./site-url"

/**
 * The address and the name of this installation. Every absolute address is
 * built from `siteUrl()`, never from the headers of a request, which a visitor
 * can choose. Without settings it is this computer: `startup.ts` does not let
 * a production server start like that.
 */
export function siteUrl(): SiteUrl {
  return (
    parseSiteUrl({ publicUrl: env.PUBLIC_URL, domain: env.DOMAIN }) ??
    `http://localhost:${env.PORT ?? 6111}`
  )
}

export const siteHost = () => hostOf(siteUrl())

/** Without the port, to compare with the host of another address. */
export const siteHostname = () => new URL(siteUrl()).hostname

export const siteName = () => env.SITE_NAME || siteHost()

/** Passwords and cookies then travel unencrypted. */
export const isPlainHttp = () => siteUrl().startsWith("http:")
