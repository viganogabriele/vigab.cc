import sharp from "sharp"
import { MAX_IMAGE_PIXELS } from "./bio-assets"
import { parseAvatarSize, readBioAsset } from "./bio-profile"

/** Latin letters that do not come apart into a plain one and an accent. */
const PLAIN_LETTERS: Record<string, string> = {
  ß: "ss",
  æ: "ae",
  œ: "oe",
  ø: "o",
  ł: "l",
  đ: "d",
  ð: "d",
  þ: "th",
  ı: "i",
}

const dashed = (text: string) => text.replace(/^-+|-+$/g, "")

/**
 * `Content-Disposition` that saves a photo with the name of its person. Names
 * in other alphabets go in `filename*`, next to a plain one for old clients.
 */
export function photoDisposition(name: string, extension: string): string {
  const full = dashed(
    name
      .normalize("NFC")
      .toLowerCase()
      .replace(/['’]/g, "")
      .replace(/[^\p{L}\p{N}\p{M}]+/gu, "-")
  )
  const latin = full
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[ßæœøłđðþı]/g, (letter) => PLAIN_LETTERS[letter])
  const plain = dashed(latin.replace(/[^a-z0-9]+/g, "-")) || "avatar"
  const header = `attachment; filename="${plain}.${extension}"`
  return !full || /^[a-z0-9-]*$/.test(latin)
    ? header
    : `${header}; filename*=UTF-8''${encodeURIComponent(`${full}.${extension}`)}`
}

const notFound = () => new Response("Not found", { status: 404 })

/**
 * A photo of the main page at its fixed address: `/avatar`, and `/avatar-png`
 * with `cutout`, which is always a PNG and never cropped. `?s=` makes it
 * smaller, never larger than the file, and `?download` saves it.
 */
export async function photoResponse(
  request: Request,
  { url, name, cutout }: { url: string | null; name: string; cutout?: boolean }
): Promise<Response> {
  const asset = await readBioAsset(url)
  if (!asset) return notFound()

  const params = new URL(request.url).searchParams
  const size = parseAvatarSize(params.get("s") ?? params.get("size"))
  const convert = size !== null || (cutout && asset.contentType !== "image/png")
  const etag = `"${asset.version}${cutout ? "-png" : ""}${size ? `-${size}` : ""}"`

  const headers: Record<string, string> = {
    "Content-Type": convert ? "image/png" : asset.contentType,
    "Cache-Control": "public, max-age=300, s-maxage=300",
    ETag: etag,
    "Access-Control-Allow-Origin": "*",
    "X-Content-Type-Options": "nosniff",
    ...(params.has("download") && {
      "Content-Disposition": photoDisposition(
        name,
        convert ? "png" : asset.extension
      ),
    }),
    ...(!convert &&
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
  if (convert) {
    try {
      const image = sharp(asset.data, { limitInputPixels: MAX_IMAGE_PIXELS })
      if (cutout) {
        // A PNG has no note of how the picture was turned.
        image.rotate()
        if (size)
          image.resize(size, size, { fit: "inside", withoutEnlargement: true })
      } else if (size) {
        const { width, height } = await image.metadata()
        const side = Math.min(size, width, height)
        image.resize(side, side, { fit: "cover" })
      }
      body = await image.png().toBuffer()
    } catch {
      return notFound()
    }
  }

  return new Response(new Uint8Array(body), { headers })
}
