import type { Metadata } from "next"
import { headers } from "next/headers"
import { notFound, redirect } from "next/navigation"
import { after } from "next/server"
import { bioFontVariables } from "@/app/bio-fonts"
import { BioPageView } from "@/components/bio/bio-page-view"
import { sceneOf } from "@/components/bio/bio-presentation"
import { ClickTracker } from "@/components/bio/click-tracker"
import { Optional } from "@/components/bio/optional"
import { PageTransitions } from "@/components/bio/page-transitions"
import { preloadPictures } from "@/components/bio/pictures"
import { WhenArrived } from "@/components/bio/when-arrived"
import { env } from "@/env"
import { analyticsService } from "@/lib/analytics-service"
import {
  getBioPageCached,
  getBioPagesCached,
  getPublicBioCached,
  withShownPhoto,
} from "@/lib/bio-cache"
import { localizeBio, pickLanguage } from "@/lib/bio-language"
import { loadBioLiveData } from "@/lib/bio-live"
import { bioMetadata, bioPath, jsonLdScript, personJsonLd } from "@/lib/bio-seo"
import { bioService } from "@/lib/bio-service"
import { bioViewFrom } from "@/lib/bio-view"
import { selectForVisitor, selectVisibleBlocks } from "@/lib/bio-visibility"
import { isPageLoad, isPreviewCrawler, isVisit } from "@/lib/request-ip"
import type { RootBioPage } from "@/lib/schemas"
import { isIgnoredVisitor } from "@/lib/visits"
import { LockedPage } from "./locked-page"
import { hasOpened } from "./opened"

export type SearchParams = Promise<
  Record<string, string | string[] | undefined>
>

const text = (value: string | string[] | undefined) =>
  typeof value === "string" ? value : null

/** In the language of this visitor. */
async function localize(data: RootBioPage, searchParams: SearchParams) {
  const accepted = (await headers()).get("accept-language")
  const asked = text((await searchParams).lang)
  return localizeBio(data, pickLanguage(data.page, accepted, asked))
}

export async function publicMetadata(
  slug: string | null,
  searchParams: SearchParams
): Promise<Metadata> {
  const open = await getBioPageCached(slug)
  const { draft } = await searchParams
  // Nothing about a page behind a password, or not published yet, may leak
  // into a chat or a search engine.
  if (!open || draft)
    return { title: env.DOMAIN, robots: { index: false, follow: false } }
  const data = await localize(open, searchParams)
  const langInUrl =
    data.page.other_lang !== null &&
    (await searchParams).lang === data.page.lang
  return {
    ...bioMetadata(data.page, env.DOMAIN, langInUrl),
    ...(open.visibility === "unlisted" && {
      robots: { index: false, follow: false },
    }),
  }
}

/** The menu between the pages that asked to be in it. */
async function menuOf(slug: string | null, label: string) {
  if (!label) return undefined
  return (await getBioPagesCached())
    .filter((page) => page.menu && (page.listed || page.slug === slug))
    .map((page) => ({
      label: page.menu,
      href: bioPath(page.slug),
      current: page.slug === slug,
    }))
}

export async function PublicBioPage({
  slug,
  searchParams,
}: {
  slug: string | null
  searchParams: SearchParams
}) {
  const { src, utm_source, via: asked, draft } = await searchParams
  const h = await headers()
  const token = text(draft)
  const preview = token ? await bioService.getDraftByToken(slug, token) : null
  if (preview) preview.page = await withShownPhoto(slug, preview.page)
  if (token && !preview) notFound()
  const open = preview ? null : await getPublicBioCached(slug)
  if (!preview && !open) notFound()
  if (open?.takeover && !isPreviewCrawler(h)) redirect(open.takeover.url)
  if (open?.lock && !(await hasOpened(open.page.id, open.lock)))
    return (
      // Says nothing about how the page looks.
      <WhenArrived look={{ scene: "locked", motion: true, transition: "auto" }}>
        <LockedPage slug={slug} italian={open.page.lang.startsWith("it")} />
      </WhenArrived>
    )
  const data = await localize((preview ?? open) as RootBioPage, searchParams)
  const via = text(asked)?.toLowerCase() ?? null

  const pageLoad = isPageLoad(h)
  // `PageTransitions` counts the pages opened from another one.
  if (!preview && pageLoad && isVisit(h) && !isIgnoredVisitor(h)) {
    const view = bioViewFrom(h, data.page.id, [src, utm_source, asked])
    after(() => analyticsService.recordBioViewSafely(view))
  }

  const blocks = selectForVisitor(
    selectVisibleBlocks(data.blocks, new Date()),
    { via, lang: data.page.lang }
  )
  // Another page is named after its subject, not after its owner.
  const owner = slug ? await getBioPageCached(null) : null
  const main = owner && (await localize(owner, searchParams)).page
  // A page prepared for later brings its pictures too, so it opens complete.
  preloadPictures(data.page.layout_mode, blocks, pageLoad)
  const live = loadBioLiveData(blocks)
  // Slow sites are left out of this view, and ready for the next one.
  after(() => live.done)
  const [liveData, menu] = await Promise.all([
    live.data,
    menuOf(slug, data.page.style.menu),
  ])
  return (
    <WhenArrived
      look={{
        scene: sceneOf(data.page),
        motion: data.page.style.motion,
        transition: data.page.style.transition,
      }}
    >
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
        <BioPageView
          page={data.page}
          domain={env.DOMAIN}
          blocks={blocks}
          live={liveData}
          menu={menu}
        />
        {preview ? (
          <p className="fixed inset-x-0 top-0 z-50 bg-black/80 py-1.5 text-center text-xs text-white">
            {data.page.lang.startsWith("it")
              ? "Anteprima privata: non ancora pubblicata"
              : "Private preview: not published yet"}
          </p>
        ) : (
          <>
            <Optional>
              <PageTransitions pageId={data.page.id} byServer={pageLoad} />
            </Optional>
            <Optional>
              <ClickTracker key={data.page.lang} />
            </Optional>
          </>
        )}
      </div>
    </WhenArrived>
  )
}
