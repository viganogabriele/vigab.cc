import { z } from "zod"
import { parseEmbed } from "./bio-embeds"
import { BIO_ICON_KEYS } from "./bio-icon-keys"
import { isLanguageTag } from "./bio-language"
import { cityCoordinates, validZone } from "./city"
import { type Device, SYSTEMS } from "./click-dimensions"
import { splitCode } from "./codes"
import { githubLogin } from "./contributions"
import { isScannable, QR_DOTS, QR_LOOK_NAMES, qrStyleSchema } from "./qr-config"
import {
  repositoryName,
  terminalCommands,
  toolsList,
  validMarquee,
  validStats,
  validTech,
  validTerminal,
} from "./widget-data"

/** Longest code that fits the database, with its domain and its path. */
export const MAX_CODE_LENGTH = 160
const SEGMENT = "[a-zA-Z0-9_-]{1,25}"
const CODE_RE = new RegExp(`^${SEGMENT}(?:/${SEGMENT}){0,3}$`)
const HOST_RE =
  /^(?=.{4,60}$)(?:[a-z\d](?:[a-z\d-]*[a-z\d])?\.)+[a-z][a-z\d-]*[a-z\d]$/

export const shortCodeValidator = z
  .string()
  .min(2, "Short code must be at least 2 characters")
  .max(MAX_CODE_LENGTH, "This short code is too long")
  .refine((code) => {
    const { host } = splitCode(code)
    return host === null || HOST_RE.test(host)
  }, "This is not a domain name")
  .superRefine((code, ctx) => {
    const { path } = splitCode(code)
    if (CODE_RE.test(path)) return
    ctx.addIssue({
      code: "custom",
      message: path.split("/").some((part) => part.length > 25)
        ? "Short code must be at most 25 characters"
        : path.includes("/")
          ? "Use up to 4 parts of letters, numbers, hyphens and underscores, like events/2027"
          : "Short code can only contain letters, numbers, hyphens and underscores",
    })
  })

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
  "avatar",
  "avatar-png",
  "opengraph-image",
  "p",
  "privacy",
  "links",
  "session",
])

/** Folders of the app: a code can have these names, but not live inside them. */
const RESERVED_FOLDERS: ReadonlySet<string> = new Set([
  "badge",
  "bio-assets",
  "bio-clicks",
  "bio-events",
  "bio-views",
  "files",
  "report",
])

/** Validator for codes being newly assigned (create, alias, rename). */
export const newShortCodeValidator = shortCodeValidator.refine((code) => {
  const { path } = splitCode(code)
  const [first] = path.split("/")
  return (
    !RESERVED_SHORT_CODES.has(first) &&
    (first === path || !RESERVED_FOLDERS.has(first))
  )
}, "This short code is reserved")

/**
 * Fast syntactic pre-check for redirect lookups: rejects scanner/asset paths
 * (e.g. `wp-login.php`, `robots.txt`, `.env`, oversized strings) before they
 * hit the cache or wake up Postgres. Allows 1-char legacy codes just in case.
 */
export function isLookupableShortCode(code: string): boolean {
  return CODE_RE.test(code)
}

/**
 * Check a stored `urls.short_code` (which may carry an `EXTRA_DOMAINS` host
 * prefix such as `go.example.com:promo` as well as path segments).
 */
export function isStoredShortCode(code: string): boolean {
  const { host, path } = splitCode(code)
  return (host === null || HOST_RE.test(host)) && CODE_RE.test(path)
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

const clock = z
  .string()
  .regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/, "Use hours like 09:30")
export function isTimeZone(name: string) {
  try {
    new Intl.DateTimeFormat("en", { timeZone: name })
    return true
  } catch {
    return false
  }
}

const linkTargetFields = z.object({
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
  systems: z.array(z.enum(SYSTEMS)).optional(),
  /** Languages of the browser, without the region. */
  languages: z
    .array(
      z
        .string()
        .trim()
        .toLowerCase()
        .regex(/^[a-z]{2,3}$/, "Use language codes, like en")
    )
    .max(50)
    .optional(),
  /** `?src=`, `utm_source`, the key of a QR code, or the referring host. */
  sources: z
    .array(
      z
        .string()
        .trim()
        .toLowerCase()
        .regex(
          /^[a-z\d][\w.-]{0,79}$/,
          "Use a source like newsletter, or a host like instagram.com"
        )
    )
    .max(50)
    .optional(),
  /** Days of the week, 0 is Sunday. */
  days: z.array(z.number().int().min(0).max(6)).max(7).optional(),
  /** `to` is not included; hours that end before they start pass midnight. */
  hours: z.object({ from: clock, to: clock }).optional(),
  /** Of `days` and `hours`; UTC without it. */
  time_zone: z
    .string()
    .max(60)
    .refine(isTimeZone, "This is not a time zone")
    .optional(),
  from: z.string().datetime({ offset: true }).optional(),
  until: z.string().datetime({ offset: true }).optional(),
  url: destinationSchema,
})

/** Another destination for some visitors. All given conditions must match. */
export const linkTargetSchema = linkTargetFields
  .strict()
  .refine(
    (target) =>
      Boolean(
        target.countries.length ||
          target.devices.length ||
          target.systems?.length ||
          target.languages?.length ||
          target.sources?.length ||
          target.days?.length ||
          target.hours ||
          target.from ||
          target.until
      ),
    "Choose at least one condition, such as a country or a device"
  )
  .refine(
    ({ hours }) => !hours || hours.from !== hours.to,
    "The hours of a rule must start and end at different times"
  )
  .refine(
    ({ from, until }) => !from || !until || new Date(from) < new Date(until),
    "A rule must end after it starts"
  )
export type LinkTarget = z.infer<typeof linkTargetSchema>
/** Records leave out the conditions of a newer release instead of failing. */
export const storedLinkTargetSchema = linkTargetFields.strip()

/** One of the destinations that share the clicks of a link. */
export const linkVariantSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Give every variant a name")
    .max(40)
    .regex(
      /^[\p{L}\p{N}][\p{L}\p{N} _-]*$/u,
      "Names of variants can only have letters, numbers and spaces"
    ),
  url: destinationSchema,
  weight: z.number().int().min(1).max(100),
})
export type LinkVariant = z.infer<typeof linkVariantSchema>

/** The page shown before the redirect. Its look also dresses the password page. */
export const linkNoticeSchema = z.object({
  title: z.string().trim().max(80).default(""),
  text: z.string().trim().max(600).default(""),
  /** Words of the button; "Continue" without them. */
  button: z.string().trim().max(30).default(""),
  color: z
    .string()
    .regex(/^#[\da-f]{6}$/i, "Use a #rrggbb color")
    .nullable()
    .default(null),
  image: z
    .string()
    .refine(isAllowedImageUrl, "Upload the picture first")
    .nullable()
    .default(null),
  /** False only gives the password page this look, without another step. */
  confirm: z.boolean().default(true),
})
export type LinkNotice = z.infer<typeof linkNoticeSchema>

export const projectName = z.string().trim().min(1).max(50)

export const linkSettingsSchema = linkAccessSchema
  .merge(linkPreviewSchema)
  .extend({
    /** Checked in order; the first match wins, else the normal destination. */
    targets: z.array(linkTargetSchema).max(20).optional(),
    /** Share the clicks that no rule takes. The normal destination is unused. */
    variants: z
      .array(linkVariantSchema)
      .max(10)
      .refine((all) => all.length !== 1, "Add at least two variants")
      .refine(
        (all) =>
          new Set(all.map((v) => v.name.toLowerCase())).size === all.length,
        "Every variant needs its own name"
      )
      .optional(),
    notice: linkNoticeSchema.nullable().optional(),
    /** Opened while the daily check finds the destination broken. */
    backup_url: destinationSchema.nullable().optional(),
    /** Groups the links, and bio pages, of a campaign, client or event. */
    project: projectName.nullable().optional(),
    /** Only people who manage links read them. */
    notes: z.string().trim().max(2000).nullable().optional(),
    /** Archived links keep working, but the list leaves them out. */
    archived: z.boolean().optional(),
    /** Adds `?vgb=` to the destination, to report conversions back. */
    track_conversions: z.boolean().optional(),
  })
export type LinkSettingsInput = z.infer<typeof linkSettingsSchema>

export const API_SCOPES = [
  "urls:read",
  "urls:write",
  "bio:read",
  "bio:write",
  "conversions:write",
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

/** One change to many links at once, chosen by their primary codes. */
export const bulkEditSchema = z
  .object({
    codes: z.array(shortCodeValidator).min(1).max(500),
    addTags: newTags.optional(),
    removeTags: z.array(z.string()).max(MAX_LINK_ITEMS).optional(),
    project: projectName.nullable().optional(),
    archived: z.boolean().optional(),
    /** Changes a piece of every address, such as the domain of a moved site. */
    replace: z
      .object({
        from: z.string().trim().min(4, "Write a longer piece").max(2000),
        to: z.string().trim().max(2000),
      })
      .strict()
      .optional(),
    /** Deletes the links; the history can bring them back. */
    remove: z.boolean().optional(),
  })
  .strict()
export type BulkEditInput = z.infer<typeof bulkEditSchema>

export const WEBHOOK_EVENTS = [
  "link.created",
  "link.updated",
  "link.deleted",
  "link.broken",
  "link.recovered",
  "link.expiring",
  "link.milestone",
  "bio.published",
  "report.weekly",
] as const
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number]

export const createWebhookSchema = z
  .object({
    url: destinationSchema.refine(
      (url) => /^https:/i.test(url),
      "Use an HTTPS address"
    ),
    events: z.array(z.enum(WEBHOOK_EVENTS)).min(1, "Choose at least one event"),
  })
  .strict()
export type CreateWebhookInput = z.infer<typeof createWebhookSchema>

export const qrCodeSchema = z
  .object({
    label: z.string().trim().min(1, "Say where this code goes").max(80),
    /** Look of the code, see `QrStyle`. */
    style: qrStyleSchema.nullable().optional(),
  })
  .strict()

export const createReportSchema = z
  .object({
    name: z.string().trim().min(1, "Give the report a name").max(80),
    /** Only the links of this project; without it, all of them. */
    project: projectName.nullable().default(null),
    expires_in_days: z.number().int().min(1).max(3650).optional(),
  })
  .strict()
export type CreateReportInput = z.input<typeof createReportSchema>

/** Campaign fields saved with a name. */
export const utmPresetSchema = z
  .object({
    source: z.string().trim().max(100).default(""),
    medium: z.string().trim().max(100).default(""),
    campaign: z.string().trim().max(100).default(""),
    term: z.string().trim().max(100).default(""),
    content: z.string().trim().max(100).default(""),
  })
  .strict()
export type UtmPreset = z.infer<typeof utmPresetSchema>

export const PRESET_KINDS = ["utm", "qr", "look"] as const
export type PresetKind = (typeof PRESET_KINDS)[number]
export const presetName = z.string().trim().min(1, "Give it a name").max(60)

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
    /^(?:tel|sms):\+?\d[\d().-]*(?:\?body=[^&#]*)?$/i.test(raw)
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
  "chrome",
  "arcade",
  "lava",
  "desktop",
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
  "monitor",
  "tv",
  "pass",
  "card",
  "gem",
  "cassette",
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
export const BIO_EFFECTS = [
  "float",
  "pulse",
  "wiggle",
  "shine",
  "swing",
  "jelly",
  "turn",
] as const
/** How the cards come in when the page opens. */
export const BIO_ENTRANCES = [
  "rise",
  "zoom",
  "flip",
  "deal",
  "slide",
  "unfold",
  "drop",
  "door",
  "scroll",
  "none",
] as const
/** How the page follows another one of this site. "auto" chooses by itself. */
export const BIO_TRANSITIONS = [
  "auto",
  "slide",
  "sheet",
  "cube",
  "flip",
  "iris",
  "dive",
  "fade",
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
    "aurora",
    "metal",
    "window",
    "pixel",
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

/** The same for tablets, which can also show or leave out a card by themselves. */
export const bioTabletLookSchema = bioPhoneLookSchema.extend({
  /** "auto" follows large screens. */
  show: z.enum(["auto", "on", "off"]).default("auto"),
})
export type BioTabletLook = z.infer<typeof bioTabletLookSchema>

/** What one card does differently. "auto" does what the page does. */
export const bioBlockLookSchema = z
  .object({
    cards: cardStyle,
    corners: cardCorners,
    /** Shows the picture, or the icon, on something in 3D. */
    object: cardObject,
    /** On a wide card it stands in the middle and larger, not at the end. */
    centered: z.boolean().optional(),
    second: imageUrl.optional(),
    third: imageUrl.optional(),
    phone_image: imageUrl.optional(),
    publish_clicks: z.boolean().optional(),
    effect: z.enum(["auto", ...BIO_EFFECTS]).default("auto"),
    /** The screens that show the card. Phones are narrower than 640px. */
    show: z.enum(["all", "desktop", "phone"]).default("all"),
    phone: bioPhoneLookSchema.nullable().default(null),
    /** From 640px to 1023px. Until then those screens were "desktop". */
    tablet: bioTabletLookSchema.nullable().default(null),
  })
  .strict()
export type BioBlockLook = z.infer<typeof bioBlockLookSchema>
/** Like `storedBioPageSchema`: leaves out what a newer release added. */
export const storedBioBlockLookSchema = bioBlockLookSchema
  .extend({
    phone: bioPhoneLookSchema.strip().nullable().default(null),
    tablet: bioTabletLookSchema.strip().nullable().default(null),
  })
  .strip()

/** Ways to send a page that its QR code sheet can offer. */
export const BIO_SHARE_APPS = [
  "telegram",
  "linkedin",
  "mail",
  "whatsapp",
  "x",
  "bluesky",
  "threads",
] as const
export type BioShareApp = (typeof BIO_SHARE_APPS)[number]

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
      "meteors",
      "lava",
      "crystals",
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
    .enum(["auto", "classic", "hero", "portrait", "poster", "frame"])
    .default("auto"),
  /** "tilt" lets cards lean towards the pointer. */
  depth: z.enum(["auto", "flat", "tilt"]).default("auto"),
  avatar_shape: z.enum(["squircle", "circle", "square"]).default("squircle"),
  /** "cutout" shows the photo without background, if the page has one. */
  photo: z.enum(["full", "cutout"]).default("full"),
  /** The "portrait" header: how much of the page the photo takes. */
  portrait_size: z.enum(["large", "medium", "small"]).default("large"),
  /** What stands behind a portrait without background. */
  portrait_back: z
    .enum(["disc", "ring", "arch", "glow", "none"])
    .default("disc"),
  /** Its color; null is the accent. */
  portrait_color: hexColor,
  socials: z.enum(["labels", "icons"]).default("labels"),
  profile: z.enum(["side", "top"]).default("side"),
  motion: z.boolean().default(true),
  entrance: z.enum(BIO_ENTRANCES).default("rise"),
  /** How this page takes the place of another one; Back plays it in reverse. */
  transition: z.enum(BIO_TRANSITIONS).default("auto"),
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
  /** "icon" makes it a QR code icon, in the row of the social icons. */
  share_button: z.enum(["label", "icon"]).default("label"),
  /** Pressing the photo opens the same QR code. */
  share_photo: z.boolean().default(true),
  /** Apps under that QR code, in this order. Empty shows none. */
  share_apps: z
    .array(z.enum(BIO_SHARE_APPS))
    .max(BIO_SHARE_APPS.length)
    .refine((apps) => new Set(apps).size === apps.length, "Repeated app")
    .default(["telegram", "linkedin", "mail"]),
  /** Shape of the dots of that QR code; "auto" follows the corners. */
  qr: z.enum(["auto", ...QR_DOTS]).default("auto"),
  /** Search field above the cards. */
  search: z.boolean().default(false),
  /** Name of the page in the menu that joins the pages; empty is not in it. */
  menu: z.string().max(24).default(""),
  /** "icon" puts Save contact in the row of the social icons. */
  contact_button: z.enum(["label", "icon"]).default("label"),
  /** Link to the main bio page (`/`) next to Save contact (non-main pages only). */
  home_link: z.boolean().default(false),
})
export type BioStyle = z.infer<typeof bioStyleSchema>

/** A look saved with a name, to use on other pages. */
export const bioLookSchema = z
  .object({
    theme_preset: z.enum(BIO_THEMES),
    accent_color: hexColor,
    layout_mode: z.enum(["bento", "list"]),
    style: bioStyleSchema,
  })
  .strict()
export type BioSavedLook = z.infer<typeof bioLookSchema>

/** Contact card offered at /contact.vcf. Everything in it is public. */
export const bioVcardSchema = z
  .object({
    email: z.string().max(140).default(""),
    phone: z.string().max(40).default(""),
    organization: z.string().max(100).default(""),
    title: z.string().max(100).default(""),
    linkedin: z.string().max(200).default(""),
    github: z.string().max(200).default(""),
    note: z.string().max(300).default(""),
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
    // Optional, so a save from an editor without it keeps the stored one.
    avatar_cutout_url: imageUrl.nullable().optional(),
    // Optional for the same reason.
    main_photo: z
      .boolean()
      .optional()
      .describe(
        "not for the main page: show the photo of the main page, with its version without background and its description, and follow its changes. The avatar_* fields of this page are kept but not shown meanwhile"
      ),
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
export const bioSlugSchema = z
  .string()
  .min(2, "Short code must be at least 2 characters")
  .max(25, "Short code must be at most 25 characters")
  .regex(
    /^[a-zA-Z0-9_-]+$/,
    "Short code can only contain letters, numbers, hyphens and underscores"
  )
  .refine(
    (code) => !RESERVED_SHORT_CODES.has(code),
    "This short code is reserved"
  )
export const bioPageQuerySchema = z.object({
  page: z
    .string()
    .min(1)
    .max(25)
    .optional()
    .describe("Slug of the bio page; leave it out for the main one"),
})

export const bioIdSchema = z.number().int().positive().max(2147483647)

export const BIO_MAX_ITEMS = 40
/** A question, a picture or a row: what fills a block made of many things. */
const bioItemSchema = z
  .object({
    title: z.string().max(140).default(""),
    text: z.string().max(1000).default(""),
    /** The short word at the end of a row, such as a price. */
    detail: z.string().max(40).default(""),
    image_url: imageUrl.nullable().default(null),
    url: z
      .string()
      .refine(isSafeHref, "Invalid bio destination")
      .nullable()
      .default(null),
  })
  .strict()
export type BioItem = z.infer<typeof bioItemSchema>

/** Name of a version of the page: `?via=cv` shows what is made for "cv". */
export const bioContextSchema = z
  .string()
  .regex(/^[a-z\d][\w-]{0,29}$/, "Use small letters, digits and dashes")

/** Sizes with room for a code that a phone can read. */
export const BIO_QR_SIZES = ["1x1", "2x1", "2x2"] as const
/** Longer addresses give squares too small for a card. */
export const BIO_QR_MAX_BYTES = 300
export const fitsBioQr = (address: string) =>
  new TextEncoder().encode(address).length <= BIO_QR_MAX_BYTES

/**
 * Look of the code of a `qr` block: "page" follows the page, the others are the
 * ones of QR studio, by name or whole. It is always drawn on white.
 */
const bioQrStyleSchema = z.union([
  z
    .string()
    .refine(
      (name) => name === "page" || QR_LOOK_NAMES.includes(name),
      `Use one of these looks: page, ${QR_LOOK_NAMES.join(", ")}`
    ),
  qrStyleSchema.refine(
    (style) => isScannable({ ...style, background: "#ffffff" }),
    "These colors are too light to be scanned on white"
  ),
])

const bioExtraFields = z.object({
  /** Seen only when the address asks for one of these. */
  contexts: z.array(bioContextSchema).max(10).optional(),
  /** Seen only in this language of the page. */
  lang: languageTag.optional(),
  /** Words that find the card in the search of the page. */
  keywords: z.string().max(200).optional(),
  /** Another size, place or presence on narrow screens. */
  phone_order: z.enum(["first", "last"]).optional(),
  /** Headings: the cards below stay closed until they are asked for. */
  collapse: z.boolean().optional(),
  /** Links: a button that stays at the bottom of the screen. */
  sticky: z.boolean().optional(),
  /** Feeds: how many entries. */
  count: z.number().int().min(1).max(6).optional(),
  /** Events. */
  ends_at: timestamp.nullable().optional(),
  location: z.string().max(140).optional(),
  /** Where the hours of the event are read, such as "Europe/Rome". */
  time_zone: z
    .string()
    .max(60)
    .refine(isTimeZone, "Unknown time zone")
    .optional(),
  /** Questions, pictures or rows. */
  items: z.array(bioItemSchema).max(BIO_MAX_ITEMS).optional(),
  /** QR codes. */
  qr_style: bioQrStyleSchema.optional(),
  /** QR codes: the photo of the page in the middle. */
  qr_photo: z.boolean().optional(),
})
/** What only some blocks have, or few of them use. */
export const bioBlockExtraSchema = bioExtraFields.strict()
export type BioBlockExtra = z.infer<typeof bioBlockExtraSchema>
const storedExtra = bioExtraFields
  .extend({
    items: z.array(bioItemSchema.strip()).optional(),
    lang: z.string().optional(),
    // A look that this release does not know becomes the one of the page.
    qr_style: bioQrStyleSchema.optional().catch(undefined),
  })
  .strip()
  .nullable()
  .default(null)

/** Blocks made of `extra.items`. */
export const BIO_ITEM_BLOCKS = [
  "faq",
  "gallery",
  "list",
  "carousel",
  "compare",
] as const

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
      "event",
      "qr",
      "scratch",
      "marquee",
      ...BIO_ITEM_BLOCKS,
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
      .regex(/^[\w-]+$/, "Invalid icon key")
      .nullable()
      .default(null),
    image_url: imageUrl.nullable().default(null),
    image_alt: z.string().max(140).nullable().default(null),
    color: hexColor,
    look: bioBlockLookSchema.nullable().default(null),
    /** The moment a countdown runs to, or an event starts. */
    event_at: timestamp.nullable().default(null),
    /** When an experience took place, in free words: "2024 – now". */
    period: z.string().max(60).nullable().default(null),
    translation: bioBlockTranslationSchema.nullable().default(null),
    extra: bioBlockExtraSchema.nullable().default(null),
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
    extra: storedExtra,
  })
  // The type of a strict object, so both can build the union below.
  .strip() as unknown as typeof storedBioBlockFields
export const storedBioBlockPatchSchema = bioBlockRecordFields.partial()
const unused = z
  .null({ invalid_type_error: "Not allowed for this block type" })
  .default(null)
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
      all.extend({
        block_type: z.literal("event"),
        event_at: timestamp,
        period: unused,
      }),
      prose.extend({
        block_type: z.literal("contributions"),
        title: z.string().regex(githubLogin, "Use a valid GitHub username"),
        subtitle: z.enum(["flat", "skyline"]).nullable().default(null),
      }),
      prose.extend({
        block_type: z.literal("location"),
        title: z.string().trim().min(1, "Add a city").max(80),
        subtitle: z
          .string()
          .refine(cityCoordinates, "Use latitude and longitude, like 45.5, 9.2")
          .transform((v) => cityCoordinates(v)?.join(",") ?? v),
        content: z
          .string()
          .max(80)
          .refine(validZone, "Use an IANA time zone, like Europe/Rome"),
      }),
      prose.extend({
        block_type: z.literal("stats"),
        content: z
          .string()
          .max(1000)
          .refine(
            validStats,
            "Use 2 to 4 lines like Label=42, Label=stars:owner/repo, Label=repos:login or Label=clicks"
          ),
      }),
      prose.extend({
        block_type: z.literal("now"),
        content: z.string().trim().min(1, "Add what you are up to").max(1000),
      }),
      prose.extend({
        block_type: z.literal("tech"),
        content: z
          .string()
          .max(300)
          .refine(
            validTech,
            `Use comma-separated technologies from: ${toolsList.join(", ")}`
          ),
      }),
      prose.extend({
        block_type: z.literal("activity"),
        content: z
          .string()
          .regex(repositoryName, "Use a repository like owner/repository"),
      }),
      prose.extend({
        block_type: z.literal("terminal"),
        content: z
          .string()
          .max(1000)
          .refine(
            validTerminal,
            `Use 1 to 4 lines of command=answer with commands from: ${terminalCommands.join(", ")}`
          ),
        translation: base.shape.translation.refine(
          (words) => !words?.content || validTerminal(words.content),
          `Translate only the answers of a terminal; allowed commands are ${terminalCommands.join(", ")}`
        ),
      }),
      all.extend({ block_type: z.literal("experience"), event_at: unused }),
      clickable.extend({
        block_type: z.literal("qr"),
        bento_size: z.enum(BIO_QR_SIZES).default("2x1"),
        look: base.shape.look.refine(
          (look) =>
            [look?.phone, look?.tablet].every(
              (part) => !part || ["auto", ...BIO_QR_SIZES].includes(part.size)
            ),
          `A QR code can be ${BIO_QR_SIZES.join(", ")}, also on phones and tablets`
        ),
        direct_url: base.shape.direct_url.refine(
          (url) => !url || fitsBioQr(url),
          "This address is too long for a QR code. Use a short link."
        ),
      }),
      prose.extend({ block_type: z.literal("faq") }),
      prose.extend({ block_type: z.literal("gallery") }),
      prose.extend({ block_type: z.literal("list") }),
      prose.extend({ block_type: z.literal("carousel") }),
      prose.extend({ block_type: z.literal("compare") }),
      prose.extend({
        block_type: z.literal("scratch"),
        content: z
          .string()
          .trim()
          .min(1, "Add what is under the foil")
          .max(1000),
      }),
      prose.extend({
        block_type: z.literal("marquee"),
        content: z
          .string()
          .max(1000)
          .refine(validMarquee, "Use 1 to 20 non-empty lines"),
        subtitle: z.enum(["left", "right"]).nullable().default(null),
      }),
      pictured.extend({
        block_type: z.literal("embed"),
        url_id: unused,
        direct_url: z
          .string()
          .refine(parseEmbed, "Use a link that can open inside the page"),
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
/** Who can open a page and when; the page itself is in the document. */
export const bioSettingsPatchSchema = z
  .object({
    visibility: z
      .enum(["public", "unlisted"])
      .describe("unlisted pages open, but search engines do not list them"),
    /** Null removes it. */
    password: z.string().min(MIN_PASSWORD_LENGTH).max(128).nullable(),
    /** Where the page leads instead, until a date or until it is removed. */
    takeover: z
      .object({
        url: z
          .string()
          .max(2048)
          .refine(isSafeHttpUrl, "Use the web address of the launch"),
        until: timestamp.nullable().default(null),
      })
      .strict()
      .nullable(),
    project: projectName.nullable(),
    cutout_public: z
      .boolean()
      .describe(
        "main page only: whether anyone can get its photo without background at /avatar-png"
      ),
  })
  .partial()
  .strict()
/** What changes for many pages; the main page has its own settings. */
export const bioMoveFields = z
  .object({
    slugs: z.array(z.string().min(1).max(25)).min(1).max(500),
    /** Null takes them out of their project. */
    project: projectName
      .nullable()
      .optional()
      .describe("null takes them out of theirs; without it they stay there"),
    main_photo: z
      .boolean()
      .optional()
      .describe(
        "true shows the photo of the main page on all of them, false gives each one its own back"
      ),
    before: z
      .string()
      .max(25)
      .nullable()
      .optional()
      .describe(
        "Slug of the page of that project to put them before, in the order given; null puts them last. Both need a project that is already there. Without it they are sorted by address"
      ),
  })
  .strict()
export const bioMoveSchema = bioMoveFields
  .refine(
    ({ project, main_photo }) =>
      project !== undefined || main_photo !== undefined,
    "Nothing to change"
  )
  .refine(
    ({ project, before }) => before === undefined || project !== undefined,
    "A place needs its project"
  )
export type BioPagesPatch = z.infer<typeof bioMoveSchema>
export const bioFolderSchema = z
  .object({
    name: projectName,
    slugs: z
      .array(z.string().min(1).max(25))
      .max(500)
      .optional()
      .describe("Pages to put in it, in this order"),
  })
  .strict()
export const bioFolderMoveSchema = z
  .object({
    name: projectName,
    before: projectName
      .nullable()
      .describe("Folder to put it before; null puts it last"),
  })
  .strict()
export const bioFolderNameSchema = z.object({ name: projectName }).strict()
/** What removing a folder answers, and what puts it back. */
export const removedFolderSchema = z
  .object({
    name: projectName,
    before: projectName.nullable(),
    pages: z.array(bioIdSchema),
  })
  .strict()
export type RemovedFolder = z.infer<typeof removedFolderSchema>
export const bioFoldersSchema = z
  .object({
    names: z
      .array(projectName)
      .max(500)
      .refine((names) => new Set(names).size === names.length, {
        message: "Two folders have the same name",
      }),
  })
  .strict()
export type BioSettingsPatch = z.infer<typeof bioSettingsPatchSchema>
export const bioOrderSchema = z.object({ ids: z.array(bioIdSchema) }).strict()

/** Days of a statistic, counted back from today; "all" starts with the first link. */
export const periodDays = z.union([
  z.literal("all"),
  z.coerce.number().int().min(1).max(365),
])
export type PeriodDays = z.output<typeof periodDays>
