import { env } from "@/env"
import { getBioPageCached } from "@/lib/bio-cache"
import { buildWebFinger } from "@/lib/bio-profile"

export const dynamic = "force-dynamic"

/** RFC 7033 WebFinger discovery for the root bio page (`/.well-known/webfinger`). */
export async function GET(request: Request) {
  const resource = new URL(request.url).searchParams.get("resource")?.trim()
  if (!resource)
    return new Response(
      JSON.stringify({ error: "Missing resource parameter" }),
      {
        status: 400,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Access-Control-Allow-Origin": "*",
        },
      }
    )

  const data = await getBioPageCached(null)
  if (!data || data.visibility !== "public")
    return new Response("Not found", { status: 404 })

  const jrd = buildWebFinger(resource, data.page, env.DOMAIN)
  if (!jrd) return new Response("Not found", { status: 404 })

  return new Response(JSON.stringify(jrd), {
    headers: {
      "Content-Type": "application/jrd+json; charset=utf-8",
      "Cache-Control": "public, max-age=300, s-maxage=300",
      "Access-Control-Allow-Origin": "*",
    },
  })
}
