import { after } from "next/server"
import { analyticsService, PRIMARY_SCOPE } from "@/lib/analytics-service"
import { getCountryFromHeaders } from "@/lib/geo"
import { resolveClickTargetCached } from "@/lib/url-cache"
import { urlService } from "@/lib/url-service"
import { isLookupableShortCode, isSafeHttpUrl } from "@/lib/validations"

interface Props {
  params: Promise<{
    shortCode: string
  }>
}

/** First hop of X-Forwarded-For, else X-Real-IP. Used transiently only. */
function extractIp(h: Headers): string {
  const fwd = h.get("x-forwarded-for")
  if (fwd) return fwd.split(",")[0]?.trim() ?? ""
  return h.get("x-real-ip")?.trim() ?? ""
}

const noStore = { "Cache-Control": "private, no-store" }

export async function GET(request: Request, { params }: Props) {
  const { shortCode } = await params

  // Reject impossible codes (e.g. scanner probes like /wp-login.php or /robots.txt)
  // before hitting the cache or waking up Postgres.
  if (!isLookupableShortCode(shortCode)) {
    return new Response(null, { status: 404, headers: noStore })
  }

  const target = await resolveClickTargetCached(shortCode)
  if (!target || !isSafeHttpUrl(target.originalUrl)) {
    return new Response(null, { status: 404, headers: noStore })
  }

  const response = new Response(null, {
    status: 307,
    headers: { ...noStore, Location: new URL(target.originalUrl).href },
  })
  if (request.method === "HEAD") return response

  // Read request metadata transiently. The IP and User-Agent live only inside
  // this request scope: they are handed to the analytics recorder to derive a
  // daily hash, then discarded. They are never persisted or logged.
  const h = request.headers
  const ip = extractIp(h)
  const userAgent = h.get("user-agent") ?? ""
  const country = getCountryFromHeaders(h)
  const fromBio = new URL(request.url).searchParams.get("src") === "bio"

  // Keep the redirect fast and resilient: writes run after the response using
  // the already-resolved IDs, and a failure here must never break the
  // redirect. The counter only credits the captured target if the code still
  // maps to it; after a concurrent rename/promotion/merge it re-resolves once,
  // and analytics use whichever target was actually credited. Errors are
  // logged generically (no IP/User-Agent) to avoid leaking transient data.
  after(async () => {
    const credited = await urlService
      .countClick(shortCode, target)
      .catch(() => {
        console.error("Failed to increment click count")
        return undefined
      })
    // On counter failure, keep the route/link analytics fallback only.
    const analyticsTarget = credited === undefined ? target : credited
    if (!analyticsTarget) return
    // recordClickSafely never throws — a failure here must not break redirects.
    await analyticsService.recordClickSafely({
      urlId: analyticsTarget.urlId,
      aliasId: analyticsTarget.aliasId ?? PRIMARY_SCOPE,
      ip,
      userAgent,
      country,
      fromBio: fromBio && credited !== undefined,
    })
  })

  return response
}

export const HEAD = GET
