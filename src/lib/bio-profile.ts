import { createHash } from "node:crypto"
import { readFile } from "node:fs/promises"
import path from "node:path"
import { getBioHref, resolveBioLook } from "@/components/bio/bio-presentation"
import { BIO_ASSET_TYPES, MAX_IMAGE_SIDE } from "@/lib/bio-assets"
import { externalProfileUrl } from "@/lib/bio-seo"
import { bioService } from "@/lib/bio-service"
import { selectForVisitor, selectVisibleBlocks } from "@/lib/bio-visibility"
import { splitCode } from "@/lib/codes"
import type { BioBlock, BioPage, RootBioPage } from "@/lib/schemas"
import { isStoredShortCode } from "@/lib/validations"

const AVATAR_SIZES = [64, 128, 256, 512, 1024, 2048, MAX_IMAGE_SIDE] as const
export type AvatarSize = (typeof AVATAR_SIZES)[number]

const LOCAL_ASSET_TYPES = {
  ...BIO_ASSET_TYPES,
  jpeg: "image/jpeg",
  gif: "image/gif",
  avif: "image/avif",
  svg: "image/svg+xml",
} as const

type LocalAssetExtension = keyof typeof LOCAL_ASSET_TYPES

const LOCAL_BIO_ASSET_RE =
  /^\/bio-assets\/((?:[\w-]+\/)*[\w-]+(?:\.[\w-]+)*\.(png|jpe?g|gif|webp|avif|svg))$/i
const UPLOADED_BIO_ASSET_RE = /^u-[\w-]{21}\.(webp|png|jpg)$/

export interface LoadedBioAsset {
  name: string
  extension: LocalAssetExtension
  contentType: (typeof LOCAL_ASSET_TYPES)[LocalAssetExtension]
  data: Uint8Array
  /** Stable content version for ETags and cache keys. */
  version: string
}

export function isUploadedBioAssetUrl(url: string | null): boolean {
  const match = url?.match(LOCAL_BIO_ASSET_RE)
  return Boolean(match && UPLOADED_BIO_ASSET_RE.test(match[1]))
}

/**
 * Load a local bio image from Postgres (`u-...`) or `public/bio-assets/`
 * (including nested subdirectories accepted by `isAllowedImageUrl`).
 * Throws on transient read errors; returns `null` when missing or not local.
 */
export async function readBioAsset(
  url: string | null
): Promise<LoadedBioAsset | null> {
  const match = url?.match(LOCAL_BIO_ASSET_RE)
  if (!match) return null
  const name = match[1]
  const extension = match[2].toLowerCase() as LocalAssetExtension
  let data: Uint8Array | null
  if (UPLOADED_BIO_ASSET_RE.test(name)) {
    data = await bioService.getAsset(name)
  } else {
    const baseDir = path.resolve(process.cwd(), "public/bio-assets")
    const filePath = path.resolve(baseDir, name)
    if (!filePath.startsWith(`${baseDir}${path.sep}`)) return null
    data = await readFile(filePath).catch((error) => {
      if (error.code === "ENOENT") return null
      throw error
    })
  }
  if (!data) return null
  const version = createHash("sha256")
    .update(data)
    .digest("base64url")
    .slice(0, 16)
  return {
    name,
    extension,
    contentType: LOCAL_ASSET_TYPES[extension],
    data,
    version,
  }
}

/**
 * Snap a requested `?s=` / `?size=` pixel count to one of a few discrete sizes
 * so callers get Gravatar-like resizing without unbounded cache variants. Who
 * resizes stops at the size of the file, so the largest ones mean all of it.
 */
export function parseAvatarSize(raw: string | null): AvatarSize | null {
  if (!raw || !/^\d{1,4}$/.test(raw)) return null
  const asked = Number(raw)
  if (asked <= 0) return null
  return AVATAR_SIZES.find((size) => size >= asked) ?? MAX_IMAGE_SIDE
}

function absoluteBlockUrl(
  block: Pick<BioBlock, "url_id" | "short_code" | "direct_url">,
  domain: string
): string | null {
  if (block.url_id != null) {
    const code = block.short_code
    if (!code || !isStoredShortCode(code)) return null
    const { host, path } = splitCode(code)
    return `https://${host ?? domain}/${path}`
  }
  const href = getBioHref(block)
  if (!href) return null
  return href.startsWith("/") ? `https://${domain}${href}` : href
}

export interface BioProfileDocument {
  name: string
  badge?: string
  bio: string
  url: string
  lang: string
  languages?: string[]
  avatar?: string
  avatar_alt?: string
  /** The photo without background, when its address is public. */
  avatar_png?: string
  vcard?: string
  card: string
  job_title?: string
  organization?: string
  socials: {
    title: string
    icon?: string
    url: string
    verified: boolean
  }[]
  links: {
    title: string
    subtitle?: string
    url: string
    featured?: boolean
  }[]
  updated_at: string
}

/** Machine-readable public profile derived from the localized root bio page. */
export function buildBioProfile(
  data: {
    page: BioPage & { other_lang?: string | null }
    blocks: RootBioPage["blocks"]
    cutout_public?: boolean
  },
  domain: string,
  now = new Date()
): BioProfileDocument {
  const { page } = data
  const site = `https://${domain}`
  const visible = selectForVisitor(selectVisibleBlocks(data.blocks, now), {
    via: null,
    lang: page.lang,
  }).sort((a, b) => a.position - b.position)

  const socials: BioProfileDocument["socials"] = []
  const links: BioProfileDocument["links"] = []

  for (const block of visible) {
    if (block.block_type === "social") {
      const url = absoluteBlockUrl(block, domain)
      if (!url) continue
      socials.push({
        title: block.title || block.subtitle || block.icon_key || url,
        ...(block.icon_key && { icon: block.icon_key }),
        url,
        verified: externalProfileUrl(block, domain) !== null,
      })
    } else if (block.block_type === "link") {
      const url = absoluteBlockUrl(block, domain)
      if (!url) continue
      links.push({
        title: block.title || block.subtitle || url,
        ...(block.subtitle && { subtitle: block.subtitle }),
        url,
        ...(block.is_featured && { featured: true }),
      })
    }
  }

  const languages = page.other_lang ? [page.lang, page.other_lang] : undefined

  return {
    name: page.display_name,
    ...(page.badge_text && { badge: page.badge_text }),
    bio: page.bio,
    url: `${site}/`,
    lang: page.lang,
    ...(languages && { languages }),
    ...(page.avatar_url && {
      avatar: `${site}/avatar`,
      ...(page.avatar_alt && { avatar_alt: page.avatar_alt }),
    }),
    ...(data.cutout_public &&
      page.avatar_cutout_url && { avatar_png: `${site}/avatar-png` }),
    ...(page.vcard && { vcard: `${site}/contact.vcf` }),
    card: `${site}/card.svg`,
    ...(page.vcard?.title && { job_title: page.vcard.title }),
    ...(page.vcard?.organization && { organization: page.vcard.organization }),
    socials,
    links,
    updated_at: new Date(page.updated_at).toISOString(),
  }
}

export interface WebFingerDocument {
  subject: string
  aliases?: string[]
  links: { rel: string; type?: string; href: string }[]
}

/**
 * RFC 7033 WebFinger document for the root bio page. Matches the canonical
 * `https://<domain>` URL and `acct:` / `mailto:` for a vCard email hosted on
 * `<domain>`.
 */
export function buildWebFinger(
  resource: string,
  page: Pick<BioPage, "avatar_url" | "vcard">,
  domain: string
): WebFingerDocument | null {
  const host = domain.toLowerCase()
  const site = `https://${domain}/`
  const trimmed = resource.trim()
  const normalized = trimmed.toLowerCase()

  let subject: string | null = null
  if (normalized === `https://${host}` || normalized === `https://${host}/`) {
    subject = site
  } else {
    const email = page.vcard?.email?.trim()
    if (email) {
      const lowerEmail = email.toLowerCase()
      const at = lowerEmail.lastIndexOf("@")
      if (at > 0 && lowerEmail.slice(at + 1) === host) {
        if (normalized === `acct:${lowerEmail}`) subject = `acct:${lowerEmail}`
        else if (normalized === `mailto:${lowerEmail}`)
          subject = `mailto:${lowerEmail}`
      }
    }
  }
  if (!subject) return null

  const links: WebFingerDocument["links"] = [
    {
      rel: "http://webfinger.net/rel/profile-page",
      type: "text/html",
      href: site,
    },
    ...(page.avatar_url
      ? [
          {
            rel: "http://webfinger.net/rel/avatar",
            href: `https://${domain}/avatar`,
          },
        ]
      : []),
    {
      rel: "self",
      type: "application/json",
      href: `https://${domain}/profile.json`,
    },
    ...(page.vcard
      ? [
          {
            rel: "vcard",
            type: "text/vcard",
            href: `https://${domain}/contact.vcf`,
          },
        ]
      : []),
  ]

  return {
    subject,
    ...(subject !== site && { aliases: [site] }),
    links,
  }
}

// biome-ignore lint/suspicious/noControlCharactersInRegex: XML 1.0 forbids these characters even as entities
const XML_INVALID_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g

const escapeXml = (value: string) =>
  value.replace(XML_INVALID_RE, "").replace(
    /[&<>"']/g,
    (char) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[char] ?? char
  )

const truncate = (text: string, max: number) => {
  const chars = [...text]
  return chars.length <= max ? text : `${chars.slice(0, max - 1).join("")}…`
}

/** Word-wrap text into at most `maxLines` lines of roughly `maxChars` chars. */
function wrapLines(text: string, maxChars: number, maxLines: number): string[] {
  const clean = text.replace(/\s+/g, " ").trim()
  if (!clean) return []
  const words = clean.split(" ")
  const lines: string[] = []
  let current = ""

  for (let i = 0; i < words.length; i++) {
    const word = words[i]
    const next = current ? `${current} ${word}` : word
    if ([...next].length <= maxChars) {
      current = next
      continue
    }
    if (lines.length === maxLines - 1) {
      const rest = [current, ...words.slice(i)].filter(Boolean).join(" ")
      lines.push(truncate(rest, maxChars))
      return lines
    }
    if (current) {
      lines.push(current)
      current = [...word].length > maxChars ? truncate(word, maxChars) : word
    } else {
      lines.push(truncate(word, maxChars))
      current = ""
    }
  }
  if (current) lines.push(current)
  return lines.slice(0, maxLines)
}

const CARD_WIDTH = 440
const CARD_HEIGHT = 144
const AVATAR_SIZE = 84
const AVATAR_RADIUS = {
  circle: AVATAR_SIZE / 2,
  squircle: 22,
  square: 8,
} as const

/**
 * Self-contained SVG profile card for READMEs and other sites. Uses plain hex
 * colors (never `color-mix()` or CSS variables) so SVG renderers like GitHub
 * Camo draw it reliably.
 */
export function renderBioCardSvg(
  page: Pick<
    BioPage,
    | "display_name"
    | "badge_text"
    | "bio"
    | "theme_preset"
    | "accent_color"
    | "style"
    | "vcard"
  >,
  domain: string,
  avatarDataUri: string | null,
  side?: "light" | "dark"
): string {
  const look = resolveBioLook(
    {
      ...page,
      style: {
        ...page.style,
        scheme:
          side ?? (page.style.scheme === "auto" ? "theme" : page.style.scheme),
      },
    },
    side
  )
  const colors = look.vars as Record<string, string>
  const bg = colors["--bio-background"]
  const text = colors["--bio-text"]
  const accent = colors["--bio-accent"]
  const mutedIsMix = colors["--bio-muted"]?.startsWith("color-mix(")
  const borderIsMix = colors["--bio-border"]?.startsWith("color-mix(")
  const mutedColor = mutedIsMix ? text : colors["--bio-muted"]
  const mutedOpacity = mutedIsMix ? ' fill-opacity="0.72"' : ""
  const borderColor = borderIsMix ? text : colors["--bio-border"]
  const borderOpacity = borderIsMix ? ' stroke-opacity="0.18"' : ""

  const hasAvatar = Boolean(avatarDataUri)
  const textX = hasAvatar ? 128 : 28
  const maxNameChars = hasAvatar ? 22 : 31
  const maxBioChars = hasAvatar ? 40 : 56

  const name = truncate(page.display_name.trim() || domain, maxNameChars)
  const role =
    page.badge_text?.trim() ||
    [page.vcard?.title?.trim(), page.vcard?.organization?.trim()]
      .filter(Boolean)
      .join(" · ")
  const bioLines = wrapLines(page.bio, maxBioChars, role ? 2 : 3)

  const nameY = role ? 40 : bioLines.length > 0 ? 44 : 66
  const roleY = 58
  const bioStartY = role ? 78 : 68

  const avatarRadius = AVATAR_RADIUS[page.style.avatar_shape]
  const avatarBlock = avatarDataUri
    ? `<clipPath id="av"><rect x="24" y="30" width="${AVATAR_SIZE}" height="${AVATAR_SIZE}" rx="${avatarRadius}"/></clipPath><image href="${avatarDataUri}" x="24" y="30" width="${AVATAR_SIZE}" height="${AVATAR_SIZE}" preserveAspectRatio="xMidYMid slice" clip-path="url(#av)"/><rect x="24" y="30" width="${AVATAR_SIZE}" height="${AVATAR_SIZE}" rx="${avatarRadius}" fill="none" stroke="${borderColor}"${borderOpacity} stroke-width="1"/>`
    : ""

  const roleBlock = role
    ? `<text x="${textX}" y="${roleY}" font-size="12" font-weight="600" fill="${accent}">${escapeXml(truncate(role, maxBioChars))}</text>`
    : ""

  const bioBlock = bioLines
    .map(
      (line, index) =>
        `<text x="${textX}" y="${bioStartY + index * 17}" font-size="13" fill="${mutedColor}"${mutedOpacity}>${escapeXml(line)}</text>`
    )
    .join("")

  const ariaLabel = [page.display_name, role, domain]
    .filter(Boolean)
    .join(" — ")

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${CARD_WIDTH}" height="${CARD_HEIGHT}" viewBox="0 0 ${CARD_WIDTH} ${CARD_HEIGHT}" role="img" aria-label="${escapeXml(ariaLabel)}"><defs><clipPath id="card"><rect width="${CARD_WIDTH}" height="${CARD_HEIGHT}" rx="18"/></clipPath></defs><g clip-path="url(#card)"><rect width="${CARD_WIDTH}" height="${CARD_HEIGHT}" fill="${bg}"/><rect width="5" height="${CARD_HEIGHT}" fill="${accent}"/>${avatarBlock}<g font-family="system-ui,-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif"><text x="${textX}" y="${nameY}" font-size="20" font-weight="700" fill="${text}">${escapeXml(name)}</text>${roleBlock}${bioBlock}<circle cx="${textX + 4}" cy="121" r="3.5" fill="${accent}"/><text x="${textX + 14}" y="125" font-size="12" font-weight="600" fill="${accent}">${escapeXml(domain)}</text></g></g><rect x="0.5" y="0.5" width="${CARD_WIDTH - 1}" height="${CARD_HEIGHT - 1}" rx="17.5" fill="none" stroke="${borderColor}"${borderOpacity} stroke-width="1"/></svg>`
}
