import { MAX_UPLOAD_BYTES } from "@/lib/bio-assets"
import { BioError, bioService } from "@/lib/bio-service"
import { fitImage, readLimited, readUploadToken } from "@/lib/bio-upload"

const answer = (status: number, body: { url: string } | { error: string }) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } })

/**
 * Receives the bytes of one image. The token of `POST /bio/uploads` is the only
 * credential: sessions and API tokens do not count here.
 */
export async function POST(request: Request): Promise<Response> {
  const token = request.headers
    .get("authorization")
    ?.match(/^Bearer\s+(\S+)$/i)?.[1]
  const id = token && readUploadToken(token)
  if (!id)
    return answer(401, {
      error: "This upload permission is invalid or expired",
    })

  const tooLarge = () =>
    answer(413, { error: `The file is larger than ${MAX_UPLOAD_BYTES} bytes` })
  if (Number(request.headers.get("content-length")) > MAX_UPLOAD_BYTES)
    return tooLarge()
  try {
    // Before the work on the image; `createAsset()` has the last word.
    await bioService.checkUnusedUpload(id)
    const data = await readLimited(request.body, MAX_UPLOAD_BYTES)
    if (!data) return tooLarge()
    const url = await bioService.createAsset(await fitImage(data), id)
    return answer(201, { url })
  } catch (error) {
    if (error instanceof BioError)
      return answer(error.status, { error: error.message })
    throw error
  }
}
