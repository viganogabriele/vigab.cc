import { readFile, stat } from "node:fs/promises"
import { env } from "@/env"
import { MAX_IMAGE_PIXELS } from "./bio-assets"

const MAX_BYTES = 5 * 1024 * 1024
/** How long a logo that could not be read is not asked for again. */
const RETRY_MS = 60_000

const sources = new Map<string, Promise<Buffer>>()
const pictures = new Map<string, Promise<Buffer>>()

async function readBoundedStream(response: Response): Promise<Buffer> {
  const declared = Number(response.headers.get("content-length"))
  if (Number.isFinite(declared) && declared > MAX_BYTES) {
    throw new Error("it is larger than 5 MB")
  }
  const reader = response.body?.getReader()
  if (!reader) {
    const data = Buffer.from(await response.arrayBuffer())
    if (data.length > MAX_BYTES) throw new Error("it is larger than 5 MB")
    return data
  }
  const chunks: Uint8Array[] = []
  let total = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > MAX_BYTES) {
      await reader.cancel().catch(() => {})
      throw new Error("it is larger than 5 MB")
    }
    chunks.push(value)
  }
  return Buffer.concat(chunks, total)
}

/** The file behind `SITE_LOGO`, which only the owner of the server writes. */
async function readLogo(source: string): Promise<Buffer> {
  if (!/^(https?|data):/i.test(source)) {
    const info = await stat(source)
    if (info.size > MAX_BYTES) throw new Error("it is larger than 5 MB")
    return readFile(source)
  }
  const response = await fetch(source, { signal: AbortSignal.timeout(8_000) })
  if (!response.ok) throw new Error(`it answered ${response.status}`)
  return readBoundedStream(response)
}

function loadSource(source: string): Promise<Buffer> {
  let raw = sources.get(source)
  if (!raw) {
    raw = readLogo(source)
    sources.set(source, raw)
    raw.catch(() => {
      setTimeout(() => sources.delete(source), RETRY_MS).unref()
    })
  }
  return raw
}

async function draw(source: string, size: number) {
  const { default: sharp } = await import("sharp")
  return sharp(await loadSource(source), { limitInputPixels: MAX_IMAGE_PIXELS })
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
