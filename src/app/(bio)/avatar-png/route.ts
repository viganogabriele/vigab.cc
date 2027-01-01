import { getBioPageCached } from "@/lib/bio-cache"
import { photoResponse } from "@/lib/photo-response"

export const dynamic = "force-dynamic"

/**
 * The photo without background of the root bio page, as a PNG (`/avatar-png`,
 * optional `?s=` and `?download`), only when its owner made it public.
 */
export async function GET(request: Request) {
  const data = await getBioPageCached(null)
  if (!data?.cutout_public || !data.page.avatar_cutout_url)
    return new Response("Not found", { status: 404 })
  return photoResponse(request, {
    url: data.page.avatar_cutout_url,
    name: data.page.display_name,
    cutout: true,
  })
}
