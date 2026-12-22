import type { Metadata } from "next"
import { getBioHref } from "@/components/bio/bio-presentation"
import type { BioBlock, BioPage } from "./schemas"

/** Where a page lives; `null` is the main one. */
export const bioPath = (slug: string | null) => (slug ? `/p/${slug}` : "/")

export const PREVIEW_SIZE = { width: 1200, height: 630 }
/** Raise it when the drawing changes: it is then drawn and loaded again. */
export const PREVIEW_VERSION = 3
/** The `v` of the address of the preview, which changes with every save. */
export const previewVersion = (page: Pick<BioPage, "updated_at">) =>
  `${PREVIEW_VERSION}-${+new Date(page.updated_at)}`

/** Tags for chats, social networks and search engines. */
export function bioMetadata(
  page: Pick<
    BioPage,
    "display_name" | "bio" | "lang" | "slug" | "updated_at"
  > & { other_lang: string | null },
  domain: string,
  /** The address chose the language, so what is shared must keep it. */
  langInUrl: boolean
): Metadata {
  const { display_name: title, lang, other_lang } = page
  const description = page.bio.replace(/\s+/g, " ").trim()
  const path = bioPath(page.slug)
  // Next.js drops the query of "/" from these tags; /links is the same page.
  const inLanguage = (code: string) =>
    `${page.slug ? path : "/links"}?lang=${encodeURIComponent(code)}`
  const url = langInUrl ? inLanguage(lang) : path
  const image = `${page.slug ? path : ""}/preview.png?lang=${encodeURIComponent(lang)}&v=${previewVersion(page)}`
  return {
    metadataBase: new URL(`https://${domain}`),
    title,
    description: description || null,
    robots: { index: true, follow: true, "max-image-preview": "large" },
    alternates: {
      canonical: url,
      ...(other_lang && {
        languages: {
          [lang]: inLanguage(lang),
          [other_lang]: inLanguage(other_lang),
          "x-default": path,
        },
      }),
    },
    openGraph: {
      type: "profile",
      siteName: domain,
      title,
      // Some validators ask for a description even when there is none.
      description: description || title,
      url,
      locale: ogLocale(lang),
      ...(other_lang && { alternateLocale: ogLocale(other_lang) }),
      images: [{ url: image, ...PREVIEW_SIZE, type: "image/png", alt: title }],
    },
    // X reads the rest from the Open Graph tags; Next.js repeats them for it.
    twitter: { card: "summary_large_image" },
  }
}

/** "it" as "it_IT", the only form Facebook and LinkedIn accept. */
function ogLocale(lang: string) {
  try {
    const { language, region } = new Intl.Locale(lang).maximize()
    return region && `${language}_${region}`
  } catch {
    // Pages stored before languages were checked can hold any text.
    return undefined
  }
}

/** Tells search engines whose page this is and which profiles are theirs. */
export function personJsonLd(
  page: Pick<
    BioPage,
    "display_name" | "bio" | "avatar_url" | "lang" | "slug" | "vcard"
  >,
  blocks: readonly Pick<
    BioBlock,
    "block_type" | "url_id" | "direct_url" | "short_code"
  >[],
  domain: string
) {
  const site = `https://${domain}`
  // Short links only redirect to a profile, so they do not identify it.
  const profiles = blocks.flatMap((block) => {
    const href = block.block_type === "social" && getBioHref(block)
    return href && /^https?:/i.test(href) ? [href] : []
  })
  return {
    "@context": "https://schema.org",
    "@type": "ProfilePage",
    url: site + bioPath(page.slug),
    inLanguage: page.lang,
    mainEntity: {
      "@type": "Person",
      // The same person on every page of the site.
      "@id": `${site}/#person`,
      name: page.display_name,
      url: site,
      description: page.bio || undefined,
      image: page.avatar_url ? new URL(page.avatar_url, site).href : undefined,
      jobTitle: page.vcard?.title || undefined,
      worksFor: page.vcard?.organization
        ? { "@type": "Organization", name: page.vcard.organization }
        : undefined,
      sameAs: profiles.length ? [...new Set(profiles)] : undefined,
    },
  }
}

/** JSON that cannot close the script element it is written in. */
export const jsonLdScript = (data: unknown) =>
  JSON.stringify(data).replace(/</g, "\\u003c")
