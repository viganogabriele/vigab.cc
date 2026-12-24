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
  const headers = { "Cache-Control": "public, max-age=3600" }
  const logo = await siteLogo(Number(size))
  return logo
    ? new Response(new Uint8Array(logo), {
        headers: { ...headers, "Content-Type": "image/png" },
      })
    : // Relative, because behind a proxy the request has another host.
      new Response(null, {
        status: 307,
        headers: { ...headers, Location: fallback },
      })
}
