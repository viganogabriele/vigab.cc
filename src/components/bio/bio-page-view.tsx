import { Link2, QrCode, UserPlus } from "lucide-react"
import Image, { getImageProps } from "next/image"
import { type CSSProperties, type ReactNode, useId } from "react"
import { type BioEmbed, parseEmbed } from "@/lib/bio-embeds"
import type { BioIconKey } from "@/lib/bio-icon-keys"
import { BIO_ICONS } from "@/lib/bio-icons"
import type { BioLiveData } from "@/lib/bio-live"
import { externalProfileUrl } from "@/lib/bio-seo"
import type { QrStyle } from "@/lib/qr-config"
import { repositoryPath } from "@/lib/repository"
import type { BioBlock, BioPage } from "@/lib/schemas"
import { displayUrl } from "@/lib/utils"
import { isAllowedImageUrl } from "@/lib/validations"
import { entries, validMarquee } from "@/lib/widget-data"
import styles from "./bio-page-view.module.css"
import {
  BIO_SCREENS,
  type BioScreen,
  BRAND_COLORS,
  bentoRows,
  cardVariants,
  getAccentTextColor,
  getBioHref,
  pagePhoto,
  resolveBioLook,
  showsOn,
  splitBioSections,
} from "./bio-presentation"
import { EmbedArt, RepositoryArt } from "./card-art"
import {
  BeforeAfter,
  DateLeaf,
  Entries,
  EventDetails,
  Gallery,
  Marquee,
  picturesOf,
  Questions,
  RingOfPictures,
  Rows,
} from "./card-items"
import { CardObject } from "./card-object"
import { Contributions } from "./contributions"
// The client components get their class names from here: importing the
// stylesheet would send the whole list of names to the browser as a script.
import { CopyCard } from "./copy-card"
import { Countdown } from "./countdown"
import { EmbedCard } from "./embed-card"
import { Location } from "./location"
import { Optional } from "./optional"
import { accentOf, cardQrAddress, cardQrStyle, pageQrStyle } from "./page-qr"
import { PageSearch } from "./page-search"
import { cardPicture, PICTURE_SIZES } from "./pictures"
import { QrDrawing } from "./qr-drawing"
import { Scene } from "./scene"
import { Scratch } from "./scratch"
import { SHARE_APPS } from "./share-apps"
import { type ShareApp, ShareSheet, ShareTrigger } from "./share-sheet"
import { Stats, Tech, Terminal } from "./widgets"

type Profile = Pick<
  BioPage,
  | "display_name"
  | "bio"
  | "badge_text"
  | "avatar_url"
  | "avatar_cutout_url"
  | "avatar_alt"
  | "lang"
  | "layout_mode"
  | "theme_preset"
  | "accent_color"
  | "style"
  | "vcard"
> & {
  slug?: string | null
  /** Set when the page also exists in this language. */
  other_lang?: string | null
}

type Block = Pick<
  BioBlock,
  | "id"
  | "position"
  | "block_type"
  | "bento_size"
  | "is_featured"
  | "title"
  | "subtitle"
  | "content"
  | "icon_key"
  | "url_id"
  | "direct_url"
  | "short_code"
  | "image_url"
  | "image_alt"
  | "color"
  | "look"
  | "event_at"
  | "period"
  | "extra"
> & { updated_at?: Date }

export type BioPageViewProps = {
  page: Profile
  /** The domain of this site. Without it there are no QR codes on the cards. */
  domain?: string
  blocks: readonly Block[]
  /** The pages that a menu joins, when there are at least two. */
  menu?: readonly { label: string; href: string; current: boolean }[]
  /** Data from other sites. Missing in the editor, which shows samples. */
  live?: BioLiveData
  /** Shows one side of a page that follows the device. */
  side?: "light" | "dark"
  /** Draws a thumbnail: nothing moves and glass is not see-through. */
  still?: boolean
}

const findIcon = (name: Block["icon_key"]) =>
  name && Object.hasOwn(BIO_ICONS, name) ? BIO_ICONS[name as BioIconKey] : null

function BlockIcon({ name }: { name: Block["icon_key"] }) {
  const Icon = findIcon(name)
  return (
    Icon && (
      <span className={styles.icon}>
        <Icon aria-hidden="true" size={16} color="currentColor" />
      </span>
    )
  )
}

/** The icon again, huge and faint, to fill the larger cards. */
function Watermark({ name }: { name: Block["icon_key"] }) {
  const Icon = findIcon(name)
  return (
    Icon && (
      <span aria-hidden="true" className={styles.mark}>
        <Icon size={160} color="currentColor" />
      </span>
    )
  )
}

const brandColor = (icon?: string | null) => {
  const brand = icon && BRAND_COLORS[icon as BioIconKey]
  return brand ? ({ "--brand": brand } as CSSProperties) : undefined
}

const embedIcons = {
  YouTube: "youtube",
  Spotify: "spotify",
  "Cal.com": "calendar",
  Calendly: "calendar",
  Vimeo: "vimeo",
  Twitch: "twitch",
  SoundCloud: "soundcloud",
  "Apple Music": "apple-music",
  "Apple Podcasts": "apple-podcasts",
  "Google Maps": "map",
  OpenStreetMap: "map",
  CodePen: "codepen",
  Figma: "figma",
  "Google Slides": "file-text",
} as const satisfies Record<BioEmbed["provider"], BioIconKey>

function SocialLinks({
  blocks,
  iconsOnly,
  contact,
  share,
  verifyIdentity,
  domain,
}: {
  blocks: readonly Block[]
  iconsOnly: boolean
  /** The icon that saves the contact, when the page has it here. */
  contact: ReactNode
  /** The QR code icon, when the page has it here. */
  share: ReactNode
  /** Root bio page: mark direct external profiles with `rel="me"`. */
  verifyIdentity: boolean
  domain?: string
}) {
  const links = blocks.flatMap((block) => {
    const href = getBioHref(block)
    if (!href) return []

    const label = block.title || block.subtitle || block.icon_key || href
    // Without an icon there would be nothing left to see.
    const hideLabel =
      iconsOnly && !!block.icon_key && Object.hasOwn(BIO_ICONS, block.icon_key)
    const rel =
      verifyIdentity && externalProfileUrl(block, domain) ? "me" : undefined

    return (
      <li key={block.id}>
        <a
          className={styles.socialLink}
          data-block-id={block.id}
          data-icon-only={hideLabel}
          href={href}
          rel={rel}
          style={brandColor(block.icon_key)}
          title={hideLabel ? label : undefined}
        >
          <BlockIcon name={block.icon_key} />
          <span className={hideLabel ? styles.hidden : undefined}>{label}</span>
        </a>
      </li>
    )
  })

  return links.length > 0 || contact || share ? (
    <ul className={styles.socials}>
      {links}
      {contact && <li>{contact}</li>}
      {share && <li>{share}</li>}
    </ul>
  ) : null
}

function languageName(lang: string) {
  try {
    const name = new Intl.DisplayNames(lang, { type: "language" }).of(lang)
    return name ? name[0].toUpperCase() + name.slice(1) : lang
  } catch {
    return lang
  }
}

function shortDate(date: Date | string, lang: string, italian: boolean) {
  const options = { dateStyle: "medium", timeZone: "UTC" } as const
  try {
    return new Date(date).toLocaleDateString(lang, options)
  } catch {
    // Pages stored before languages were checked can hold any text.
    return new Date(date).toLocaleDateString(italian ? "it" : "en", options)
  }
}

/** What the editor shows instead of the calendar of a real account. */
const sampleContributions = Array.from({ length: 365 }, (_, i) => ({
  date: new Date(Date.UTC(2025, 0, i + 1)).toISOString().slice(0, 10),
  contributionCount: (i * 17) % 11,
}))

/** The newest entry of a feed, written as a link card. */
function feedCard(
  block: Block,
  live: BioLiveData | undefined,
  lang: string,
  italian: boolean
): Block | null {
  const item = live?.[block.id]?.items?.[0]
  if (live && !item) return null
  const many = (block.extra?.count ?? 1) > 1
  const label =
    block.title ||
    (italian
      ? many
        ? "Ultimi contenuti"
        : "Ultimo contenuto"
      : many
        ? "Latest posts"
        : "Latest post")
  if (!item || many) return { ...block, title: label }
  const date = item.published && shortDate(item.published, lang, italian)
  return {
    ...block,
    title: item.title,
    subtitle: [label, block.subtitle, date].filter(Boolean).join(", "),
    direct_url: item.url,
  }
}

/** What a block made of many things shows under its title. */
function CardBody({
  block,
  live,
  lang,
  italian,
}: {
  block: Block
  live?: BioLiveData[number]
  lang: string
  italian: boolean
}) {
  const items = block.extra?.items ?? []
  switch (block.block_type) {
    case "faq":
      return <Questions id={block.id} items={items} />
    case "gallery":
      return <Gallery id={block.id} items={items} />
    case "list":
      return <Rows id={block.id} items={items} />
    case "carousel":
      return (
        <Optional>
          <RingOfPictures id={block.id} items={items} italian={italian} />
        </Optional>
      )
    case "compare":
      return (
        <Optional>
          <BeforeAfter items={items} italian={italian} />
        </Optional>
      )
    case "event":
      return (
        <EventDetails
          block={block}
          lang={lang}
          italian={italian}
          href={getBioHref(block)}
        />
      )
    case "feed": {
      const count = block.extra?.count ?? 1
      const entries =
        live?.items ??
        Array.from({ length: count }, (_, index) => ({
          title: `${italian ? "Contenuto" : "Post"} ${index + 1}`,
          url: `https://example.invalid/${index}`,
          published: null,
        }))
      return (
        <Entries
          id={block.id}
          items={entries.map(({ title, url, published }) => ({
            title,
            url,
            date: published && shortDate(published, lang, italian),
          }))}
        />
      )
    }
    default:
      return null
  }
}

/** Cards that hold links of their own, so they cannot be one. */
const isPanel = (block: Block) =>
  ["faq", "gallery", "list", "carousel", "compare", "event"].includes(
    block.block_type
  ) ||
  (block.block_type === "feed" && (block.extra?.count ?? 1) > 1)

type PageQr = {
  domain?: string
  slug?: string | null
  style: QrStyle
  photo: string | null
}

function BioCard({
  preview,
  live,
  block,
  lang,
  italian,
  index,
  layout,
  pageCards,
  screens,
  qr,
}: {
  live?: BioLiveData[number]
  preview: boolean
  block: Block
  lang: string
  italian: boolean
  index: number
  layout: BioPage["layout_mode"]
  /** The card style of the page. */
  pageCards: string
  /** Set when other screens show this card differently, or not at all. */
  screens?: readonly BioScreen[]
  /** What the codes of this page have in common. */
  qr: PageQr
}) {
  const embed =
    block.block_type === "embed" ? parseEmbed(block.direct_url) : null
  const panel = isPanel(block)
  const href = panel
    ? null
    : ["link", "image", "countdown", "feed", "experience"].includes(
          block.block_type
        )
      ? getBioHref(block)
      : null
  if (block.block_type === "link" && !href) return null

  const repo = block.block_type === "link" && href && repositoryPath(href)
  const kind =
    block.block_type === "link" &&
    (block.icon_key === "project" || block.icon_key === "repository")
      ? block.icon_key
      : repo
        ? "repository"
        : null
  const label =
    kind === "repository"
      ? repo || "Repository"
      : kind === "project"
        ? italian
          ? "Progetto"
          : "Project"
        : null
  const { picture, object, thin, isImage, thumbnail } = cardPicture(
    block,
    layout
  )
  const playable = embed?.shape === "video"
  const cards =
    block.look && block.look.cards !== "auto" ? block.look.cards : null
  const corners =
    block.look && block.look.corners !== "auto" ? block.look.corners : undefined
  const icon = block.icon_key || kind || (embed && embedIcons[embed.provider])
  const Glyph = findIcon(icon) ?? BIO_ICONS.link
  const color =
    block.color && /^#[\da-f]{6}$/i.test(block.color) ? block.color : null
  const style = {
    "--index": Math.min(index, 12),
    ...brandColor(icon),
    ...(color && {
      "--card-fill": color,
      "--card-on-fill": getAccentTextColor(color),
    }),
  } as CSSProperties
  const attributes = {
    className: styles.card,
    style,
    "data-block-id": block.id,
    "data-widget": [
      "location",
      "contributions",
      "stats",
      "tech",
      "now",
      "activity",
      "terminal",
      "qr",
      "scratch",
      "marquee",
    ].includes(block.block_type)
      ? block.block_type
      : undefined,
    "data-kind": isImage
      ? "image"
      : object
        ? null
        : embed
          ? embed.shape === "list"
            ? "audio"
            : embed.shape
          : panel ||
              ["experience", "countdown", "copy", "text"].includes(
                block.block_type
              )
            ? block.block_type
            : kind,
    "data-featured": block.is_featured,
    "data-filled": !isImage && (block.is_featured || !!color),
    "data-size": block.bento_size,
    "data-rich": block.is_featured || block.bento_size === "2x2",
    // The stylesheet reads the style from the card, so each can have its own.
    "data-cards": cards ?? pageCards,
    "data-own": cards ? true : undefined,
    "data-corners": corners,
    "data-object": object ?? undefined,
    "data-centered": (object && block.look?.centered) || undefined,
    "data-screen": screens?.join(" "),
    "data-effect":
      block.look && block.look.effect !== "auto"
        ? block.look.effect
        : undefined,
    "data-cover": (isImage && !!picture) || undefined,
    "data-keywords": block.extra?.keywords,
    "data-phone-order": block.extra?.phone_order,
  }
  const isCountdown = block.block_type === "countdown"
  const title =
    block.title ||
    embed?.provider ||
    (block.block_type !== "image" && !isCountdown && !panel && !block.subtitle
      ? href || block.content
      : null)
  const text = block.content ?? ""
  if (block.block_type === "now")
    return (
      <div {...attributes}>
        <div>
          <strong>{block.title || (italian ? "Ora" : "Now")}</strong>
          <p>{text}</p>
          {block.updated_at && (
            <small>
              {italian ? "Aggiornato il" : "Updated"}{" "}
              {shortDate(block.updated_at, lang, italian)}
            </small>
          )}
        </div>
      </div>
    )
  if (block.block_type === "stats") {
    // The editor does not ask GitHub: live numbers show a sample there.
    const rows =
      live?.stats ??
      entries(text).flatMap(({ label, value }) =>
        /^\d+$/.test(value)
          ? [{ label, value: Number(value) }]
          : preview && label && value
            ? [{ label, value: 128 }]
            : []
      )
    return (
      <div {...attributes}>
        {block.title && <strong>{block.title}</strong>}
        <Optional>
          <Stats rows={rows} italian={italian} />
        </Optional>
      </div>
    )
  }
  if (block.block_type === "terminal")
    return (
      <div {...attributes}>
        <Optional>
          <Terminal text={text} />
        </Optional>
      </div>
    )
  if (block.block_type === "marquee")
    return (
      <div {...attributes}>
        {block.title && !thin && <strong>{block.title}</strong>}
        <Marquee text={text} back={block.subtitle === "right"} />
      </div>
    )
  if (block.block_type === "scratch")
    return (
      <div {...attributes}>
        {(block.title || block.subtitle) && !thin && (
          <div className={styles.cardCopy}>
            {block.title && (
              <div className={styles.cardTitle}>{block.title}</div>
            )}
            {block.subtitle && (
              <p className={styles.cardSubtitle}>{block.subtitle}</p>
            )}
          </div>
        )}
        <Optional fallback={<p>{text}</p>}>
          <Scratch
            hint={italian ? "Gratta qui" : "Scratch here"}
            open={italian ? "Scopri senza grattare" : "Show without scratching"}
            classes={{
              root: styles.scratch,
              secret: styles.secret,
              foil: styles.foil,
              hint: styles.foilHint,
            }}
          >
            {text}
          </Scratch>
        </Optional>
      </div>
    )
  if (block.block_type === "tech")
    return (
      <div {...attributes}>
        <Optional>
          <Tech text={text} />
        </Optional>
      </div>
    )
  if (block.block_type === "activity")
    return (
      <div {...attributes}>
        <div>
          <strong>{block.title || text}</strong>
          {live?.releases?.map((r) => (
            <p key={r.name}>
              {r.name}, {shortDate(r.date, lang, italian)}
            </p>
          ))}
        </div>
      </div>
    )
  if (block.block_type === "qr") {
    const address = cardQrAddress(block, qr)
    if (!address) return null
    const shown = displayUrl(address.replace(/\?src=qr$/, ""))
    return (
      <div {...attributes}>
        <QrDrawing
          className={styles.qr}
          address={address}
          look={cardQrStyle(block.extra?.qr_style, qr.style)}
          photo={block.extra?.qr_photo ? qr.photo : null}
          label={
            italian
              ? `Codice QR che apre ${shown}`
              : `QR code that opens ${shown}`
          }
        />
        {(block.title || block.subtitle) && (
          <div className={styles.cardCopy}>
            {block.title && (
              <div className={styles.cardTitle}>{block.title}</div>
            )}
            {block.subtitle && (
              <p className={styles.cardSubtitle}>{block.subtitle}</p>
            )}
          </div>
        )}
      </div>
    )
  }
  if (block.block_type === "location")
    return (
      <div {...attributes}>
        <Optional
          fallback={<div className={styles.cardTitle}>{block.title}</div>}
        >
          <Location
            city={block.title ?? ""}
            coords={block.subtitle ?? ""}
            zone={block.content ?? ""}
            italian={italian}
            classes={{
              globe: styles.globe,
              hint: styles.globeHint,
              copy: styles.cardCopy,
              title: styles.cardTitle,
              subtitle: styles.cardSubtitle,
            }}
          />
        </Optional>
      </div>
    )
  if (block.block_type === "contributions")
    return (
      <div {...attributes}>
        {preview && <small>{italian ? "Esempio" : "Example"}</small>}
        <Optional
          fallback={
            <div className={styles.cardTitle}>GitHub @{block.title}</div>
          }
        >
          <Contributions
            days={preview ? sampleContributions : live?.contributions}
            login={block.title ?? ""}
            italian={italian}
            sky={block.subtitle === "skyline"}
            size={layout === "list" ? "4x1" : block.bento_size}
            classes={{
              root: styles.contributions,
              weeks: styles.weeks,
              period: styles.lastYear,
              foot: styles.weeksFoot,
              view: styles.weeksView,
              title: styles.cardTitle,
              subtitle: styles.cardSubtitle,
            }}
          />
        </Optional>
      </div>
    )
  const repository = live?.repository
  const isCopy = block.block_type === "copy"
  const isLink =
    block.block_type === "link" || (block.block_type === "feed" && !panel)
  const body = (
    <>
      {isImage && (picture ?? block.image_url) && (
        <Image
          className={styles.cover}
          src={picture ?? block.image_url ?? ""}
          alt={block.image_alt ?? ""}
          fill
          sizes={PICTURE_SIZES.cover}
          // The editor has nothing that marks the pictures that arrived.
          data-picture={preview ? "here" : undefined}
        />
      )}
      {object ? (
        <CardObject
          extra={[block.look?.second, block.look?.third]}
          shape={object}
          picture={picture}
          playable={playable}
        >
          <Glyph aria-hidden="true" size={24} color="currentColor" />
        </CardObject>
      ) : thin ? null : isImage ? (
        playable && <EmbedArt shape="video" />
      ) : embed ? (
        <EmbedArt shape={embed.shape} />
      ) : kind === "repository" ? (
        <RepositoryArt />
      ) : (
        isLink && block.bento_size !== "1x1" && <Watermark name={icon} />
      )}
      {block.block_type === "event" && <DateLeaf block={block} lang={lang} />}
      {(icon || block.is_featured || thumbnail) && (
        <div className={styles.meta}>
          {thumbnail ? (
            <span className={styles.thumbnail}>
              <Image
                src={thumbnail}
                alt={block.image_alt ?? ""}
                fill
                sizes={PICTURE_SIZES.thumbnail}
              />
              {playable && <span className={styles.play} />}
            </span>
          ) : (
            <BlockIcon name={icon} />
          )}
          {label && !isImage && (
            <span className={styles.metaLabel}>{label}</span>
          )}
          {block.is_featured && (
            <span
              className={styles.star}
              role="img"
              aria-label={italian ? "In evidenza" : "Featured"}
            >
              ★
            </span>
          )}
        </div>
      )}
      {(title || block.subtitle || (block.content && !isCountdown)) && (
        <div className={styles.cardCopy}>
          {title && <div className={styles.cardTitle}>{title}</div>}
          {block.subtitle && (
            <p className={styles.cardSubtitle}>{block.subtitle}</p>
          )}
          {block.content && !isCopy && !isCountdown && (
            <p className={styles.cardContent}>{block.content}</p>
          )}
          {embed && (
            <p className={styles.cardSubtitle}>
              {italian ? "Si apre qui, da " : "Opens here, from "}
              {embed.provider}
            </p>
          )}
          {/* Without a title, the text itself already is the title. */}
          {isCopy && block.title && (
            <p className={styles.code}>{block.content}</p>
          )}
          {repository && (
            <p className={styles.cardSubtitle}>
              <span role="img" aria-label={italian ? "Stelle" : "Stars"}>
                ★
              </span>{" "}
              {new Intl.NumberFormat(italian ? "it" : "en", {
                notation: "compact",
              }).format(repository.stars)}
              {repository.language && `, ${repository.language}`}
            </p>
          )}
        </div>
      )}
      {panel && (
        <CardBody block={block} live={live} lang={lang} italian={italian} />
      )}
      {block.period && <span className={styles.period}>{block.period}</span>}
      {isCountdown && block.event_at && (
        <Optional>
          <Countdown
            until={block.event_at}
            done={block.content || (italian ? "Ci siamo!" : "It’s time!")}
            italian={italian}
            classes={{ timer: styles.countdown, done: styles.countdownDone }}
          />
        </Optional>
      )}
      {href && <span aria-hidden="true" className={styles.arrow} />}
    </>
  )

  if (isCopy)
    return (
      <CopyCard
        {...attributes}
        text={block.content ?? ""}
        labels={italian ? ["Copia", "Copiato"] : ["Copy", "Copied"]}
        labelClassName={styles.copyLabel}
      >
        {body}
      </CopyCard>
    )

  if (embed && block.direct_url)
    return (
      <EmbedCard
        {...attributes}
        embed={embed}
        href={block.direct_url}
        title={title ?? embed.provider}
        italian={italian}
        classes={{ open: styles.embed, frame: styles.embedFrame }}
      >
        {body}
      </EmbedCard>
    )

  return href ? (
    <a {...attributes} href={href}>
      {body}
    </a>
  ) : (
    <div {...attributes}>{body}</div>
  )
}

function isCard(block: Block) {
  switch (block.block_type) {
    case "contributions":
    case "location":
    case "stats":
    case "now":
    case "tech":
    case "activity":
    case "terminal":
    case "section":
    case "text":
    case "qr":
      return true
    case "link":
    case "feed":
      return getBioHref(block) !== null
    case "countdown":
    case "event":
      return !!block.event_at
    case "faq":
    case "list":
      return !!block.extra?.items?.some(({ title }) => title)
    case "gallery":
    case "carousel":
      return picturesOf(block.extra?.items ?? []).length > 0
    case "compare":
      return picturesOf(block.extra?.items ?? []).length > 1
    case "scratch":
      return !!block.content?.trim()
    case "marquee":
      return validMarquee(block.content ?? "")
    case "embed":
      return !!parseEmbed(block.direct_url)
    case "copy":
      return !!block.content
    case "experience":
      return !!(block.title || block.subtitle)
    case "image":
      return !!block.image_url && isAllowedImageUrl(block.image_url)
    default:
      return false
  }
}

/** The only screens with something to show under a heading, if not all. */
function onlyScreens(cards: readonly Block[]) {
  const screens = BIO_SCREENS.filter((screen) =>
    cards.some((b) => showsOn(b.look, screen))
  )
  return cards.length && screens.length < BIO_SCREENS.length
    ? screens.join(" ")
    : undefined
}

/** Backgrounds that stay in place while the page scrolls over them. */
const backdrops = new Set<string>([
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
])

/** The same picture as the page, small and from this site, for a canvas. */
const smallPhoto = (src: string) =>
  getImageProps({ src, alt: "", width: 256, height: 256 }).props.src

export function BioPageView({
  page,
  domain,
  blocks,
  menu,
  live,
  side,
  still,
}: BioPageViewProps) {
  const italian = page.lang.startsWith("it")
  // The page already came in the language of the device.
  const otherLang = page.style.language === "auto" ? null : page.other_lang
  const look = resolveBioLook(page, side)
  const { url, cutout } = pagePhoto(page)
  const photo = url && isAllowedImageUrl(url) ? url : null
  // For the QR code and the backdrop, which crop what they get.
  const fullPhoto =
    page.avatar_url && isAllowedImageUrl(page.avatar_url)
      ? page.avatar_url
      : null
  // Without a photo, the big name carries the page instead.
  const header =
    ["hero", "portrait"].includes(look.attributes["data-header"]) && !photo
      ? "poster"
      : look.attributes["data-header"]
  const background =
    look.attributes["data-background"] === "photo" && !photo
      ? "mesh"
      : look.attributes["data-background"]
  // Lines can also break after a hyphen.
  const nameWords = page.display_name.trim().split(/\s+/)
  const inkId = `ink-${useId().replace(/\W/g, "")}`
  const longestWord = Math.max(
    1,
    ...(page.display_name.match(/[^\s-]+-?/g) ?? []).map((word) => word.length)
  )
  const all = [...blocks].sort((a, b) => a.position - b.position)
  // One button can stay in sight; it leaves its place among the cards.
  const sticky = still
    ? undefined
    : all.find(
        (block) =>
          block.block_type === "link" &&
          block.extra?.sticky &&
          getBioHref(block)
      )
  const ordered = all.filter((block) => block !== sticky)
  const socials = ordered.filter((block) => block.block_type === "social")
  const cards = ordered
    .map((block) =>
      block.block_type === "feed"
        ? feedCard(block, live, page.lang, italian)
        : block
    )
    .filter((block) => block !== null)
    .filter(isCard)
    .filter((b) => b.block_type !== "qr" || cardQrAddress(b, { domain }))
  const pageCards = look.attributes["data-cards"]
  const order = new Map(cards.map((block, index) => [block.id, index]))
  const sections = splitBioSections(cards)
  const sharePhoto = !!photo && page.style.share_photo && !still
  const contact = page.vcard
    ? `/contact.vcf${page.slug ? `?page=${page.slug}` : ""}`
    : null
  const contactIcon = contact && page.style.contact_button === "icon"
  const contactLabel = italian ? "Salva contatto" : "Save contact"
  const shareLabel = italian
    ? "Mostra il QR code e condividi"
    : "Show the QR code and share"
  const shareIcon = page.style.share && page.style.share_button === "icon"
  const shareWord = page.style.share && !shareIcon
  const homeLink = Boolean(page.slug && page.style.home_link)
  const photoButton = sharePhoto && (
    <ShareTrigger className={styles.photoButton} label={shareLabel}>
      <span aria-hidden="true" />
    </ShareTrigger>
  )
  const qrStyle = pageQrStyle({
    accent: accentOf(look.vars),
    corners: look.attributes["data-corners"],
    dots: page.style.qr,
    name: page.display_name,
  })
  const qr: PageQr = {
    domain,
    slug: page.slug,
    style: qrStyle,
    photo: fullPhoto && smallPhoto(fullPhoto),
  }
  // A compact page shares the height of the window among its rows.
  const rows = sections.reduce((sum, { cards }) => sum + bentoRows(cards), 0)

  return (
    <main
      className={styles.page}
      data-bio-theme={look.name}
      lang={page.lang}
      style={
        {
          ...look.vars,
          "--icon-ink": `url(#${inkId})`,
          ...(header === "portrait" &&
            page.style.portrait_color && {
              "--portrait": page.style.portrait_color,
            }),
        } as CSSProperties
      }
      {...look.attributes}
      data-header={header}
      data-background={background}
      data-photo={cutout ? "cutout" : undefined}
      data-portrait={
        header === "portrait" ? page.style.portrait_size : undefined
      }
      data-portrait-back={
        header === "portrait" && cutout ? page.style.portrait_back : undefined
      }
      data-still={still}
    >
      {(pageCards === "clear" ||
        cards.some(({ look }) =>
          [look, look?.phone, look?.tablet].some(
            (part) => part?.cards === "clear"
          )
        )) && (
        <svg
          aria-hidden="true"
          className={styles.ink}
          data-cards="clear"
          width="0"
          height="0"
        >
          <linearGradient
            id={inkId}
            gradientUnits="userSpaceOnUse"
            x1="0"
            x2="0"
            y1="2"
            y2="22"
          >
            <stop />
            <stop offset="1" />
          </linearGradient>
        </svg>
      )}
      {backdrops.has(background) && (
        <div
          className={styles.backdrop}
          data-part="backdrop"
          aria-hidden="true"
        >
          {background === "photo" && fullPhoto && (
            <Image src={fullPhoto} alt="" fill sizes="128px" />
          )}
          <Scene background={background} />
          <span className={styles.grain} />
        </div>
      )}
      <div
        className={styles.layout}
        data-layout={page.layout_mode}
        data-profile={page.style.profile}
        data-tall={rows <= 2 || undefined}
        style={
          {
            "--rows": Math.max(1, rows),
            "--headings": sections.filter(({ heading }) => heading).length,
          } as CSSProperties
        }
      >
        {menu && menu.length > 1 && (
          <nav
            className={styles.menu}
            aria-label={italian ? "Pagine" : "Pages"}
          >
            {menu.map(({ label, href, current }) => (
              <a
                key={href}
                href={href}
                aria-current={current ? "page" : undefined}
              >
                {label}
              </a>
            ))}
          </nav>
        )}
        <header
          className={styles.profile}
          data-block-id="profile"
          data-part="profile"
          style={{ "--longest-word": longestWord } as CSSProperties}
        >
          {photo &&
            (header === "hero" ||
            header === "portrait" ||
            header === "frame" ? (
              <div className={styles[header]} data-part="photo">
                <Image
                  src={photo}
                  alt={page.avatar_alt}
                  priority
                  fill
                  // At the usual 75, hair and eyebrows lose their lines.
                  quality={90}
                  sizes={
                    header === "portrait" &&
                    page.style.portrait_size === "large"
                      ? "(min-width: 1600px) 820px, (min-width: 1024px) 680px, (min-width: 640px) 480px, 100vw"
                      : header === "portrait" &&
                          page.style.portrait_size === "small"
                        ? // Twice its size: the next width up is hardly larger than
                          // the photo itself, and its compression shows.
                          "(min-width: 640px) 400px, 200px"
                        : "(min-width: 640px) 480px, 100vw"
                  }
                />
                {photoButton}
              </div>
            ) : (
              <div className={styles.photo} data-part="photo">
                <Image
                  className={styles.avatar}
                  src={photo}
                  alt={page.avatar_alt}
                  priority
                  width={136}
                  height={136}
                />
                {photoButton}
              </div>
            ))}
          <h1 className={styles.name}>
            {header === "frame" && nameWords.length > 1 ? (
              <>
                {nameWords[0]} <span>{nameWords.slice(1).join(" ")}</span>
              </>
            ) : (
              page.display_name
            )}
          </h1>
          {page.badge_text && <p className={styles.badge}>{page.badge_text}</p>}
          {page.bio && <p className={styles.bio}>{page.bio}</p>}
          <SocialLinks
            blocks={socials}
            iconsOnly={page.style.socials === "icons"}
            verifyIdentity={!page.slug}
            domain={domain}
            contact={
              contactIcon && (
                <a
                  className={styles.socialLink}
                  href={contact}
                  aria-label={contactLabel}
                  title={contactLabel}
                  data-icon-only
                >
                  <span className={styles.icon}>
                    <UserPlus aria-hidden="true" />
                  </span>
                </a>
              )
            }
            share={
              shareIcon && (
                <ShareTrigger
                  className={styles.socialLink}
                  label={shareLabel}
                  iconOnly
                >
                  <span className={styles.icon}>
                    <QrCode aria-hidden="true" />
                  </span>
                </ShareTrigger>
              )
            }
          />
          {((contact && !contactIcon) ||
            homeLink ||
            shareWord ||
            otherLang) && (
            <div className={styles.actions}>
              {contact && !contactIcon && (
                <a className={styles.socialLink} href={contact}>
                  <UserPlus aria-hidden="true" />
                  {contactLabel}
                </a>
              )}
              {homeLink && (
                <a className={styles.socialLink} href="/">
                  <Link2 aria-hidden="true" />
                  {italian ? "Tutti i miei link" : "All my links"}
                </a>
              )}
              {shareWord && (
                <ShareTrigger className={styles.socialLink}>
                  {italian ? "Condividi" : "Share"}
                </ShareTrigger>
              )}
              {otherLang && (
                <a
                  className={styles.socialLink}
                  href={`?lang=${otherLang}`}
                  hrefLang={otherLang}
                  lang={otherLang}
                >
                  {languageName(otherLang)}
                </a>
              )}
            </div>
          )}
        </header>
        {sections.length > 0 && (
          <div className={styles.sections} data-part="cards">
            {page.style.search && (
              <Optional>
                <PageSearch
                  italian={italian}
                  classes={{ field: styles.search, empty: styles.searchEmpty }}
                />
              </Optional>
            )}
            {sections.map(({ heading, cards }) => {
              const words = heading?.title || heading?.subtitle
              const header = heading && words && (
                <>
                  <h2>{words}</h2>
                  {heading.title && heading.subtitle && (
                    <p>{heading.subtitle}</p>
                  )}
                </>
              )
              const grid = cards.length > 0 && (
                <div className={styles.cards}>
                  {cards.flatMap((card) =>
                    cardVariants(card).map(({ screens, block }) => (
                      <BioCard
                        preview={!live}
                        italian={italian}
                        key={`${block.id}-${screens ?? "all"}`}
                        lang={page.lang}
                        live={live?.[block.id]}
                        block={block}
                        screens={screens}
                        index={order.get(block.id) ?? 0}
                        layout={page.layout_mode}
                        pageCards={pageCards}
                        qr={qr}
                      />
                    ))
                  )}
                </div>
              )
              return heading?.extra?.collapse && header && grid ? (
                <details
                  key={heading.id}
                  className={styles.group}
                  data-section={words}
                  data-screen={onlyScreens(cards)}
                  // The editor shows what is inside.
                  open={!live}
                >
                  <summary
                    className={styles.sectionHeader}
                    data-block-id={heading.id}
                  >
                    {header}
                  </summary>
                  <div className={styles.section}>{grid}</div>
                </details>
              ) : (
                <div
                  key={heading?.id ?? "intro"}
                  className={styles.section}
                  data-section={words ?? ""}
                  data-screen={onlyScreens(cards)}
                >
                  {header && (
                    <div
                      className={styles.sectionHeader}
                      data-block-id={heading.id}
                    >
                      {header}
                    </div>
                  )}
                  {grid}
                </div>
              )
            })}
          </div>
        )}
      </div>
      {sticky && (
        <a
          className={styles.sticky}
          data-block-id={sticky.id}
          href={getBioHref(sticky) ?? undefined}
        >
          <BlockIcon name={sticky.icon_key} />
          <span>{sticky.title || sticky.subtitle}</span>
          <span aria-hidden="true" className={styles.arrow} />
        </a>
      )}
      {!still && (page.style.share || sharePhoto) && (
        <Optional>
          <ShareSheet
            title={page.display_name}
            // Shorter than /p/<slug>, so the squares of the code are larger.
            path={`/${page.slug ?? ""}`}
            photo={qr.photo}
            qr={qrStyle}
            contact={contact}
            apps={page.style.share_apps.map((app): ShareApp => {
              const { name, icon, href } = SHARE_APPS[app]
              const Icon = BIO_ICONS[icon]
              return {
                name,
                href,
                icon: (
                  <Icon aria-hidden="true" size={20} color="currentColor" />
                ),
              }
            })}
            italian={italian}
            classes={{
              dialog: styles.shareDialog,
              code: styles.shareCode,
              title: styles.shareTitle,
              address: styles.shareAddress,
              actions: styles.shareActions,
              main: styles.shareMain,
              button: styles.shareButton,
              apps: styles.shareApps,
              close: styles.shareClose,
            }}
          />
        </Optional>
      )}
    </main>
  )
}
