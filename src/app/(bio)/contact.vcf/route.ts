import { env } from "@/env"
import { getBioPageCached } from "@/lib/bio-cache"
import { buildVcard } from "@/lib/vcard"
import { getOpenedBio } from "../opened"

export const dynamic = "force-dynamic"

export async function GET(request: Request) {
  const slug = new URL(request.url).searchParams.get("page")
  const page = (await getOpenedBio(slug))?.page
  if (!page?.vcard) return new Response("Not found", { status: 404 })

  // Another page can be named after its subject; the contact is its owner.
  const main = slug ? (await getBioPageCached(null))?.page : null
  const name = main?.display_name ?? page.display_name

  return new Response(buildVcard(name, `https://${env.DOMAIN}`, page.vcard), {
    headers: {
      "Content-Type": "text/vcard; charset=utf-8",
      "Content-Disposition": 'attachment; filename="contact.vcf"',
      "Cache-Control": "private, no-store",
    },
  })
}
