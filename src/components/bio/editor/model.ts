import { arrayMove } from "@dnd-kit/sortable"
import type {
  BioBlockApiResponse,
  BioDocumentPutInput,
  BioPagePutInput,
  StoredBioDocument,
} from "@/lib/bio-contract"
import { parseEmbed } from "@/lib/bio-embeds"
import { BIO_ICON_KEYS, type BioIconKey } from "@/lib/bio-icon-keys"
import { cityCoordinates, validZone } from "@/lib/city"
import { githubLogin } from "@/lib/contributions"
import type { BioBlock } from "@/lib/schemas"
import {
  BIO_ITEM_BLOCKS,
  type BioBlockExtra,
  type BioBlockLook,
  type BioItem,
  type BioPhoneLook,
  type BioTabletLook,
  bioBlockLookSchema,
  bioFeedUrlSchema,
  bioPhoneLookSchema,
  bioTabletLookSchema,
  fitsBioQr,
  isSafeHref,
  isSafeHttpUrl,
  storedBioPageSchema,
} from "@/lib/validations"
import {
  entries,
  repositoryName,
  validMarquee,
  validStats,
  validTech,
  validTerminal,
} from "@/lib/widget-data"
import { type BioScreen, showsOn } from "../bio-presentation"

export type Block = Pick<
  BioBlock,
  | "block_type"
  | "title"
  | "subtitle"
  | "content"
  | "bento_size"
  | "is_active"
  | "is_featured"
  | "starts_at"
  | "ends_at"
  | "icon_key"
  | "image_url"
  | "image_alt"
  | "color"
  | "look"
  | "url_id"
  | "direct_url"
  | "event_at"
  | "period"
  | "translation"
  | "extra"
> & {
  /** Stable identity in the editor. New blocks have no database id yet. */
  key: string
  id: number | null
  short_code: string | null
  /** Points to a short link this user is not allowed to see. */
  opaque: boolean
}

export type Doc = { page: BioPagePutInput; blocks: Block[] }

export function pageBody(page: unknown) {
  return storedBioPageSchema.parse(page)
}

export function normalize(block: BioBlockApiResponse): Block {
  return {
    key: `saved-${block.id}`,
    id: block.id,
    block_type: block.block_type,
    title: block.title,
    subtitle: block.subtitle,
    content: block.content,
    bento_size: block.bento_size,
    is_active: block.is_active,
    is_featured: block.is_featured,
    starts_at: block.starts_at,
    ends_at: block.ends_at,
    icon_key: block.icon_key,
    image_url: block.image_url,
    image_alt: block.image_alt,
    color: block.color,
    look: block.look,
    event_at: block.event_at,
    period: block.period,
    translation: block.translation,
    extra: block.extra,
    direct_url: block.direct_url,
    url_id: "url_id" in block ? block.url_id : null,
    short_code: "short_code" in block ? (block.short_code ?? null) : null,
    opaque: "hasShortLink" in block,
  }
}

export const emptyBlock: Omit<Block, "key"> = {
  id: null,
  block_type: "link",
  title: "",
  subtitle: null,
  content: null,
  bento_size: "2x1",
  is_active: true,
  is_featured: false,
  starts_at: null,
  ends_at: null,
  icon_key: null,
  image_url: null,
  image_alt: null,
  color: null,
  look: null,
  event_at: null,
  period: null,
  translation: null,
  extra: null,
  url_id: null,
  direct_url: null,
  short_code: null,
  opaque: false,
}

export function newBlock(patch: Partial<Block>): Block {
  return { ...emptyBlock, ...patch, id: null, key: crypto.randomUUID() }
}

/** One change of the options that few blocks use; empty ones are left out. */
export function withExtra(b: Pick<Block, "extra">, change: BioBlockExtra) {
  const extra = Object.fromEntries(
    Object.entries({ ...b.extra, ...change }).filter(
      ([, value]) =>
        value !== undefined &&
        value !== null &&
        value !== "" &&
        value !== false &&
        !(Array.isArray(value) && !value.length)
    )
  ) as BioBlockExtra
  return Object.keys(extra).length ? extra : null
}

export const emptyItem: BioItem = {
  title: "",
  text: "",
  detail: "",
  image_url: null,
  url: null,
}

export const hasItems = (type: Block["block_type"]) =>
  (BIO_ITEM_BLOCKS as readonly string[]).includes(type)

/** Whether the items of a block are pictures. */
export const hasPictures = (type: Block["block_type"]) =>
  ["gallery", "carousel", "compare"].includes(type)

/** Rows left empty in the editor are not saved. */
function extraBody(b: Block) {
  const items = b.extra?.items
    ?.filter((item) => Object.values(item).some(Boolean))
    .map((item) => ({ ...item, url: normalizeDestination(item.url ?? "") }))
  return b.extra && withExtra(b, { items })
}

export function blockBody(b: Block, saved?: Block) {
  const { key: _key, id: _id, short_code: _code, opaque, ...draft } = b
  const rest = { ...draft, extra: extraBody(b) }
  const { icon_key, url_id, direct_url, ...fields } = rest
  // Only omit an unchanged legacy unknown icon so known icons always survive
  // exports and kept/scheduled drafts even if the live block changes.
  const keepLegacyIcon =
    saved?.icon_key === icon_key &&
    icon_key !== null &&
    !(BIO_ICON_KEYS as readonly string[]).includes(icon_key)
  return {
    ...fields,
    ...(keepLegacyIcon ? {} : { icon_key: icon_key as BioIconKey | null }),
    ...(opaque
      ? {}
      : { url_id, direct_url: normalizeDestination(direct_url ?? "") }),
  }
}

/** Equal for two drafts exactly when saving one or the other is the same. */
export function fingerprint(doc: Doc) {
  return JSON.stringify([
    doc.page,
    doc.blocks.map((block) => [block.id ?? block.key, blockBody(block)]),
  ])
}

export function withIds(doc: Doc, ids: Map<string, number>): Doc {
  return {
    ...doc,
    blocks: doc.blocks.map((block) => ({
      ...block,
      id: ids.get(block.key) ?? block.id,
    })),
  }
}

export function documentBody(
  doc: Doc,
  saved: Doc,
  revision: string | null
): BioDocumentPutInput {
  const byId = new Map(saved.blocks.map((block) => [block.id, block]))
  return {
    revision,
    page: pageBody(doc.page),
    blocks: doc.blocks.map((block) => {
      // Undo can bring back a block that a save already deleted: add it again.
      const before = block.id === null ? undefined : byId.get(block.id)
      return { id: before?.id ?? null, fields: blockBody(block, before) }
    }),
  }
}

export function reorder<T>(blocks: T[], from: number, to: number) {
  if (from < 0 || to < 0 || from >= blocks.length || to >= blocks.length)
    return blocks
  return arrayMove(blocks, from, to)
}

/** Move one block to where another one is, whatever sits between them. */
export function moveBlock(blocks: Block[], from: string, to: string) {
  const index = (key: string) => blocks.findIndex((b) => b.key === key)
  return reorder(blocks, index(from), index(to))
}

/* Problems */

const linkTypes = ["link", "social"]

/** What stops this block from being saved, in words for its editor. */
export function blockProblem(b: Block): string | null {
  if (!b.opaque && !b.url_id) {
    const href = normalizeDestination(b.direct_url ?? "")
    if (!href && linkTypes.includes(b.block_type))
      return "Add a destination link."
    if (href && !isSafeHref(href)) return "Use a web, email or phone link."
  }
  if (
    b.block_type === "qr" &&
    !fitsBioQr(normalizeDestination(b.direct_url ?? "") ?? "")
  )
    return "This address is too long for a QR code. Use a short link."
  if (
    b.block_type === "embed" &&
    !parseEmbed(normalizeDestination(b.direct_url ?? ""))
  )
    return "This link cannot open inside the page."
  if (
    b.block_type === "feed" &&
    !bioFeedUrlSchema.safeParse(normalizeDestination(b.direct_url ?? ""))
      .success
  )
    return "Add the web address of a feed."
  if (b.block_type === "contributions" && !githubLogin.test(b.title))
    return "Add a GitHub username."
  if (b.block_type === "location") {
    if (!b.title.trim()) return "Add a city."
    if (!cityCoordinates(b.subtitle ?? ""))
      return "Add latitude and longitude, like 45.5, 9.2."
    if (!validZone(b.content ?? "")) return "Add a time zone, like Europe/Rome."
  }
  const text = b.content ?? ""
  if (b.block_type === "stats") {
    if (!validStats(text))
      return "Add two to four lines, like Talks=12 or Stars=stars:owner/repo."
    if (
      entries(text).some(({ value }) => value === "clicks") &&
      !b.look?.publish_clicks
    )
      return "Turn on “Publish the clicks of all links” to show clicks."
  }
  if (b.block_type === "now" && !text.trim()) return "Add what you are up to."
  if (b.block_type === "scratch" && !text.trim())
    return "Add what is under the foil."
  if (b.block_type === "marquee" && !validMarquee(text))
    return "Add one to twenty phrases, one per line."
  if (b.block_type === "tech" && !validTech(text)) return "Choose a technology."
  if (b.block_type === "activity" && !repositoryName.test(text))
    return "Add a repository, like owner/repository."
  if (b.block_type === "terminal" && !validTerminal(text))
    return "Add lines like projects=My projects. The commands are help, projects, cv and contact."
  if (
    b.block_type === "terminal" &&
    b.translation?.content &&
    !validTerminal(b.translation.content)
  )
    return "Translate only the answers: the commands stay help, projects, cv and contact."
  if (["countdown", "event"].includes(b.block_type) && !b.event_at)
    return "Choose a date."
  if (
    b.event_at &&
    b.extra?.ends_at &&
    +new Date(b.extra.ends_at) <= +new Date(b.event_at)
  )
    return "The event must end after it starts."
  if (hasItems(b.block_type)) {
    const { items = [] } = extraBody(b) ?? {}
    const pictures = items.filter((item) => item.image_url).length
    if (b.block_type === "compare") {
      if (pictures < 2) return "Add two pictures, before and after."
    } else if (hasPictures(b.block_type)) {
      if (!pictures) return "Add a picture."
    } else if (!items.some((item) => item.title))
      return b.block_type === "faq" ? "Add a question." : "Add a row."
    if (items.some(({ url }) => url && !isSafeHref(url)))
      return "One of the links does not work."
  }
  if (b.block_type === "image" && !b.image_url) return "Add an image."
  if (b.block_type === "experience" && !b.title.trim() && !b.subtitle?.trim())
    return "Add your role."
  if (b.block_type === "copy" && !b.content?.trim())
    return "Add the text to copy."
  if (
    b.starts_at &&
    b.ends_at &&
    +new Date(b.starts_at) >= +new Date(b.ends_at)
  )
    return "The end must come after the start."
  return null
}

export function pageProblem(page: BioPagePutInput): string | null {
  if (!page.display_name.trim()) return "Add your name."
  return null
}

/* Destinations */

/** Turn what people type or paste ("example.com", "me@x.it") into a link. */
export function normalizeDestination(raw: string): string | null {
  const value = raw.trim()
  if (!value) return null
  if (/^(https?:\/\/|mailto:|tel:|sms:)/i.test(value)) return value
  // Any other scheme stays as typed, so it is refused instead of hidden.
  if (/^[a-z][a-z\d+.-]*:(?!\d)/i.test(value)) return value
  if (/^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/.test(value)) return `mailto:${value}`
  if (/^\+?\d[\d ().-]{5,}$/.test(value))
    return `tel:${value.replaceAll(" ", "")}`
  return `https://${value}`
}

/** The web address behind a block, where its picture can be read. */
export function pictureSource(b: Block, shortLink?: string): string | null {
  const url = shortLink ?? normalizeDestination(b.direct_url ?? "")
  return url && isSafeHttpUrl(url) ? url : null
}

/** A delayed cover must still belong to the same link and picture. */
export function applyCover(doc: Doc, original: Block, image_url: string): Doc {
  const current = doc.blocks.find((b) => b.key === original.key)
  if (
    !current ||
    current.block_type !== original.block_type ||
    current.direct_url !== original.direct_url ||
    current.url_id !== original.url_id ||
    current.image_url !== original.image_url
  )
    return doc
  return {
    ...doc,
    blocks: doc.blocks.map((b) => (b === current ? { ...b, image_url } : b)),
  }
}

const plainLook = bioBlockLookSchema.parse({})
const plainPhone = bioPhoneLookSchema.parse({})
const plainTablet = bioTabletLookSchema.parse({})

/** One change of the look; without any left, the card is like the page. */
export function withLook(b: Block, change: Partial<BioBlockLook>) {
  const look = { ...plainLook, ...b.look, ...change }
  const plain = Object.entries(look).every(
    ([key, value]) => value === plainLook[key as keyof BioBlockLook]
  )
  return plain ? null : look
}

/** What phones or tablets do differently with a card. */
export const phoneLook = (b: Block): BioPhoneLook => ({
  ...plainPhone,
  ...b.look?.phone,
})
export const tabletLook = (b: Block): BioTabletLook => ({
  ...plainTablet,
  ...b.look?.tablet,
})

/** One change of the look on phones or tablets. */
export function withScreen(
  b: Block,
  screen: "phone" | "tablet",
  change: Partial<BioPhoneLook>
) {
  const own = {
    ...(screen === "phone" ? phoneLook(b) : tabletLook(b)),
    ...change,
  }
  const same = Object.values(own).every((value) => value === "auto")
  return withLook(b, { [screen]: same ? null : own })
}

/** A card put on one kind of screen, or taken away from it. */
export function withPresence(b: Block, screen: BioScreen, on: boolean) {
  if (screen === "tablet") {
    const like = showsOn(b.look, "desktop") === on
    const show = like ? "auto" : on ? "on" : "off"
    const tablet = { ...tabletLook(b), show } as const
    const same = Object.values(tablet).every((value) => value === "auto")
    return withLook(b, { tablet: same ? null : tablet })
  }
  const other = screen === "phone" ? "desktop" : "phone"
  return withLook(b, { show: on ? "all" : other })
}

/** Whether a card ignores the card style of the page. */
export const hasOwnStyle = ({ look }: Block) =>
  !!look &&
  [look, look.phone, look.tablet].some(
    (part) => !!part && (part.cards !== "auto" || part.corners !== "auto")
  )

/* Moving and resizing on the page itself */

/** The size a card has on one kind of screen. */
export function sizeOn(b: Block, screen: BioScreen): Block["bento_size"] {
  const own = screen === "desktop" ? "auto" : b.look?.[screen]?.size
  return own && own !== "auto" ? own : b.bento_size
}

/** Another size on one kind of screen. Large screens decide for the others. */
export function resize(
  b: Block,
  screen: BioScreen,
  size: Block["bento_size"]
): Block {
  if (screen === "desktop") return { ...b, bento_size: size }
  const own = size === b.bento_size ? "auto" : size
  return { ...b, look: withScreen(b, screen, { size: own }) }
}

/** What moves together: a heading takes the cards below it along. */
export function movedWith(blocks: Block[], key: string): string[] {
  const from = blocks.findIndex((b) => b.key === key)
  if (blocks[from]?.block_type !== "section") return [key]
  const next = blocks.findIndex(
    (b, index) => index > from && b.block_type === "section"
  )
  return blocks
    .slice(from, next < 0 ? undefined : next)
    .filter((b) => b.block_type !== "social")
    .map((b) => b.key)
}

/** Where something can be dropped: beside a block that stays where it is. */
export type Spot = { side: "before" | "after"; of: string }

export function place(blocks: Block[], keys: string[], { side, of }: Spot) {
  if (keys.includes(of)) return blocks
  const moved = blocks.filter((b) => keys.includes(b.key))
  const rest = blocks.filter((b) => !keys.includes(b.key))
  const index = rest.findIndex((b) => b.key === of)
  if (index < 0) return blocks
  return rest.toSpliced(index + (side === "after" ? 1 : 0), 0, ...moved)
}

/** Tell a link, an email or a phone number from words typed to search. */
export function looksLikeLink(raw: string) {
  const value = raw.trim()
  if (/^(https?:\/\/|mailto:|tel:)./i.test(value)) return true
  if (/^\+?\d[\d ().-]{5,}$/.test(value)) return true
  return /^[^\s/]+\.[a-z]{2,}(?:[/?#:]\S*)?$/i.test(value)
}

export type Service = {
  icon: BioIconKey
  label: string
  /** What comes before the part people know by heart. */
  base: string
  placeholder: string
}

export const services: Service[] = (
  [
    ["instagram", "Instagram", "https://instagram.com/", "username"],
    ["tiktok", "TikTok", "https://tiktok.com/@", "username"],
    ["youtube", "YouTube", "https://youtube.com/@", "channel"],
    ["linkedin", "LinkedIn", "https://linkedin.com/in/", "username"],
    ["github", "GitHub", "https://github.com/", "username"],
    ["x", "X", "https://x.com/", "username"],
    ["mail", "Email", "mailto:", "name@example.com"],
    ["whatsapp", "WhatsApp", "https://wa.me/", "39 333 1234567"],
    ["telegram", "Telegram", "https://t.me/", "username"],
    ["phone", "Phone", "tel:", "+39 333 1234567"],
    ["phone", "SMS", "sms:", "+39 333 1234567"],
    ["spotify", "Spotify", "https://open.spotify.com/user/", "username"],
    ["discord", "Discord", "https://discord.gg/", "invite"],
    ["threads", "Threads", "https://threads.com/@", "username"],
    ["bluesky", "Bluesky", "https://bsky.app/profile/", "name.bsky.social"],
    ["twitch", "Twitch", "https://twitch.tv/", "channel"],
    ["calendar", "Cal.com", "https://cal.com/", "username"],
    ["medium", "Medium", "https://medium.com/@", "username"],
    ["behance", "Behance", "https://behance.net/", "username"],
    ["dribbble", "Dribbble", "https://dribbble.com/", "username"],
    ["dev", "DEV", "https://dev.to/", "username"],
  ] as const
).map(([icon, label, base, placeholder]) => ({
  icon,
  label,
  base,
  placeholder,
}))

/** The link for a username, or for the whole address when that was pasted. */
export function serviceHref({ base }: Service, typed: string): string | null {
  const value = typed.trim()
  let href: string | null
  // A slash alone is not an address: "name/30min" is a Cal.com event.
  if (
    (value.includes("/") && looksLikeLink(value)) ||
    /^(mailto|tel|sms):/i.test(value)
  )
    href = normalizeDestination(value)
  else if (
    /^\+?[\d ().-]+$/.test(value) &&
    /^(tel:|sms:|https:\/\/wa)/.test(base)
  )
    href =
      base + value.replace(/^(tel|sms):/.test(base) ? /[ ().-]/g : /\D/g, "")
  else href = base + value.replace(/^@/, "")
  return value && href && isSafeHref(href) ? href : null
}

const hosts: [host: string, icon: BioIconKey, label: string][] = [
  ["podcasts.apple.com", "apple-podcasts", "Apple Podcasts"],
  ["behance.net", "behance", "Behance"],
  ["bsky.app", "bluesky", "Bluesky"],
  ["calendly.com", "calendar", "Calendly"],
  ["cal.com", "calendar", "Cal.com"],
  ["codepen.io", "codepen", "CodePen"],
  ["dev.to", "dev", "DEV"],
  ["discord.gg", "discord", "Discord"],
  ["discord.com", "discord", "Discord"],
  ["dribbble.com", "dribbble", "Dribbble"],
  ["github.com", "github", "GitHub"],
  ["instagram.com", "instagram", "Instagram"],
  ["linkedin.com", "linkedin", "LinkedIn"],
  ["mastodon.social", "mastodon", "Mastodon"],
  ["medium.com", "medium", "Medium"],
  ["spotify.com", "spotify", "Spotify"],
  ["substack.com", "substack", "Substack"],
  ["t.me", "telegram", "Telegram"],
  ["threads.net", "threads", "Threads"],
  ["threads.com", "threads", "Threads"],
  ["tiktok.com", "tiktok", "TikTok"],
  ["twitch.tv", "twitch", "Twitch"],
  ["wa.me", "whatsapp", "WhatsApp"],
  ["whatsapp.com", "whatsapp", "WhatsApp"],
  ["x.com", "x", "X"],
  ["twitter.com", "x", "X"],
  ["youtube.com", "youtube", "YouTube"],
  ["youtu.be", "youtube", "YouTube"],
]

/** Guess the icon and title of a pasted link, without fetching anything. */
export function describeLink(
  href: string
): Pick<Block, "title" | "icon_key" | "subtitle"> {
  if (/^mailto:/i.test(href))
    return {
      title: "Email",
      subtitle: href.slice(7).split("?")[0].slice(0, 140),
      icon_key: "mail",
    }
  if (/^tel:/i.test(href))
    return {
      title: "Phone",
      subtitle: href.slice(4).slice(0, 140),
      icon_key: "phone",
    }
  let url: URL
  try {
    url = new URL(href)
  } catch {
    return { title: "", subtitle: null, icon_key: "link" }
  }
  const hostname = url.hostname.replace(/^www\./, "")
  const path = url.pathname.split("/").filter(Boolean)
  const known = hosts.find(
    ([host]) => hostname === host || hostname.endsWith(`.${host}`)
  )
  if (known?.[1] === "github" && path.length === 2)
    return {
      title: path[1].slice(0, 80),
      subtitle: null,
      icon_key: "repository",
    }
  if (known) {
    const handle = path.length === 1 && path[0].match(/^@?([\w.-]+)$/)?.[1]
    return {
      title: known[2],
      subtitle: handle ? `@${handle}`.slice(0, 140) : null,
      icon_key: known[1],
    }
  }
  return { title: hostname.slice(0, 80), subtitle: null, icon_key: "globe" }
}

/* Messages already written */

const messageParts = (href: string) =>
  /^https:\/\/(wa\.me|api\.whatsapp\.com)\//i.test(href)
    ? "text"
    : /^sms:/i.test(href)
      ? "body"
      : /^mailto:/i.test(href)
        ? "subject"
        : null

/** The words a chat, an SMS or an email starts with; null for other links. */
export function readMessage(href: string | null): string | null {
  const name = href && messageParts(href)
  if (!name) return null
  return new URLSearchParams(href.split("?")[1]).get(name) ?? ""
}

export function writeMessage(href: string, message: string): string {
  const name = messageParts(href)
  if (!name) return href
  const [address, query] = href.split("?")
  const params = new URLSearchParams(query)
  if (message) params.set(name, message)
  else params.delete(name)
  // "+" would arrive as a plus sign in mail and SMS apps.
  const rest = params.toString().replace(/\+/g, "%20")
  return rest ? `${address}?${rest}` : address
}

/* Documents: drafts, versions, templates and files */

/**
 * A document as the content of the editor. Blocks that are still on the page
 * keep their identity, so saving updates them; the others are added again.
 */
export function fromDocument(document: StoredBioDocument, current: Doc): Doc {
  const byId = new Map(current.blocks.map((block) => [block.id, block]))
  return {
    page: pageBody({
      ...document.page,
      // Documents from before it existed lack it, and saving keeps the stored one.
      avatar_cutout_url:
        document.page.avatar_cutout_url === undefined
          ? current.page.avatar_cutout_url
          : document.page.avatar_cutout_url,
      main_photo: document.page.main_photo ?? current.page.main_photo,
      is_published: current.page.is_published,
    }),
    blocks: document.blocks.map(({ id, fields }) => {
      const before = id === null ? undefined : byId.get(id)
      const base = before ?? newBlock({})
      return {
        ...base,
        ...fields,
        // The code is not in the document; the list of links brings it back.
        short_code:
          fields.url_id && fields.url_id === before?.url_id
            ? before.short_code
            : null,
        opaque: !!before?.opaque && fields.url_id === undefined,
      } as Block
    }),
  }
}

/** The content of the editor on its own, to keep apart or to copy. */
export function toDocument(doc: Doc, saved: Doc) {
  const { page, blocks } = documentBody(doc, saved, null)
  return { page, blocks }
}

const knownIcon = (icon: string | null | undefined) =>
  (BIO_ICON_KEYS as readonly string[]).includes(icon ?? "")
    ? (icon as BioIconKey)
    : null

/** A document that makes sense away from this page and this site. */
export function standalone(document: StoredBioDocument) {
  return {
    page: pageBody(document.page),
    blocks: document.blocks.map(({ fields }) => ({
      id: null,
      fields: { ...fields, icon_key: knownIcon(fields.icon_key) },
    })),
  }
}

/* Draft history */

export type History = {
  past: Doc[]
  present: Doc
  future: Doc[]
  /** Last change, so one burst of typing in a field is one undo step. */
  last: { tag: string; at: number } | null
}

export type HistoryAction =
  | { type: "change"; doc: (doc: Doc) => Doc; tag?: string; at: number }
  | { type: "undo" }
  | { type: "redo" }
  | { type: "reset"; doc: Doc }
  | { type: "saved"; ids: Map<string, number> }

export function startHistory(doc: Doc): History {
  return { past: [], present: doc, future: [], last: null }
}

export function historyReducer(state: History, action: HistoryAction): History {
  const { past, present, future, last } = state
  switch (action.type) {
    case "change": {
      const doc = action.doc(present)
      if (doc === present) return state
      const merge =
        !!action.tag &&
        last?.tag === action.tag &&
        action.at - last.at < 1000 &&
        past.length > 0
      return {
        past: merge ? past : [...past.slice(-99), present],
        present: doc,
        future: [],
        last: action.tag ? { tag: action.tag, at: action.at } : null,
      }
    }
    case "undo": {
      const previous = past.at(-1)
      if (!previous) return state
      return {
        past: past.slice(0, -1),
        present: previous,
        future: [present, ...future],
        last: null,
      }
    }
    case "redo": {
      const [next, ...rest] = future
      if (!next) return state
      return {
        past: [...past, present],
        present: next,
        future: rest,
        last: null,
      }
    }
    case "reset":
      return startHistory(action.doc)
    case "saved": {
      // Give saved blocks their ids in every step, so undo keeps updating them.
      return {
        past: past.map((doc) => withIds(doc, action.ids)),
        present: withIds(present, action.ids),
        future: future.map((doc) => withIds(doc, action.ids)),
        last: null,
      }
    }
  }
}
