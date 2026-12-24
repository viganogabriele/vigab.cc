import { readFile } from "node:fs/promises"
import { env } from "@/env"
import { MAX_IMAGE_PIXELS } from "./bio-assets"

const MAX_BYTES = 5 * 1024 * 1024
/** How long a logo that could not be read is not asked for again. */
const RETRY_MS = 60_000

const pictures = new Map<string, Promise<Buffer>>()

/** The file behind `SITE_LOGO`, which only the owner of the server writes. */
async function readLogo(source: string): Promise<Buffer> {
  if (!/^(https?|data):/i.test(source)) return readFile(source)
  const response = await fetch(source, { signal: AbortSignal.timeout(8_000) })
  if (!response.ok) throw new Error(`it answered ${response.status}`)
  const data = Buffer.from(await response.arrayBuffer())
  if (data.length > MAX_BYTES) throw new Error("it is larger than 5 MB")
  return data
}

async function draw(source: string, size: number) {
  const { default: sharp } = await import("sharp")
  return sharp(await readLogo(source), { limitInputPixels: MAX_IMAGE_PIXELS })
    .resize(size, size, { fit: "contain", background: "#0000" })
    .png()
    .toBuffer()
}

/** `SITE_LOGO` as a square PNG, or null without one that can be read. */
export async function siteLogo(size: number): Promise<Buffer | null> {
  const source = env.SITE_LOGO
  if (!source) return null
  const key = `${size}:${source}`
  let picture = pictures.get(key)
  if (!picture) {
    picture = draw(source, size)
    pictures.set(key, picture)
    picture.catch((error) => {
      console.error(
        "SITE_LOGO cannot be used, so the site shows the default icon:",
        error instanceof Error ? error.message : error
      )
      setTimeout(() => pictures.delete(key), RETRY_MS).unref()
    })
  }
  return picture.catch(() => null)
}
