import type { MetadataRoute } from "next"
import { getBioPageCached, getBioPagesCached } from "@/lib/bio-cache"
import { isLanguageTag } from "@/lib/bio-language"
import { bioPath } from "@/lib/bio-seo"
import { siteUrl } from "@/lib/site"

export const dynamic = "force-dynamic"

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const pages = (await getBioPagesCached()).filter(({ listed }) => listed)
  return Promise.all(
    pages.map(async ({ slug, updated_at }) => {
      const url = `${siteUrl()}${bioPath(slug)}`
      const page = (await getBioPageCached(slug))?.page
      const languages = page?.translation
        ? [page.lang, page.translation.lang]
        : []
      return {
        url,
        lastModified: updated_at,
        // Next.js does not escape these, so odd text would break the file.
        ...(languages.length > 0 &&
          languages.every(isLanguageTag) && {
            alternates: {
              languages: Object.fromEntries(
                languages.map((lang) => [lang, `${url}?lang=${lang}`])
              ),
            },
          }),
      }
    })
  )
}
