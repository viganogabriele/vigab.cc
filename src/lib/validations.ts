import { z } from "zod"
import { parseEmbed } from "./bio-embeds"
import { BIO_ICON_KEYS } from "./bio-icon-keys"
import { isLanguageTag } from "./bio-language"
import { cityCoordinates, validZone } from "./city"
import type { Device } from "./click-dimensions"
import { githubLogin } from "./contributions"
import {
  repositoryName,
  validStats,
  validTech,
  validTerminal,
} from "./widget-data"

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
  "404",
  "admin",
  "api",
  "auth",
  "opengraph-image",
  "p",
  "privacy",
  "links",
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

// Trim first, or a tag of only spaces passes and is saved as "".
const tagValidator = z.string().trim().min(1).max(50)

export const destinationSchema = z
  .string()
  .url("Invalid URL format")
  .refine(isSafeHttpUrl, "Use an HTTP or HTTPS URL")

const timestamp = z.union([z.date(), z.string().datetime({ offset: true })])

/** For new passwords; older, shorter ones keep working. */
export const MIN_PASSWORD_LENGTH = 8

/**
 * When and how a link can be opened. On updates, omitted fields stay as they
 * are and `null` removes the setting.
 */
export const linkAccessSchema = z.object({
  active_from: timestamp.nullable().optional(),
  expires_at: timestamp.nullable().optional(),
  /** Online for N minutes from now. 0 turns the link off immediately. */
  expires_in_minutes: z
    .number()
    .int()
    .min(0)
    .max(5_256_000, "Use at most 10 years")
    .optional(),
  fallback_url: destinationSchema.nullable().optional(),
  /** 1 makes a one-time link. */
  max_clicks: z.number().int().min(1).max(1_000_000_000).nullable().optional(),
  password: z
    .string()
    .min(MIN_PASSWORD_LENGTH, `Use at least ${MIN_PASSWORD_LENGTH} characters`)
    .max(128)
    .nullable()
    .optional(),
})
export type LinkAccessInput = z.infer<typeof linkAccessSchema>

/** Card shown by chats and social networks instead of the destination's. */
export const linkPreviewSchema = z.object({
  og_title: z.string().trim().max(200).nullable().optional(),
  og_description: z.string().trim().max(300).nullable().optional(),
  /** An https address, or the path of an uploaded image. */
  og_image: z
    .string()
    .max(2000)
    .refine(
      (raw) =>
        isAllowedImageUrl(raw) || (isSafeHttpUrl(raw) && /^https:/i.test(raw)),
      "Use an HTTPS image address"
    )
    .nullable()
    .optional(),
})

export const TARGET_DEVICES = [
  "Mobile",
  "Tablet",
  "Desktop",
] as const satisfies readonly Device[]

/** Another destination for some visitors. All given conditions must match. */
export const linkTargetSchema = z
  .object({
    countries: z
      .array(
        z
          .string()
          .trim()
          .toUpperCase()
          .regex(/^[A-Z]{2}$/, "Use two-letter country codes, like IT")
      )
      .max(250)
      .default([]),
    devices: z.array(z.enum(TARGET_DEVICES)).default([]),
    url: destinationSchema,
  })
  .strict()
  .refine(
    ({ countries, devices }) => countries.length > 0 || devices.length > 0,
    "Choose at least one country or device"
  )
export type LinkTarget = z.infer<typeof linkTargetSchema>

export const linkSettingsSchema = linkAccessSchema
  .merge(linkPreviewSchema)
  .extend({
    /** Checked in order; the first match wins, else the normal destination. */
    targets: z.array(linkTargetSchema).max(20).optional(),
  })
export type LinkSettingsInput = z.infer<typeof linkSettingsSchema>

export const API_SCOPES = [
  "urls:read",
  "urls:write",
  "bio:read",
  "bio:write",
] as const
export type ApiScope = (typeof API_SCOPES)[number]

export const createTokenSchema = z
  .object({
    name: z.string().trim().min(1, "Give the token a name").max(80),
    scopes: z
      .array(z.enum(API_SCOPES))
      .min(1, "Choose at least one permission"),
    /** Without it the token works until it is revoked. */
    expires_in_days: z.number().int().min(1).max(3650).optional(),
  })
  .strict()
export type CreateTokenInput = z.infer<typeof createTokenSchema>

/** Per request. The dashboard adds them one at a time, so this is ample. */
export const MAX_LINK_ITEMS = 100
const newAliases = z
  .array(newShortCodeValidator)
  .max(MAX_LINK_ITEMS, `Add at most ${MAX_LINK_ITEMS} aliases at a time`)
const newTags = z
  .array(tagValidator)
  .max(MAX_LINK_ITEMS, `Add at most ${MAX_LINK_ITEMS} tags at a time`)

export const createUrlSchema = linkSettingsSchema.extend({
  url: destinationSchema,
  shortCode: newShortCodeValidator.optional(),
  aliases: newAliases.optional(),
  tags: newTags.optional(),
})

export type CreateUrlInput = z.infer<typeof createUrlSchema>

/**
 * One save of the link editor, as differences from what the user was editing,
 * so concurrent changes made elsewhere are not overwritten.
 */
export const editUrlSchema = z.object({
  url: destinationSchema.optional(),
  is_starred: z.boolean().optional(),
  /** New primary code: a new code, or one of the link's aliases. */
  shortCode: shortCodeValidator.optional(),
  addAliases: newAliases.optional(),
  /** Codes that stop working; may include the primary code being replaced. */
  removeCodes: z.array(z.string()).optional(),
  addTags: newTags.optional(),
  removeTags: z.array(z.string()).optional(),
  settings: linkSettingsSchema.optional(),
})

export type EditUrlInput = z.infer<typeof editUrlSchema>

export const aliasSchema = z.object({
  aliasCode: newShortCodeValidator,
})

export const tagSchema = z.object({
  tagName: tagValidator,
})

/** Tags, aliases and the destination have their own endpoints. */
export const patchUrlSchema = linkSettingsSchema.extend({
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
const hexColor = z
  .string()
  .regex(/^#[\da-f]{6}$/i, "Use a #rrggbb color")
  .nullable()
  .default(null)

export const BIO_THEMES = [
  "minimal-dark",
  "clean-light",
  "warm-editorial",
  "frosted-glass",
  "neo-brutal",
  "terminal",
  "synthwave",
  "forest",
  "ember",
  "liquid",
  "horizon",
  "headline",
  "pearl",
  "ambient",
  "polinetwork",
  "bento",
  "liquid-glass",
  "spatial",
  "ticket",
  "gabriele",
  "prism",
  "vinyl",
  "helix",
  "tide",
  "eclipse",
  "spectrum",
  "hologram",
  "cosmos",
  "orbit",
  "keycap",
] as const
/** Things that show the picture of a card in 3D. */
export const BIO_OBJECTS = [
  "screen",
  "phone",
  "laptop",
  "cube",
  "record",
  "book",
  "coin",
  "stack",
  "document",
  "globe",
] as const
/** Columns by rows; "x0" is a thin strip, half a row. */
export const BIO_BENTO_SIZES = [
  "1x1",
  "2x1",
  "1x2",
  "2x2",
  "4x1",
  "2x0",
  "4x0",
] as const
/** What a card does by itself, to be noticed. */
export const BIO_EFFECTS = ["float", "pulse", "wiggle", "shine"] as const
/** How the cards come in when the page opens. */
export const BIO_ENTRANCES = [
  "rise",
  "zoom",
  "flip",
  "deal",
  "slide",
  "scroll",
  "none",
] as const

const cardStyle = z
  .enum([
    "auto",
    "solid",
    "tile",
    "flat",
    "outline",
    "glass",
    "clear",
    "liquid",
    "slab",
    "ticket",
    "pop",
    "fill",
    "neon",
    "hairline",
    "holo",
    "beam",
    "keycap",
  ])
  .default("auto")
const cardCorners = z
  .enum(["auto", "sharp", "soft", "round", "extra"])
  .default("auto")

const cardObject = z.enum(["auto", ...BIO_OBJECTS]).default("auto")

/** What a card does differently on a phone. "auto" does what it does elsewhere. */
export const bioPhoneLookSchema = z
  .object({
    size: z.enum(["auto", ...BIO_BENTO_SIZES]).default("auto"),
    cards: cardStyle,
    corners: cardCorners,
    /** "none" keeps a card flat on phones that is in 3D elsewhere. */
    object: z.enum(["auto", "none", ...BIO_OBJECTS]).default("auto"),
  })
  .strict()
export type BioPhoneLook = z.infer<typeof bioPhoneLookSchema>

/** What one card does differently. "auto" does what the page does. */
export const bioBlockLookSchema = z
  .object({
    cards: cardStyle,
    corners: cardCorners,
    /** Shows the picture, or the icon, on something in 3D. */
    object: cardObject,
    second: imageUrl.optional(),
    third: imageUrl.optional(),
    phone_image: imageUrl.optional(),
    publish_clicks: z.boolean().optional(),
    effect: z.enum(["auto", ...BIO_EFFECTS]).default("auto"),
    /** The screens that show the card. Phones are narrower than 640px. */
    show: z.enum(["all", "desktop", "phone"]).default("all"),
    phone: bioPhoneLookSchema.nullable().default(null),
  })
  .strict()
export type BioBlockLook = z.infer<typeof bioBlockLookSchema>
/** Like `storedBioPageSchema`: leaves out what a newer release added. */
export const storedBioBlockLookSchema = bioBlockLookSchema
  .extend({ phone: bioPhoneLookSchema.strip().nullable().default(null) })
  .strip()

/** Look options on top of the theme. "auto" keeps the theme's own choice. */
export const bioStyleSchema = z.object({
  base_color: hexColor,
  background: z
    .enum([
      "auto",
      "plain",
      "glow",
      "aurora",
      "mesh",
      "photo",
      "horizon",
      "orbs",
      "spheres",
      "ring",
      "cubes",
      "records",
      "coil",
      "waves",
      "corona",
      "equalizer",
      "blueprint",
      "tunnel",
      "orbit",
      "stars",
      "dots",
      "grid",
    ])
    .default("auto"),
  cards: cardStyle,
  corners: cardCorners,
  font: z
    .enum([
      "auto",
      "system",
      "grotesk",
      "rounded",
      "serif",
      "display",
      "mono",
      "wide",
      "condensed",
      "elegant",
      "network",
      "technical",
    ])
    .default("auto"),
  header: z
    .enum(["auto", "classic", "hero", "poster", "frame"])
    .default("auto"),
  /** "tilt" lets cards lean towards the pointer. */
  depth: z.enum(["auto", "flat", "tilt"]).default("auto"),
  avatar_shape: z.enum(["squircle", "circle", "square"]).default("squircle"),
  socials: z.enum(["labels", "icons"]).default("labels"),
  profile: z.enum(["side", "top"]).default("side"),
  motion: z.boolean().default(true),
  entrance: z.enum(BIO_ENTRANCES).default("rise"),
  /**
   * A page in two languages always follows the device of the visitor; "switch"
   * also shows a button to change it.
   */
  language: z.enum(["switch", "auto"]).default("switch"),
  /**
   * "light" and "dark" keep every theme on that side, "auto" follows the device
   * of the visitor, and "theme" leaves the choice to the theme.
   */
  scheme: z.enum(["theme", "light", "dark", "auto"]).default("theme"),
  /** "compact" tries to fit the page on one screen. */
  spacing: z.enum(["roomy", "compact"]).default("roomy"),
  /** Public "Share" button with a QR code of the page. */
  share: z.boolean().default(false),
})
export type BioStyle = z.infer<typeof bioStyleSchema>

/** Contact card offered at /contact.vcf. Everything in it is public. */
export const bioVcardSchema = z
  .object({
    email: z.string().max(140).default(""),
    phone: z.string().max(40).default(""),
    organization: z.string().max(100).default(""),
    title: z.string().max(100).default(""),
  })
  .strict()
export type BioVcard = z.infer<typeof bioVcardSchema>

const languageTag = z
  .string()
  .min(1)
  .max(8)
  .refine(isLanguageTag, 'Use a language code like "en" or "pt-BR"')

/** The words of the page in its second language. Empty ones fall back. */
export const bioPageTranslationSchema = z
  .object({
    lang: languageTag,
    bio: z.string().max(500).default(""),
    badge_text: z.string().max(80).default(""),
    avatar_alt: z.string().max(140).default(""),
  })
  .strict()
export type BioPageTranslation = z.infer<typeof bioPageTranslationSchema>

export const bioBlockTranslationSchema = z
  .object({
    title: z.string().max(80).default(""),
    subtitle: z.string().max(140).default(""),
    content: z.string().max(1000).default(""),
    image_alt: z.string().max(140).default(""),
    period: z.string().max(60).default(""),
  })
  .strict()
export type BioBlockTranslation = z.infer<typeof bioBlockTranslationSchema>

export const bioPageSchema = z
  .object({
    display_name: z.string().min(1).max(100),
    is_published: z.boolean().default(false),
    layout_mode: z.enum(["bento", "list"]).default("bento"),
    theme_preset: z.enum(BIO_THEMES).default("minimal-dark"),
    accent_color: hexColor,
    lang: languageTag.default("it"),
    badge_text: z.string().max(80).nullable().default(null),
    bio: z.string().max(500).default(""),
    avatar_url: imageUrl.nullable().default(null),
    avatar_alt: z.string().max(140).default(""),
    style: bioStyleSchema.default({}),
    vcard: bioVcardSchema.nullable().default(null),
    translation: bioPageTranslationSchema.nullable().default(null),
  })
  .strict()

/**
 * A page as it is stored. A newer release can already have added fields: they
 * are left out here, while input with unknown fields is refused. Languages from
 * before they were checked are kept, so the page still opens and can be fixed.
 */
export const storedBioPageSchema = bioPageSchema
  .extend({
    lang: z.string().default("it"),
    vcard: bioVcardSchema.strip().nullable().default(null),
    translation: bioPageTranslationSchema
      .extend({ lang: z.string() })
      .strip()
      .nullable()
      .default(null),
  })
  .strip()

/** Only the given fields change; `style` is merged key by key. */
export const bioPagePatchSchema = bioPageSchema
  .partial()
  .extend({ style: bioStyleSchema.partial().optional() })
export type BioPagePatch = z.infer<typeof bioPagePatchSchema>

/** Address of a page other than the main one: /p/<slug>, also at /<slug>. */
export const bioSlugSchema = newShortCodeValidator
export const bioPageQuerySchema = z.object({
  page: z
    .string()
    .min(1)
    .max(25)
    .optional()
    .describe("Slug of the bio page; leave it out for the main one"),
})

export const bioIdSchema = z.number().int().positive().max(2147483647)
const storedBioBlockFields = z
  .object({
    block_type: z.enum([
      "link",
      "social",
      "section",
      "text",
      "copy",
      "image",
      "embed",
      "countdown",
      "feed",
      "contributions",
      "location",
      "stats",
      "now",
      "tech",
      "activity",
      "terminal",
      "experience",
    ]),
    bento_size: z.enum(BIO_BENTO_SIZES).default("2x1"),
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
    color: hexColor,
    look: bioBlockLookSchema.nullable().default(null),
    /** The moment a countdown runs to. */
    event_at: timestamp.nullable().default(null),
    /** When an experience took place, in free words: "2024 – now". */
    period: z.string().max(60).nullable().default(null),
    translation: bioBlockTranslationSchema.nullable().default(null),
  })
  .strict()
const iconKey = z.enum(BIO_ICON_KEYS).nullable().default(null)
export const bioBlockPatchSchema = storedBioBlockFields
  .extend({ icon_key: iconKey })
  .partial()
/** Like `storedBioPageSchema`: leaves out what a newer release added. */
export const bioBlockRecordFields = storedBioBlockFields
  .extend({
    look: storedBioBlockLookSchema.nullable().default(null),
    translation: bioBlockTranslationSchema.strip().nullable().default(null),
  })
  // The type of a strict object, so both can build the union below.
  .strip() as unknown as typeof storedBioBlockFields
export const storedBioBlockPatchSchema = bioBlockRecordFields.partial()
const unused = z.null().default(null)
const untargeted = { url_id: unused, direct_url: unused }
const noImage = { image_url: unused, image_alt: unused }
export const bioFeedUrlSchema = z
  .string()
  .refine(
    (url) => isSafeHref(url) && isSafeHttpUrl(url),
    "Use the web address of a feed"
  )
export function makeBioBlockSchema<T extends z.ZodRawShape>(
  metadata: T,
  base = storedBioBlockFields
) {
  const all = base.extend({ ...metadata, ...noImage })
  const fields = base.extend({
    event_at: unused,
    period: unused,
  })
  const pictured = fields.extend({ ...metadata, content: unused })
  const clickable = pictured.extend(noImage)
  const prose = fields.extend({ ...metadata, ...untargeted, ...noImage })
  return z
    .discriminatedUnion("block_type", [
      pictured.extend({ block_type: z.literal("link") }),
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
      all.extend({
        block_type: z.literal("countdown"),
        event_at: timestamp,
        period: unused,
      }),
      prose.extend({
        block_type: z.literal("contributions"),
        title: z.string().regex(githubLogin),
        subtitle: z.enum(["flat", "skyline"]).nullable().default(null),
      }),
      prose.extend({
        block_type: z.literal("location"),
        title: z.string().trim().min(1).max(80),
        subtitle: z
          .string()
          .refine(cityCoordinates)
          .transform((v) => cityCoordinates(v)?.join(",") ?? v),
        content: z.string().max(80).refine(validZone),
      }),
      prose.extend({
        block_type: z.literal("stats"),
        content: z.string().max(1000).refine(validStats),
      }),
      prose.extend({
        block_type: z.literal("now"),
        content: z.string().trim().min(1).max(1000),
      }),
      prose.extend({
        block_type: z.literal("tech"),
        content: z.string().max(300).refine(validTech),
      }),
      prose.extend({
        block_type: z.literal("activity"),
        content: z.string().regex(repositoryName),
      }),
      prose.extend({
        block_type: z.literal("terminal"),
        content: z.string().max(1000).refine(validTerminal),
        translation: base.shape.translation.refine(
          (words) => !words?.content || validTerminal(words.content),
          "Translate only the answers of a terminal, not its commands"
        ),
      }),
      all.extend({ block_type: z.literal("experience"), event_at: unused }),
      pictured.extend({
        block_type: z.literal("embed"),
        url_id: unused,
        direct_url: z
          .string()
          .refine(parseEmbed, "Use a YouTube, Spotify or Cal.com link"),
      }),
      clickable.extend({
        block_type: z.literal("feed"),
        url_id: unused,
        direct_url: bioFeedUrlSchema,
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
        !b.starts_at ||
        !b.ends_at ||
        new Date(b.starts_at) < new Date(b.ends_at),
      "End must follow start"
    )
}
// Stored blocks may still have an icon key from before the registry.
export const storedBioBlockSchema = makeBioBlockSchema({})
export const bioBlockSchema = makeBioBlockSchema({ icon_key: iconKey })
/** Blocks on one page. The editor saves them all at once. */
export const BIO_MAX_BLOCKS = 200
export const BIO_TOO_MANY_BLOCKS = `A bio page can have at most ${BIO_MAX_BLOCKS} blocks`
/**
 * Full block list of a page, in display order. Entries with an id patch that
 * block, entries without one are created, and blocks left out are deleted.
 */
export const bioDocumentBlocksSchema = z
  .array(
    z
      .object({ id: bioIdSchema.nullable(), fields: bioBlockPatchSchema })
      .strict()
  )
  .max(BIO_MAX_BLOCKS, BIO_TOO_MANY_BLOCKS)
export const bioOrderSchema = z.object({ ids: z.array(bioIdSchema) }).strict()
