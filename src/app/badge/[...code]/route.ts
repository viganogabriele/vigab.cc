import { badge } from "@/lib/badge"
import { siteUrl } from "@/lib/site"
import { resolveClickTargetCached } from "@/lib/url-cache"
import { displayUrl, makeAliasUrl } from "@/lib/utils"
import { isLookupableShortCode } from "@/lib/validations"

/** `/badge/<code>.svg?label=docs&color=0a7`: a picture to link from a README. */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ code: string[] }> }
) {
  const code = (await params).code.join("/").replace(/\.svg$/, "")
  const query = new URL(request.url).searchParams
  if (!isLookupableShortCode(code) || !(await resolveClickTargetCached(code)))
    return new Response("Not found", { status: 404 })
  const typed = query.get("color")?.replace(/^#/, "") ?? ""
  const hex = /^[\da-f]{3}$/i.test(typed) ? typed.replace(/./g, "$&$&") : typed
  const svg = badge(
    (query.get("label") ?? "link").slice(0, 40),
    displayUrl(makeAliasUrl(siteUrl(), code)),
    /^[\da-f]{6}$/i.test(hex) ? `#${hex}` : "#1d4ed8"
  )
  return new Response(svg, {
    headers: {
      "Content-Type": "image/svg+xml",
      "Cache-Control": "public, max-age=3600, s-maxage=3600",
      "Content-Security-Policy": "default-src 'none'",
      "X-Content-Type-Options": "nosniff",
    },
  })
}
