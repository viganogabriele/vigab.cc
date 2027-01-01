import type { Metadata } from "next"
import { getBioHref } from "@/components/bio/bio-presentation"
import type { BioBlock, BioPage } from "./schemas"

/** Where a page lives; `null` is the main one. */
export const bioPath = (slug: string | null) => (slug ? `/p/${slug}` : "/")

export const PREVIEW_SIZE = { width: 1200, height: 630 }
/** Raise it when the drawing changes: it is then drawn and loaded again. */
export const PREVIEW_VERSION = 7
type Previewed = Pick<BioPage, "updated_at"> &
  Partial<Pick<BioPage, "main_photo" | "avatar_url">>
/**
 * The `v` of the address of the preview, which changes with every save. The
 * photo of the main page changes without one, so it has a part of its own.
 */
export const previewVersion = (page: Previewed) =>
  `${PREVIEW_VERSION}-${+new Date(page.updated_at)}${
    page.main_photo ? `-${shortHash(page.avatar_url ?? "")}` : ""
  }`

/** FNV-1a: tells addresses apart, and keeps nothing secret. */
function shortHash(text: string) {
  let hash = 0x811c9dc5
  for (let i = 0; i < text.length; i++)
    hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193)
  return (hash >>> 0).toString(36)
}

/** Tags for chats, social networks and search engines. */
export function bioMetadata(
  page: Pick<BioPage, "display_name" | "bio" | "lang" | "slug" | "updated_at"> &
    Previewed & { other_lang: string | null },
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

type Person = Pick<BioPage, "display_name" | "bio" | "avatar_url" | "vcard">

/**
 * External profile URL owned by the page author: direct `http(s)` social link
 * pointing outside this site. Used for JSON-LD `sameAs`, `rel="me"`, and
 * `/profile.json`.
 */
export function externalProfileUrl(
  block: Pick<BioBlock, "block_type" | "url_id" | "direct_url" | "short_code">,
  domain?: string
): string | null {
  if (block.block_type !== "social" || block.url_id != null) return null
  const href = getBioHref(block)
  if (!href || !/^https?:/i.test(href)) return null
  if (domain && isOwnSite(href, domain)) return null
  return href
}

/**
 * Tells search engines whose page this is and which profiles are theirs. The
 * person is always who the main page names: the name of another page is its
 * title, like "Projects".
 */
export function personJsonLd(
  page: Person & Pick<BioPage, "lang" | "slug">,
  blocks: readonly Pick<
    BioBlock,
    "block_type" | "url_id" | "direct_url" | "short_code"
  >[],
  domain: string,
  /** The main page, when `page` is another one and the main one is online. */
  main?: Person | null
) {
  const site = `https://${domain}`
  // Short links only redirect to a profile, so they do not identify it.
  const profiles = blocks.flatMap((block) => {
    const href = externalProfileUrl(block, domain)
    return href ? [href] : []
  })
  const person = page.slug ? main : page
  return {
    "@context": "https://schema.org",
    "@type": "ProfilePage",
    url: site + bioPath(page.slug),
    inLanguage: page.lang,
    name: page.slug ? page.display_name : undefined,
    // Without the main page nobody says who the person is, so neither do we.
    mainEntity: person
      ? {
          "@type": "Person",
          // The same person on every page of the site.
          "@id": `${site}/#person`,
          name: person.display_name,
          url: site,
          description: person.bio || undefined,
          image: person.avatar_url
            ? new URL(person.avatar_url, site).href
            : undefined,
          jobTitle: person.vcard?.title || undefined,
          worksFor: person.vcard?.organization
            ? { "@type": "Organization", name: person.vcard.organization }
            : undefined,
          sameAs: profiles.length ? [...new Set(profiles)] : undefined,
        }
      : undefined,
  }
}

/** A link to this site, like "All my links", is not a profile elsewhere. */
function isOwnSite(href: string, domain: string) {
  const host = (url: string) => URL.parse(url)?.hostname.replace(/^www\./, "")
  return host(href) === host(`https://${domain}`)
}

/** JSON that cannot close the script element it is written in. */
export const jsonLdScript = (data: unknown) =>
  JSON.stringify(data).replace(/</g, "\\u003c")
