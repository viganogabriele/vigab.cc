import { libraryService } from "@/lib/library-service"

/** Documents stored from the dashboard. */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ name: string }> }
) {
  const { name } = await params
  const file = /^d-[\w-]{21}\.pdf$/.test(name)
    ? await libraryService.getFile(name)
    : null
  if (!file) return new Response("Not found", { status: 404 })
  const ascii = file.filename.replace(/[^\x20-\x7e]|["\\]/g, "_")
  return new Response(new Uint8Array(file.data), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(file.filename)}`,
      // Deleting a file must take it offline, so it is not kept for long.
      "Cache-Control": "public, max-age=300, s-maxage=300",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex",
    },
  })
}
