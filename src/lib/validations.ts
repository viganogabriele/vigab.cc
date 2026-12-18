import { z } from "zod"
import { BIO_ICON_KEYS } from "./bio-icon-keys"

export const shortCodeValidator = z
  .string()
  .min(2, "Short code must be at least 2 characters")
  .max(25, "Short code must be at most 25 characters")
  .regex(
    /^[a-zA-Z0-9_-]+$/,
    "Short code can only contain letters, numbers, hyphens and underscores"
  )

/**
 * Codes that collide with static app routes. Static Next routes take
 * precedence over `[shortCode]`, so a link created with one of these codes
 * would never redirect. Matching is exact (routes are case-sensitive).
 */
export const RESERVED_SHORT_CODES: ReadonlySet<string> = new Set([
  "_next",
  "admin",
  "api",
  "auth",
  "opengraph-image",
  "p",
  "privacy",
  "session",
])

/** Validator for codes being newly assigned (create, alias, rename). */
export const newShortCodeValidator = shortCodeValidator.refine(
  (code) => !RESERVED_SHORT_CODES.has(code),
  "This short code is reserved"
)

const LOOKUPABLE_SHORT_CODE_RE = /^[a-zA-Z0-9_-]{1,25}$/

/**
 * Fast syntactic pre-check for redirect lookups: rejects scanner/asset paths
 * (e.g. `wp-login.php`, `robots.txt`, `.env`, oversized strings) before they
 * hit the cache or wake up Postgres. Allows 1-char legacy codes just in case.
 */
export function isLookupableShortCode(code: string): boolean {
  return LOOKUPABLE_SHORT_CODE_RE.test(code)
}

/**
 * Ensure a redirect destination is a syntactically valid `http:` or `https:`
 * URL (blocks `javascript:`, `data:`, `file:`, or malformed rows).
 */
export function isSafeHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw)
    return parsed.protocol === "http:" || parsed.protocol === "https:"
  } catch {
    return false
  }
}

const tagValidator = z.string().min(1).max(50).trim()

export const destinationSchema = z
  .string()
  .url("Invalid URL format")
  .refine(isSafeHttpUrl, "Use an HTTP or HTTPS URL")

export const createUrlSchema = z.object({
  url: destinationSchema,
  shortCode: newShortCodeValidator.optional(),
  aliases: z.array(newShortCodeValidator).optional(),
  tags: z.array(tagValidator).optional(),
})

export type CreateUrlInput = z.infer<typeof createUrlSchema>

export const editUrlSchema = createUrlSchema.extend({
  shortCode: newShortCodeValidator,
})

export const aliasSchema = z.object({
  aliasCode: newShortCodeValidator,
})

export const tagSchema = z.object({
  tagName: tagValidator,
})

/** Only patches is_starred now — tags are managed via dedicated endpoints */
export const patchUrlSchema = z.object({
  is_starred: z.boolean().optional(),
})

export type PatchUrlInput = z.infer<typeof patchUrlSchema>

export const BIO_IMAGE_HOSTS: readonly string[] = []

export function isSafeHref(raw: string) {
  if (/[\s\\]|%0[ad]|%(?![\da-f]{2})/i.test(raw)) return false
  if (/^https?:\/\/[^/]/i.test(raw)) return isSafeHttpUrl(raw)
  return (
    /^mailto:[^@/?#]+@[^@/?#]+(?:\?.*)?$/i.test(raw) ||
    /^tel:\+?\d[\d().-]*$/i.test(raw)
  )
}

export function isAllowedImageUrl(raw: string) {
  if (
    /^\/bio-assets\/(?:[\w-]+\/)*[\w-]+(?:\.[\w-]+)*\.(png|jpe?g|gif|webp|avif|svg)$/i.test(
      raw
    ) &&
    raw.startsWith("/bio-assets/")
  )
    return true
  if (!/^https:\/\//i.test(raw) || /[\s\\%]/.test(raw)) return false
  try {
    const url = new URL(raw)
    return (
      !url.username &&
      !url.password &&
      !url.port &&
      BIO_IMAGE_HOSTS.includes(url.hostname) &&
      !/\.svgz?$/i.test(url.pathname)
    )
  } catch {
    return false
  }
}

const imageUrl = z.string().refine(isAllowedImageUrl, "Invalid bio image URL")
export const bioPageSchema = z
  .object({
    display_name: z.string().min(1).max(100),
    is_published: z.boolean().default(false),
    layout_mode: z.enum(["bento", "list"]).default("bento"),
    theme_preset: z
      .enum(["minimal-dark", "warm-editorial", "clean-light", "frosted-glass"])
      .default("minimal-dark"),
    accent_color: z
      .string()
      .regex(/^#[\da-f]{6}$/i)
      .nullable()
      .default(null),
    lang: z.string().min(1).max(8).default("it"),
    badge_text: z.string().max(80).nullable().default(null),
    bio: z.string().max(500).default(""),
    avatar_url: imageUrl.nullable().default(null),
    avatar_alt: z.string().max(140).default(""),
  })
  .strict()

export const bioIdSchema = z.number().int().positive().max(2147483647)
const timestamp = z.union([z.date(), z.string().datetime({ offset: true })])
const storedBioBlockFields = z
  .object({
    block_type: z.enum(["link", "social", "section", "text", "copy", "image"]),
    bento_size: z.enum(["1x1", "2x1", "2x2"]).default("2x1"),
    is_active: z.boolean().default(true),
    is_featured: z.boolean().default(false),
    starts_at: timestamp.nullable().default(null),
    ends_at: timestamp.nullable().default(null),
    url_id: bioIdSchema.nullable().default(null),
    direct_url: z
      .string()
      .refine(isSafeHref, "Invalid bio destination")
      .nullable()
      .default(null),
    title: z.string().max(80).default(""),
    subtitle: z.string().max(140).nullable().default(null),
    content: z.string().max(1000).nullable().default(null),
    icon_key: z
      .string()
      .max(40)
      .regex(/^[\w-]+$/)
      .nullable()
      .default(null),
    image_url: imageUrl.nullable().default(null),
    image_alt: z.string().max(140).nullable().default(null),
  })
  .strict()
const iconKey = z.enum(BIO_ICON_KEYS).nullable().default(null)
export const bioBlockPatchSchema = storedBioBlockFields
  .extend({ icon_key: iconKey })
  .partial()
export const storedBioBlockPatchSchema = storedBioBlockFields.partial()
const unused = z.null().default(null)
const untargeted = { url_id: unused, direct_url: unused }
const noImage = { image_url: unused, image_alt: unused }
export function makeBioBlockSchema<T extends z.ZodRawShape>(metadata: T) {
  const fields = storedBioBlockFields
  const clickable = fields.extend({ ...metadata, ...noImage, content: unused })
  const prose = fields.extend({ ...metadata, ...untargeted, ...noImage })
  return z
    .discriminatedUnion("block_type", [
      clickable.extend({ block_type: z.literal("link") }),
      clickable.extend({ block_type: z.literal("social") }),
      prose.extend({ block_type: z.literal("section"), content: unused }),
      prose.extend({ block_type: z.literal("text") }),
      prose.extend({ block_type: z.literal("copy") }),
      fields.extend({
        ...metadata,
        block_type: z.literal("image"),
        image_url: imageUrl,
        content: unused,
      }),
    ])
    .refine(
      (b) =>
        !(b.url_id && b.direct_url) &&
        ((b.block_type !== "link" && b.block_type !== "social") ||
          !!(b.url_id || b.direct_url)),
      "Invalid block destination"
    )
    .refine(
      (b) =>
        b.starts_at === null ||
        b.ends_at === null ||
        new Date(b.starts_at) < new Date(b.ends_at),
      "End must follow start"
    )
}
// Stored blocks may still have an icon key from before the registry.
export const storedBioBlockSchema = makeBioBlockSchema({})
export const bioBlockSchema = makeBioBlockSchema({ icon_key: iconKey })
export const bioOrderSchema = z.object({ ids: z.array(bioIdSchema) }).strict()
