import { createHmac, timingSafeEqual } from "node:crypto"
import { nanoid } from "nanoid"
import { env } from "@/env"
import { getAppUrl, isSessionSecretConfigured } from "./auth"
import {
  bioAssetType,
  MAX_ASSET_BYTES,
  MAX_IMAGE_PIXELS,
  MAX_UPLOAD_BYTES,
  UPLOAD_SIDE,
} from "./bio-assets"
import { BioError } from "./bio-service"

const TTL_SECONDS = 10 * 60

/** The purpose is part of what is signed: the secret has other uses. */
const sign = (payload: string) =>
  createHmac("sha256", env.SESSION_SECRET as string)
    .update(`bio-upload:${payload}`)
    .digest("base64url")

/**
 * A permission to upload one image, for who cannot send a file through the API,
 * or `null` without a real secret. The token goes in a header, because logs
 * keep the address of a request.
 */
export function createUploadTicket(now = Date.now()) {
  if (!isSessionSecretConfigured()) return null
  const expires = Math.floor(now / 1000) + TTL_SECONDS
  const payload = `${expires}.${nanoid()}`
  const url = `${getAppUrl()}/api/bio-upload`
  const authorization = `Bearer ${payload}.${sign(payload)}`
  return {
    url,
    method: "POST" as const,
    headers: { Authorization: authorization },
    expires_at: new Date(expires * 1000).toISOString(),
    max_bytes: MAX_UPLOAD_BYTES,
    max_pixels: MAX_IMAGE_PIXELS,
    resized_to: UPLOAD_SIDE,
    curl: `curl -sS --fail-with-body -H 'Authorization: ${authorization}' -H 'Content-Type: application/octet-stream' --data-binary '@/path/to/image.png' '${url}'`,
  }
}

/** The id of a valid token, which names the image, so it works only once. */
export function readUploadToken(
  token: string,
  now = Date.now()
): string | null {
  if (!isSessionSecretConfigured()) return null
  const [, payload, expires, id, signature] =
    token.match(/^((\d{1,12})\.([\w-]{21}))\.([\w-]{43})$/) ?? []
  if (!payload) return null
  if (!timingSafeEqual(Buffer.from(signature), Buffer.from(sign(payload))))
    return null
  return Number(expires) * 1000 > now ? id : null
}

/** Read a body, and stop as soon as it is over the limit: `null`. */
export async function readLimited(
  body: ReadableStream<Uint8Array> | null,
  limit: number
): Promise<Buffer | null> {
  const chunks: Uint8Array[] = []
  const reader = body?.getReader()
  let size = 0
  while (reader) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.length
    if (size > limit) {
      await reader.cancel()
      return null
    }
    chunks.push(value)
  }
  return Buffer.concat(chunks)
}

/**
 * Make an image fit the uploads, whole and with its transparency. One that
 * already fits stays as it is, unless it carries metadata: photos hold the
 * place where they were taken, and uploads are public.
 */
export async function fitImage(data: Buffer): Promise<Buffer> {
  if (!bioAssetType(data))
    throw new BioError(400, "Upload a WebP, PNG or JPEG image")
  const { default: sharp } = await import("sharp")
  const unreadable = () => {
    throw new BioError(400, "The image cannot be read")
  }
  const { width, height, exif, xmp, iptc } = await sharp(data, {
    limitInputPixels: false,
  })
    .metadata()
    .catch(unreadable)
  if (width * height > MAX_IMAGE_PIXELS)
    throw new BioError(
      400,
      `The image has more than ${MAX_IMAGE_PIXELS} pixels. Shrink it first.`
    )
  const longest = Math.max(width, height)
  if (
    longest <= UPLOAD_SIDE &&
    data.length <= MAX_ASSET_BYTES &&
    !exif &&
    !xmp &&
    !iptc
  )
    return data

  // Step down until it fits: a detailed photo can still be over the limit.
  let side = Math.min(UPLOAD_SIDE, longest)
  for (let attempt = 0; attempt < 4; attempt++, side = Math.round(side * 0.7)) {
    const fitted = await sharp(data, { limitInputPixels: MAX_IMAGE_PIXELS })
      .rotate()
      .resize(side, side, { fit: "inside", withoutEnlargement: true })
      .webp({ quality: 86 })
      .toBuffer()
      .catch(unreadable)
    if (fitted.length <= MAX_ASSET_BYTES) return fitted
  }
  throw new BioError(400, "The image is too large, even after shrinking it")
}
