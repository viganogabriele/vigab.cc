import { getBioPageCached } from "@/lib/bio-cache"
import { photoResponse } from "@/lib/photo-response"

export const dynamic = "force-dynamic"

/**
 * Stable URL for the root bio page's current avatar (`/avatar`, optional `?s=`
 * and `?download`).
 */
export async function GET(request: Request) {
  const page = (await getBioPageCached(null))?.page
  if (!page?.avatar_url) return new Response("Not found", { status: 404 })
  return photoResponse(request, {
    url: page.avatar_url,
    name: page.display_name,
  })
}
