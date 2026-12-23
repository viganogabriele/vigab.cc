import { env } from "@/env"
import { buildVcard } from "@/lib/vcard"
import { getOpenedBio } from "../opened"

export const dynamic = "force-dynamic"

export async function GET(request: Request) {
  const slug = new URL(request.url).searchParams.get("page")
  const page = (await getOpenedBio(slug))?.page
  if (!page?.vcard) return new Response("Not found", { status: 404 })

  return new Response(
    buildVcard(page.display_name, `https://${env.DOMAIN}`, page.vcard),
    {
      headers: {
        "Content-Type": "text/vcard; charset=utf-8",
        "Content-Disposition": 'attachment; filename="contact.vcf"',
        "Cache-Control": "private, no-store",
      },
    }
  )
}
