import { unstable_cache } from "next/cache"
import sharp from "sharp"
import { env } from "@/env"
import { MAX_IMAGE_PIXELS } from "@/lib/bio-assets"
import { BIO_CACHE_TAG, getBioPageCached } from "@/lib/bio-cache"
import { localizeBio, pickLanguage } from "@/lib/bio-language"
import {
  isUploadedBioAssetUrl,
  readBioAsset,
  renderBioCardSvg,
} from "@/lib/bio-profile"
import { previewVersion } from "@/lib/bio-seo"
import type { BioPage } from "@/lib/schemas"

export const dynamic = "force-dynamic"

const AVATAR_PX = 168
const avatarFailed = new Error("The photo of a bio card could not be read")

async function avatarDataUri(url: string | null): Promise<string | null> {
  const asset = await readBioAsset(url)
  if (!asset) return null
  try {
    const png = await sharp(asset.data, { limitInputPixels: MAX_IMAGE_PIXELS })
      .resize(AVATAR_PX, AVATAR_PX, { fit: "cover" })
      .png()
      .toBuffer()
    return `data:image/png;base64,${png.toString("base64")}`
  } catch {
    return null
  }
}

/**
 * Uploaded avatars have immutable random filenames, whereas bundled files in
 * `public/bio-assets/` can change bytes under the same path across deploys.
 */
async function avatarCacheVersion(url: string | null): Promise<string> {
  if (!url) return ""
  if (isUploadedBioAssetUrl(url)) return url
  try {
    const asset = await readBioAsset(url)
    return asset ? `${asset.name}:${asset.version}` : url
  } catch {
    return url
  }
}

async function renderCached(
  page: BioPage,
  lang: string,
  side?: "light" | "dark"
): Promise<{ svg: string; fallback: boolean }> {
  let withoutAvatar = ""
  const avatarVersion = await avatarCacheVersion(page.avatar_url)
  try {
    const svg = await unstable_cache(
      async () => {
        const photo = await avatarDataUri(page.avatar_url).catch(
          () => undefined
        )
        const rendered = renderBioCardSvg(page, env.DOMAIN, photo ?? null, side)
        if (photo !== undefined) return rendered
        withoutAvatar = rendered
        throw avatarFailed
      },
      [
        "bio-card-svg-v1",
        env.DOMAIN,
        previewVersion(page),
        avatarVersion,
        lang,
        side ?? "",
      ],
      { tags: [BIO_CACHE_TAG], revalidate: 3600 }
    )()
    return { svg, fallback: false }
  } catch (error) {
    if (error === avatarFailed) return { svg: withoutAvatar, fallback: true }
    throw error
  }
}

/** Embeddable SVG profile card for READMEs and other websites (`/card.svg`). */
export async function GET(request: Request) {
  const data = await getBioPageCached(null)
  if (!data) return new Response("Not found", { status: 404 })

  const params = new URL(request.url).searchParams
  const lang = pickLanguage(
    data.page,
    request.headers.get("accept-language"),
    params.get("lang")
  )
  const rawTheme = params.get("theme")?.toLowerCase()
  const side =
    rawTheme === "light" || rawTheme === "dark" ? rawTheme : undefined
  const localized = localizeBio(data, lang).page
  const { svg, fallback } = await renderCached(localized, lang, side)

  return new Response(svg, {
    headers: {
      "Content-Type": "image/svg+xml; charset=utf-8",
      "Cache-Control": fallback
        ? "no-store"
        : "public, max-age=300, s-maxage=300",
      "Content-Security-Policy": "default-src 'none'; img-src data:",
      "X-Content-Type-Options": "nosniff",
      "Access-Control-Allow-Origin": "*",
      Vary: "Accept-Language",
    },
  })
}
