import { env } from "@/env"
import { siteLogo } from "@/lib/site-logo"

export const dynamic = "force-dynamic"

const DEFAULTS: Record<string, string> = {
  "64": "/icon-192.png",
  "180": "/apple-touch-icon.png",
  "192": "/icon-192.png",
  "512": "/icon-512.png",
}

/** The logo of the site at one of a few sizes; see `siteIcon()`. */
export async function GET(request: Request) {
  const size = new URL(request.url).searchParams.get("size") ?? "512"
  const fallback = Object.hasOwn(DEFAULTS, size) ? DEFAULTS[size] : null
  if (!fallback) return new Response("Unknown size", { status: 400 })
  const logo = await siteLogo(Number(size))
  if (logo) {
    return new Response(new Uint8Array(logo), {
      headers: {
        "Cache-Control": "public, max-age=3600",
        "Content-Type": "image/png",
      },
    })
  }
  // Do not pin a transient SITE_LOGO failure in browser/CDN caches for an hour.
  const cacheControl = env.SITE_LOGO ? "no-store" : "public, max-age=3600"
  // Relative, because behind a proxy the request has another host.
  return new Response(null, {
    status: 307,
    headers: { "Cache-Control": cacheControl, Location: fallback },
  })
}
