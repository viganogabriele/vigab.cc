import { env } from "@/env"
import { siteHostname } from "./site"

/** Other domains that open our short links, from `EXTRA_DOMAINS`. */
export function extraDomains(): string[] {
  return (env.EXTRA_DOMAINS ?? "")
    .split(",")
    .map((name) => name.trim().toLowerCase())
    .filter((name) => name && name !== siteHostname())
}

/** The other domain a request came to, or null on the main one. */
export function extraDomainOf(headers: Headers): string | null {
  const domains = extraDomains()
  if (!domains.length) return null
  const host = (headers.get("x-forwarded-host") ?? headers.get("host") ?? "")
    .split(",")[0]
    .trim()
    .toLowerCase()
    .replace(/:\d+$/, "")
  return domains.includes(host) ? host : null
}
