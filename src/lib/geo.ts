import { env } from "@/env"

/**
 * Country-level geolocation, privacy-by-design.
 *
 * We deliberately do NOT ship a GeoIP database and we NEVER send the visitor's
 * IP address to a third-party geolocation service. Instead we read a
 * country-only hint that a trusted upstream proxy/CDN (Cloudflare, Vercel, …)
 * already computed at the edge. This means the raw IP never has to leave the
 * server just to obtain a country, and we only ever learn the country — never
 * city, region, latitude/longitude, ISP or ASN.
 *
 * If no such header is present (e.g. running without a geo-aware proxy) the
 * country is reported as "Unknown". See `/privacy` and docs/self-hosting.md.
 */

/** Value stored when the country cannot be determined. */
export const UNKNOWN_COUNTRY = "Unknown"

// Country headers read when GEO_COUNTRY_HEADER is not set; the first one wins.
// Each can be trusted only when every request passes through the platform that
// writes it. Anywhere else a visitor can send it and choose their own country:
//  - `cf-ipcountry`: only when Cloudflare proxies the domain. With DNS-only
//    records, on Vercel too, it is whatever the visitor sent.
//  - `x-vercel-ip-country`: only on Vercel. When Cloudflare proxies in front of
//    Vercel, it is the country of Cloudflare's server, not of the visitor.
// The app cannot tell these setups apart, so the operator should set
// GEO_COUNTRY_HEADER to the header of the proxy that faces the visitor.
const EDGE_HEADERS = [
  "cf-ipcountry", // Cloudflare
  "x-vercel-ip-country", // Vercel
]

// Sentinel values some proxies emit when they could not resolve a country.
const NON_COUNTRY_VALUES = new Set(["XX", "ZZ", "T1", "A1", "A2", "O1"])

interface HeaderGetter {
  get(name: string): string | null | undefined
}

/**
 * Resolve a country code (ISO 3166-1 alpha-2, uppercased) from request headers,
 * or {@link UNKNOWN_COUNTRY} when unavailable/invalid. Country-level only.
 */
export function getCountryFromHeaders(headers: HeaderGetter): string {
  // When a specific trusted header is configured, use ONLY it — don't fall back
  // to other headers that this deployment's edge may not control.
  const candidates = env.GEO_COUNTRY_HEADER
    ? [env.GEO_COUNTRY_HEADER]
    : EDGE_HEADERS

  for (const name of candidates) {
    const raw = headers.get(name)
    if (!raw) continue
    const code = raw.trim().toUpperCase()
    if (/^[A-Z]{2}$/.test(code) && !NON_COUNTRY_VALUES.has(code)) {
      return code
    }
  }
  return UNKNOWN_COUNTRY
}
