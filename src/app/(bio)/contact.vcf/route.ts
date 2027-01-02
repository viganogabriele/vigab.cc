import sharp from "sharp"
import { env } from "@/env"
import { MAX_IMAGE_PIXELS } from "@/lib/bio-assets"
import { getBioPageCached } from "@/lib/bio-cache"
import { readBioAsset } from "@/lib/bio-profile"
import { photoDisposition } from "@/lib/photo-response"
import { buildVcard } from "@/lib/vcard"
import { getOpenedBio } from "../opened"

export const dynamic = "force-dynamic"

/**
 * The whole photo as a JPEG, the one format every phone reads. Phones show it as
 * large as the screen, so it must stay sharp there.
 */
async function contactPhoto(url: string | null) {
  try {
    const asset = await readBioAsset(url)
    if (!asset) return null
    return await sharp(asset.data, { limitInputPixels: MAX_IMAGE_PIXELS })
      .rotate()
      .resize(1400, 1400, { fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: 90, chromaSubsampling: "4:4:4" })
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

  // Another page can be named after its subject; the contact is its owner. A
  // main page with a password gives neither its name nor its photo elsewhere.
  const owner = slug ? (await getBioPageCached(null))?.page : page
  const name = owner?.display_name ?? page.display_name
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
