import { unstable_cache } from "next/cache"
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
 * iCloud refuses contacts over 256 KB, and the card writes the photo as text,
 * which makes it two fifths larger.
 */
const MAX_PHOTO_BYTES = 180_000

/** Size and quality to try, from the best, until the photo is small enough. */
const PHOTO_STEPS = [
  [2000, 86],
  [2000, 78],
  [2000, 70],
  [1600, 76],
  [1200, 76],
  [800, 70],
] as const

/**
 * The whole photo as a JPEG, the one format every phone reads. Phones show it as
 * large as the screen, so it must stay sharp there. It takes a second or two to
 * make, and an address always holds the same image, so it is kept.
 */
const jpegCached = unstable_cache(
  async (url: string) => {
    const asset = await readBioAsset(url)
    if (!asset) return null
    for (const [side, quality] of PHOTO_STEPS) {
      const photo = await sharp(asset.data, {
        limitInputPixels: MAX_IMAGE_PIXELS,
      })
        .rotate()
        .resize(side, side, { fit: "inside", withoutEnlargement: true })
        .flatten({ background: "#ffffff" })
        .jpeg({ quality, mozjpeg: true })
        .toBuffer()
      if (photo.length <= MAX_PHOTO_BYTES) return photo.toString("base64")
    }
    return null
  },
  // Change it together with the steps above.
  ["contact-photo-v1"],
  { revalidate: 30 * 24 * 3600 }
)

async function contactPhoto(url: string | null) {
  try {
    const photo = url && (await jpegCached(url))
    return photo ? Buffer.from(photo, "base64") : null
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
