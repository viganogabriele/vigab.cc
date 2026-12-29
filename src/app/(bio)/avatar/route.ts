import sharp from "sharp"
import { MAX_IMAGE_PIXELS } from "@/lib/bio-assets"
import { getBioPageCached } from "@/lib/bio-cache"
import { parseAvatarSize, readBioAsset } from "@/lib/bio-profile"

export const dynamic = "force-dynamic"

/** Stable URL for the root bio page's current avatar (`/avatar`, optional `?s=`). */
export async function GET(request: Request) {
  const data = await getBioPageCached(null)
  if (!data?.page.avatar_url) return new Response("Not found", { status: 404 })

  const asset = await readBioAsset(data.page.avatar_url)
  if (!asset) return new Response("Not found", { status: 404 })

  const params = new URL(request.url).searchParams
  const size = parseAvatarSize(params.get("s") ?? params.get("size"))
  const etag = `"${asset.version}${size ? `-${size}` : ""}"`

  const headers: Record<string, string> = {
    "Content-Type": size ? "image/png" : asset.contentType,
    "Cache-Control": "public, max-age=300, s-maxage=300",
    ETag: etag,
    "Access-Control-Allow-Origin": "*",
    "X-Content-Type-Options": "nosniff",
    ...(!size &&
      asset.contentType === "image/svg+xml" && {
        "Content-Security-Policy": "default-src 'none'",
      }),
  }

  const ifNoneMatch = request.headers.get("if-none-match")
  if (
    ifNoneMatch === "*" ||
    ifNoneMatch
      ?.split(",")
      .some((tag) => tag.trim().replace(/^W\//, "") === etag)
  )
    return new Response(null, { status: 304, headers })

  let body: Uint8Array = asset.data
  if (size) {
    try {
      body = await sharp(asset.data, { limitInputPixels: MAX_IMAGE_PIXELS })
        .resize(size, size, { fit: "cover" })
        .png()
        .toBuffer()
    } catch {
      return new Response("Not found", { status: 404 })
    }
  }

  return new Response(new Uint8Array(body), { headers })
}
