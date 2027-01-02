import sharp from "sharp"
import { env } from "@/env"
import { MAX_IMAGE_PIXELS } from "@/lib/bio-assets"
import { getBioPageCached } from "@/lib/bio-cache"
import { readBioAsset } from "@/lib/bio-profile"
import { photoDisposition } from "@/lib/photo-response"
import { buildVcard } from "@/lib/vcard"
import { getOpenedBio } from "../opened"

export const dynamic = "force-dynamic"

/** The whole photo as a small JPEG, the one format every phone reads. */
async function contactPhoto(url: string | null) {
  try {
    const asset = await readBioAsset(url)
    if (!asset) return null
    return await sharp(asset.data, { limitInputPixels: MAX_IMAGE_PIXELS })
      .rotate()
      .resize(600, 600, { fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: 82 })
      .toBuffer()
  } catch (error) {
    // The contact is worth saving without its photo too.
    console.error("Contact photo failed", error)
    return null
  }
}

export async function GET(request: Request) {
  const slug = new URL(request.url).searchParams.get("page")
  const page = (await getOpenedBio(slug))?.page
  if (!page?.vcard) return new Response("Not found", { status: 404 })

  // Another page can be named after its subject; the contact is its owner.
  const main = slug ? (await getBioPageCached(null))?.page : null
  const name = main?.display_name ?? page.display_name
  // A main page with a password does not show its photo here either.
  const owner = slug ? (await getOpenedBio(null))?.page : page
  const photo = await contactPhoto(owner?.avatar_url ?? null)

  return new Response(
    buildVcard(name, `https://${env.DOMAIN}`, page.vcard, photo),
    {
      headers: {
        "Content-Type": "text/vcard; charset=utf-8",
        "Content-Disposition": photoDisposition(name, "vcf"),
        "Cache-Control": "private, no-store",
      },
    }
  )
}
