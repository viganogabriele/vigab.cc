export const DEVICES = [
  "Mobile",
  "Tablet",
  "Desktop",
  "Bot",
  "Unknown",
] as const
export type Device = (typeof DEVICES)[number]

export const NO_REFERRER = "Direct"

/**
 * Kind of device behind a request. Only this word may be stored, never the
 * User-Agent. iPads that ask for desktop pages report themselves as Macs.
 */
export function deviceFromUserAgent(userAgent: string): Device {
  if (!userAgent) return "Unknown"
  // Every browser claims to be Mozilla; scripts and crawlers often do not.
  if (
    !/mozilla|opera/i.test(userAgent) ||
    /bot\b|crawl|spider|preview|facebookexternalhit|headless/i.test(userAgent)
  )
    return "Bot"
  if (/ipad|tablet|kindle|silk|playbook/i.test(userAgent)) return "Tablet"
  if (/android/i.test(userAgent))
    return /mobile/i.test(userAgent) ? "Mobile" : "Tablet"
  if (/iphone|ipod|mobile|windows phone/i.test(userAgent)) return "Mobile"
  if (/windows|macintosh|linux|x11|cros/i.test(userAgent)) return "Desktop"
  return "Unknown"
}

export const SYSTEMS = ["iOS", "Android", "Windows", "macOS", "Linux"] as const
export type System = (typeof SYSTEMS)[number]

/** Operating system behind a request, only to choose a destination. */
export function systemFromUserAgent(userAgent: string): System | null {
  if (/iphone|ipad|ipod/i.test(userAgent)) return "iOS"
  if (/android/i.test(userAgent)) return "Android"
  if (/windows/i.test(userAgent)) return "Windows"
  if (/macintosh|mac os x/i.test(userAgent)) return "macOS"
  if (/linux|x11|cros/i.test(userAgent)) return "Linux"
  return null
}

/** Languages of an `Accept-Language` header, best first, without regions. */
export function preferredLanguages(header: string | null): string[] {
  const languages = (header ?? "")
    .split(",")
    .slice(0, 20)
    .map((part) => {
      const [tag, ...params] = part.trim().toLowerCase().split(";")
      const quality = params.find((param) => param.trim().startsWith("q="))
      return {
        language: tag.split("-")[0],
        quality: quality ? Number(quality.trim().slice(2)) || 0 : 1,
      }
    })
    .filter(
      ({ language, quality }) => /^[a-z]{2,3}$/.test(language) && quality > 0
    )
    .sort((a, b) => b.quality - a.quality)
  return [...new Set(languages.map(({ language }) => language))]
}

/**
 * Where a visit of the bio page came from: the name its owner put in the
 * address (`?src=cv`), else the site that linked to it.
 */
export function visitSource(
  marks: readonly unknown[],
  referrer: string | null
): string {
  for (const mark of marks) {
    const name = typeof mark === "string" ? mark.trim().toLowerCase() : ""
    if (VISIT_MARK.test(name)) return name
  }
  return referrerHost(referrer)
}

/** Names allowed in `?src=`; anyone can send one, so they stay plain words. */
export const VISIT_MARK = /^[a-z\d][\w-]{0,39}$/

/** Host name of the page a click came from. The path and query are dropped. */
export function referrerHost(referrer: string | null): string {
  if (!referrer) return NO_REFERRER
  try {
    const { protocol, hostname } = new URL(referrer)
    if (!["http:", "https:", "android-app:"].includes(protocol))
      return NO_REFERRER
    const host = hostname.toLowerCase().replace(/^www\./, "")
    // Anyone can send this header. Names like "=1+1" would become a formula in
    // the exported file, so only real host names are kept.
    return /^[a-z\d_][\w.-]*$/.test(host) ? host.slice(0, 100) : NO_REFERRER
  } catch {
    return NO_REFERRER
  }
}
