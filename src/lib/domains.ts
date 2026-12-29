import { env } from "@/env"

/** Normalize a domain/host entry to a lowercase ASCII (punycode) bare hostname. */
function bareHost(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/:\d+$/, "")
    .replace(/\.+$/, "")
  if (!cleaned) return ""
  return (URL.parse(`https://${cleaned}`)?.hostname ?? cleaned).replace(
    /\.+$/,
    ""
  )
}

/** Other domains that open our short links, from `EXTRA_DOMAINS`. */
export function extraDomains(): string[] {
  const main = bareHost(env.DOMAIN || "")
  return (env.EXTRA_DOMAINS ?? "")
    .split(",")
    .map(bareHost)
    .filter((name) => name && name !== main)
}

/** Every host this installation serves (with `www.` variants), for SSRF/self-fetch blocks. */
export function ownHosts(): string[] {
  const hosts = new Set<string>()
  const add = (raw: string) => {
    const host = bareHost(raw)
    if (!host) return
    const bare = host.replace(/^www\./, "")
    hosts.add(bare)
    hosts.add(`www.${bare}`)
  }
  add(env.DOMAIN || "")
  for (const extra of extraDomains()) add(extra)
  return [...hosts]
}

/** The other domain a request came to, or null on the main one. */
export function extraDomainOf(headers: Headers): string | null {
  const domains = extraDomains()
  if (!domains.length) return null
  const host = bareHost(
    (headers.get("x-forwarded-host") ?? headers.get("host") ?? "").split(",")[0]
  )
  return domains.includes(host) ? host : null
}
