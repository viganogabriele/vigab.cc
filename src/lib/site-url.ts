import { splitCode } from "./codes"

/** Where the site lives, without a final slash: "https://links.example.com". */
export type SiteUrl = `https://${string}` | `http://${string}`

const LOCAL_HOSTS = ["localhost", "127.0.0.1", "[::1]"]

/** True for loopback hosts on this computer, where plain HTTP stays local. */
export const isLocalHost = (hostname: string) => LOCAL_HOSTS.includes(hostname)

/**
 * The address of the site from its settings. `PUBLIC_URL` is the whole
 * address; `DOMAIN` is only a host and means HTTPS, except on this computer.
 * Null when there is none, or when it is not a bare origin (subpaths,
 * queries, fragments and credentials are rejected).
 */
export function parseSiteUrl({
  publicUrl,
  domain,
}: {
  publicUrl?: string
  domain?: string
}): SiteUrl | null {
  const address = (publicUrl || domain || "").trim()
  if (!address) return null
  const full = /^https?:\/\//i.test(address)
  if (publicUrl && !full) return null
  const url = URL.parse(full ? address : `https://${address}`)
  if (!url?.hostname) return null
  if (
    url.pathname !== "/" ||
    url.search ||
    url.hash ||
    url.username ||
    url.password
  ) {
    return null
  }
  if (!full && isLocalHost(url.hostname)) url.protocol = "http:"
  return url.origin as SiteUrl
}

/** The host of a site as people write it, with its port if it has one. */
export const hostOf = (site: SiteUrl) => new URL(site).host

/** Address of a code. Codes like "go.example.com:promo" bring their domain. */
export function makeAliasUrl(site: SiteUrl, code: string): string {
  const { host, path } = splitCode(code)
  return `${host ? onHost(site, host) : site}/${path}`
}

/** The other domains open the same server, so only the name changes. */
export function onHost(site: SiteUrl, host: string): SiteUrl {
  const url = new URL(site)
  url.hostname = host
  return url.origin as SiteUrl
}

/**
 * The picture of the site, from `SITE_LOGO`. The route behind it answers with
 * the icon of the project when there is none.
 */
export const siteIcon = (size: 64 | 180 | 192 | 512) => `/api/icon?size=${size}`
