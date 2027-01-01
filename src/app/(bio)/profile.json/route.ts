import { env } from "@/env"
import { getBioPageCached } from "@/lib/bio-cache"
import { localizeBio, pickLanguage } from "@/lib/bio-language"
import { buildBioProfile } from "@/lib/bio-profile"

export const dynamic = "force-dynamic"

/** Machine-readable public profile of the root bio page (`/profile.json`). */
export async function GET(request: Request) {
  const data = await getBioPageCached(null)
  if (!data || data.visibility !== "public")
    return new Response("Not found", { status: 404 })

  const params = new URL(request.url).searchParams
  const lang = pickLanguage(
    data.page,
    request.headers.get("accept-language"),
    params.get("lang")
  )
  const localized = localizeBio(data, lang)
  const profile = buildBioProfile(
    { ...localized, cutout_public: data.cutout_public },
    env.DOMAIN
  )

  return new Response(JSON.stringify(profile, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, max-age=300, s-maxage=300",
      "Access-Control-Allow-Origin": "*",
      Vary: "Accept-Language",
    },
  })
}
