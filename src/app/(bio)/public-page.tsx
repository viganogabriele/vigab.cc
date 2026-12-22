import type { Metadata } from "next"
import { headers } from "next/headers"
import { notFound } from "next/navigation"
import { after } from "next/server"
import { bioFontVariables } from "@/app/bio-fonts"
import { BioPageView } from "@/components/bio/bio-page-view"
import { ClickTracker } from "@/components/bio/click-tracker"
import { PageTransitions } from "@/components/bio/page-transitions"
import { preloadPictures } from "@/components/bio/pictures"
import { env } from "@/env"
import { analyticsService } from "@/lib/analytics-service"
import { getBioPageCached } from "@/lib/bio-cache"
import { localizeBio, pickLanguage } from "@/lib/bio-language"
import { loadBioLiveData } from "@/lib/bio-live"
import { bioMetadata, jsonLdScript, personJsonLd } from "@/lib/bio-seo"
import { bioViewFrom } from "@/lib/bio-view"
import { selectVisibleBlocks } from "@/lib/bio-visibility"
import { isPageLoad, isVisit } from "@/lib/request-ip"

export type SearchParams = Promise<
  Record<string, string | string[] | undefined>
>

/** The page in the language of this visitor. `null` is the main page. */
async function loadPage(slug: string | null, searchParams: SearchParams) {
  const data = await getBioPageCached(slug)
  if (!data) return null
  const { lang } = await searchParams
  const asked = typeof lang === "string" ? lang : null
  const accepted = (await headers()).get("accept-language")
  return localizeBio(data, pickLanguage(data.page, accepted, asked))
}

export async function publicMetadata(
  slug: string | null,
  searchParams: SearchParams
): Promise<Metadata> {
  const data = await loadPage(slug, searchParams)
  if (!data) return {}
  const langInUrl =
    data.page.other_lang !== null &&
    (await searchParams).lang === data.page.lang
  return bioMetadata(data.page, env.DOMAIN, langInUrl)
}

export async function PublicBioPage({
  slug,
  searchParams,
}: {
  slug: string | null
  searchParams: SearchParams
}) {
  const data = await loadPage(slug, searchParams)
  if (!data) notFound()

  const h = await headers()
  const pageLoad = isPageLoad(h)
  // `PageTransitions` counts the pages opened from another one.
  if (pageLoad && isVisit(h)) {
    const { src, utm_source } = await searchParams
    const view = bioViewFrom(h, data.page.id, [src, utm_source])
    after(() => analyticsService.recordBioViewSafely(view))
  }

  const blocks = selectVisibleBlocks(data.blocks, new Date())
  // Another page is named after its subject, not after its owner.
  const main = slug ? (await loadPage(null, searchParams))?.page : null
  // A page prepared for later brings its pictures too, so it opens complete.
  if (!pageLoad) preloadPictures(data.page.layout_mode, blocks)
  const live = loadBioLiveData(blocks)
  // Slow sites are left out of this view, and ready for the next one.
  after(() => live.done)
  return (
    <div className={`grid min-h-svh ${bioFontVariables}`}>
      <script
        type="application/ld+json"
        // biome-ignore lint/security/noDangerouslySetInnerHtml: JSON with "<" escaped
        dangerouslySetInnerHTML={{
          __html: jsonLdScript(
            personJsonLd(data.page, blocks, env.DOMAIN, main)
          ),
        }}
      />
      <BioPageView page={data.page} blocks={blocks} live={await live.data} />
      {/* Changing language keeps the page mounted, but is a move too. */}
      <PageTransitions
        key={`${data.page.id}-${data.page.lang}`}
        pageId={data.page.id}
      />
      <ClickTracker key={data.page.lang} />
    </div>
  )
}
