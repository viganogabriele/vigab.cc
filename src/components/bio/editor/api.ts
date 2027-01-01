export class RequestError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message)
  }
}

export async function request(path: string, method = "GET", body?: unknown) {
  const response = await fetch(`/api/${path}`, {
    method,
    // The server fails to parse an empty body announced as JSON.
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
  if (response.status === 404 && method === "GET" && path === "bio/page")
    return null
  const data = await response.json().catch(() => null)
  if (!response.ok)
    throw new RequestError(
      response.status,
      data?.error ??
        // More useful than the "Request validation failed" next to it.
        data?.bodyErrors?.issues?.[0]?.message ??
        data?.message ??
        response.statusText
    )
  return data
}

const MAX_BYTES = 1024 * 1024

/** Shrink an image in the browser, upload it and return its path. */
export async function uploadImage(
  file: File,
  maxSize: number,
  type = "image/webp",
  /** Shrink further rather than fall back to JPEG, which has no transparency. */
  transparent = false
) {
  const bitmap = await createImageBitmap(file).catch(() => {
    throw Error("This file is not an image the browser can read.")
  })
  const canvas = document.createElement("canvas")
  let scale = Math.min(1, maxSize / Math.max(bitmap.width, bitmap.height))
  try {
    // Step down until it fits: a detailed photo can still be over the limit.
    for (let attempt = 0; attempt < 4; attempt++, scale *= 0.7) {
      canvas.width = Math.max(1, Math.round(bitmap.width * scale))
      canvas.height = Math.max(1, Math.round(bitmap.height * scale))
      canvas
        .getContext("2d")
        ?.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      const blob = await encode(canvas, type, transparent)
      if (blob.size > MAX_BYTES) continue
      const { url } = await request("bio/assets", "POST", {
        data: await toBase64(blob),
      })
      return url as string
    }
  } finally {
    bitmap.close()
  }
  throw Error("This image is too large, even after shrinking it.")
}

export const MAX_FILE_MB = 3

/** Store a PDF and return the address it has here. */
export async function uploadFile(file: File): Promise<{ url: string }> {
  if (file.size > MAX_FILE_MB * MAX_BYTES)
    throw Error(`The file is larger than ${MAX_FILE_MB} MB.`)
  return request("files", "POST", {
    filename: file.name,
    data: await toBase64(file),
  })
}

/** Copy the picture of a page, video or song, and return its path. */
export async function fetchCover(url: string): Promise<string> {
  return (await request("bio/covers", "POST", { url })).url
}

async function encode(
  canvas: HTMLCanvasElement,
  type: string,
  transparent: boolean
) {
  const toBlob = (format: string) =>
    new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, format, 0.86))
  // Safari cannot write WebP and returns a PNG, which can be over the limit.
  const wanted = await toBlob(type)
  const blob =
    !transparent && wanted && wanted.type !== type && wanted.size > MAX_BYTES
      ? await toBlob("image/jpeg")
      : wanted
  if (!blob) throw Error("The browser could not convert this image.")
  return blob
}

function toBase64(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(",")[1])
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}
