import { bioAssetType, MAX_IMAGE_PIXELS } from "./bio-assets"
import { parseEmbed } from "./bio-embeds"
import { ownHosts } from "./domains"
import { attribute } from "./feed"
import { BlockedUrlError, safeFetch } from "./safe-fetch"

/** Why a link has no picture, in words for its editor. */
export class CoverError extends Error {}

const MAX_PAGE_BYTES = 1024 * 1024
const MAX_IMAGE_BYTES = 8 * 1024 * 1024
/** Enough for the largest card on a sharp screen. */
const MAX_SIDE = 1280

/** The picture a page offers to those who share it. */
export function sharedImage(html: string, baseUrl: string): string | null {
  // `[^<>]*` keeps a tag that is never closed from scanning the whole page.
  const tags = html.match(/<meta\s[^<>]*>/gi) ?? []
  for (const wanted of ["og:image:secure_url", "og:image", "twitter:image"]) {
    for (const tag of tags) {
      const name = attribute(tag, "property") || attribute(tag, "name")
      const content = attribute(tag, "content")
      if (name.toLowerCase() !== wanted || !content) continue
      const url = URL.parse(content, baseUrl)
      if (url) return url.href
    }
  }
  return null
}

/**
 * A picture for a card, copied here so that visitors never ask the other site
 * for it. Answers with a WebP that is small enough to be stored.
 */
export async function fetchCover(
  url: string,
  fetcher: typeof safeFetch = safeFetch
): Promise<Buffer> {
  const blockedHosts = ownHosts()
  const get = async (address: string, maxBytes: number, accept: string) => {
    const response = await fetcher(address, {
      timeoutMs: 8000,
      maxBytes,
      // Our own links would count a visit, or use up a one-time link.
      blockedHosts,
      headers: {
        accept,
        "user-agent": "Mozilla/5.0 (compatible; link preview)",
      },
    })
    return response.status === 200 ? response : null
  }

  const convert = async (body: Buffer) => {
    const { default: sharp } = await import("sharp")
    return sharp(body, { limitInputPixels: MAX_IMAGE_PIXELS })
      .rotate()
      .resize(MAX_SIDE, MAX_SIDE, { fit: "inside", withoutEnlargement: true })
      .webp({ quality: 80 })
      .toBuffer()
  }

  const candidates = async (): Promise<
    Array<{ url: string; body?: Buffer }>
  > => {
    const embed = parseEmbed(url)
    const video = embed?.src.match(/\/embed\/([\w-]{11})\?/)?.[1]
    if (embed?.provider === "YouTube" && video)
      // The large one does not exist for every video.
      return ["maxresdefault", "hqdefault"].map((size) => ({
        url: `https://i.ytimg.com/vi/${video}/${size}.jpg`,
      }))
    if (embed?.provider === "Spotify") {
      const answer = await get(
        `https://open.spotify.com/oembed?url=${encodeURIComponent(url)}`,
        64 * 1024,
        "application/json"
      )
      const cover = answer && JSON.parse(String(answer.body)).thumbnail_url
      return typeof cover === "string" ? [{ url: cover }] : []
    }
    const page = await get(url, MAX_PAGE_BYTES, "text/html,*/*")
    if (!page) return []
    // The link can be the picture itself; reuse the body if it fit completely.
    if (bioAssetType(page.body)) {
      return [
        page.body.length < MAX_PAGE_BYTES
          ? { url: page.url, body: page.body }
          : { url: page.url },
      ]
    }
    const image = sharedImage(String(page.body), page.url)
    return image ? [{ url: image }] : []
  }

  try {
    for (const candidate of await candidates()) {
      if (candidate.body) return await convert(candidate.body)
      const image = await get(
        candidate.url,
        MAX_IMAGE_BYTES + 1,
        "image/webp,image/png,image/jpeg"
      )
      if (
        !image ||
        image.body.length > MAX_IMAGE_BYTES ||
        !bioAssetType(image.body)
      )
        continue
      return await convert(image.body)
    }
  } catch (error) {
    throw new CoverError(
      error instanceof BlockedUrlError
        ? "This address cannot be read from here. Upload a picture instead."
        : "The picture could not be read. Upload one instead."
    )
  }
  throw new CoverError(
    "This link does not offer a picture. Upload one instead."
  )
}
