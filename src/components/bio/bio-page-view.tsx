import Image from "next/image"
import { type CSSProperties, useId } from "react"
import { parseEmbed } from "@/lib/bio-embeds"
import type { BioIconKey } from "@/lib/bio-icon-keys"
import { BIO_ICONS } from "@/lib/bio-icons"
import type { BioLiveData } from "@/lib/bio-live"
import { repositoryPath } from "@/lib/repository"
import type { BioBlock, BioPage } from "@/lib/schemas"
import { isAllowedImageUrl } from "@/lib/validations"
import { entries } from "@/lib/widget-data"
import styles from "./bio-page-view.module.css"
import {
  type BioScreen,
  BRAND_COLORS,
  bentoRows,
  cardVariants,
  getAccentTextColor,
  getBioHref,
  resolveBioLook,
  splitBioSections,
} from "./bio-presentation"
import { EmbedArt, RepositoryArt } from "./card-art"
import { CardObject } from "./card-object"
import { Contributions } from "./contributions"
// The client components get their class names from here: importing the
// stylesheet would send the whole list of names to the browser as a script.
import { CopyCard } from "./copy-card"
import { Countdown } from "./countdown"
import { EmbedCard } from "./embed-card"
import { Location } from "./location"
import { Scene } from "./scene"
import { ShareButton } from "./share-button"
import { Stats, Tech, Terminal } from "./widgets"

type Profile = Pick<
  BioPage,
  | "display_name"
  | "bio"
  | "badge_text"
  | "avatar_url"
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
> & { updated_at?: Date }

export type BioPageViewProps = {
  page: Profile
  blocks: readonly Block[]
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
} as const satisfies Record<string, BioIconKey>

function SocialLinks({
  blocks,
  iconsOnly,
}: {
  blocks: readonly Block[]
  iconsOnly: boolean
}) {
  const links = blocks.flatMap((block) => {
    const href = getBioHref(block)
    if (!href) return []

    const label = block.title || block.subtitle || block.icon_key || href
    // Without an icon there would be nothing left to see.
    const hideLabel =
      iconsOnly && !!block.icon_key && Object.hasOwn(BIO_ICONS, block.icon_key)

    return (
      <li key={block.id}>
        <a
          className={styles.socialLink}
          data-block-id={block.id}
          data-icon-only={hideLabel}
          href={href}
          style={brandColor(block.icon_key)}
          title={hideLabel ? label : undefined}
        >
          <BlockIcon name={block.icon_key} />
          <span className={hideLabel ? styles.hidden : undefined}>{label}</span>
        </a>
      </li>
    )
  })

  return links.length > 0 ? <ul className={styles.socials}>{links}</ul> : null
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
  const item = live?.[block.id]?.item
  if (live && !item) return null
  const label = block.title || (italian ? "Ultimo contenuto" : "Latest post")
  if (!item) return { ...block, title: label }
  const date = item.published && shortDate(item.published, lang, italian)
  return {
    ...block,
    title: item.title,
    subtitle: [label, block.subtitle, date].filter(Boolean).join(" · "),
    direct_url: item.url,
  }
}

function BioCard({
  preview,
  live,
  block,
  italian,
  lang,
  index,
  layout,
  pageCards,
  screen,
}: {
  live?: BioLiveData[number]
  preview: boolean
  block: Block
  italian: boolean
  lang: string
  index: number
  layout: BioPage["layout_mode"]
  /** The card style of the page. */
  pageCards: string
  /** Set when other screens show this card differently, or not at all. */
  screen?: BioScreen
}) {
  const embed =
    block.block_type === "embed" ? parseEmbed(block.direct_url) : null
  const href = ["link", "image", "countdown", "feed", "experience"].includes(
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
  const picture =
    (block.block_type === "link" || embed) &&
    block.image_url &&
    isAllowedImageUrl(block.image_url)
      ? block.image_url
      : null
  // A thin strip has room for an icon and a line of words.
  const thin = block.bento_size.endsWith("x0")
  const wanted = block.look?.object ?? "auto"
  const object =
    !thin && wanted !== "auto" && (block.block_type === "link" || embed)
      ? wanted
      : null
  // A picture fills a card of the grid. A row of the list has room for a small
  // one, where the icon would be.
  const isImage =
    block.block_type === "image" ||
    (!!picture && !object && !thin && layout === "bento")
  const thumbnail = !object && !isImage ? picture : null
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
          : ["experience", "countdown", "copy", "text"].includes(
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
    "data-screen": screen,
    "data-effect":
      block.look && block.look.effect !== "auto"
        ? block.look.effect
        : undefined,
    "data-cover": (isImage && !!picture) || undefined,
  }
  const isCountdown = block.block_type === "countdown"
  const title =
    block.title ||
    embed?.provider ||
    (block.block_type !== "image" && !isCountdown && !block.subtitle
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
        <Stats rows={rows} italian={italian} />
      </div>
    )
  }
  if (block.block_type === "terminal")
    return (
      <div {...attributes}>
        <Terminal text={text} />
      </div>
    )
  if (block.block_type === "tech")
    return (
      <div {...attributes}>
        <Tech text={text} />
      </div>
    )
  if (block.block_type === "activity")
    return (
      <div {...attributes}>
        <div>
          <strong>{block.title || text}</strong>
          {live?.releases?.map((r) => (
            <p key={r.name}>
              {r.name} · {shortDate(r.date, lang, italian)}
            </p>
          ))}
        </div>
      </div>
    )
  if (block.block_type === "location")
    return (
      <div {...attributes}>
        <Location
          city={block.title ?? ""}
          coords={block.subtitle ?? ""}
          zone={block.content ?? ""}
        />
      </div>
    )
  if (block.block_type === "contributions")
    return (
      <div {...attributes}>
        {preview && <small>{italian ? "Esempio" : "Example"}</small>}
        <Contributions
          days={preview ? sampleContributions : live?.contributions}
          login={block.title ?? ""}
          italian={italian}
          sky={block.subtitle === "skyline"}
          full={["4x1", "2x2"].includes(block.bento_size)}
        />
      </div>
    )
  const repository = live?.repository
  const isCopy = block.block_type === "copy"
  const isLink = block.block_type === "link" || block.block_type === "feed"
  const body = (
    <>
      {isImage && (picture ?? block.image_url) && (
        <Image
          className={styles.cover}
          src={picture ?? block.image_url ?? ""}
          alt={block.image_alt ?? ""}
          fill
          sizes="(min-width: 640px) 640px, 100vw"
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
      {(icon || block.is_featured || thumbnail) && (
        <div className={styles.meta}>
          {thumbnail ? (
            <span className={styles.thumbnail}>
              <Image
                src={thumbnail}
                alt={block.image_alt ?? ""}
                fill
                sizes="96px"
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
              {repository.language && ` · ${repository.language}`}
            </p>
          )}
        </div>
      )}
      {block.period && <span className={styles.period}>{block.period}</span>}
      {isCountdown && block.event_at && (
        <Countdown
          until={block.event_at}
          done={block.content || (italian ? "Ci siamo!" : "It’s time!")}
          italian={italian}
          classes={{ timer: styles.countdown, done: styles.countdownDone }}
        />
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
      return true
    case "link":
    case "feed":
      return getBioHref(block) !== null
    case "countdown":
      return !!block.event_at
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
function onlyScreen(cards: readonly Block[]) {
  const show = cards[0]?.look?.show
  return show && show !== "all" && cards.every((b) => b.look?.show === show)
    ? show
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
])

export function BioPageView({
  page,
  blocks,
  live,
  side,
  still,
}: BioPageViewProps) {
  const italian = page.lang.startsWith("it")
  // The page already came in the language of the device.
  const otherLang = page.style.language === "auto" ? null : page.other_lang
  const look = resolveBioLook(page, side)
  const photo =
    page.avatar_url && isAllowedImageUrl(page.avatar_url)
      ? page.avatar_url
      : null
  // Without a photo, the big name carries the page instead.
  const header =
    look.attributes["data-header"] === "hero" && !photo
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
  const ordered = [...blocks].sort((a, b) => a.position - b.position)
  const socials = ordered.filter((block) => block.block_type === "social")
  const cards = ordered
    .map((block) =>
      block.block_type === "feed"
        ? feedCard(block, live, page.lang, italian)
        : block
    )
    .filter((block) => block !== null)
    .filter(isCard)
  const pageCards = look.attributes["data-cards"]
  const order = new Map(cards.map((block, index) => [block.id, index]))
  const sections = splitBioSections(cards)
  // A compact page shares the height of the window among its rows.
  const rows = sections.reduce((sum, { cards }) => sum + bentoRows(cards), 0)

  return (
    <main
      className={styles.page}
      data-bio-theme={look.name}
      lang={page.lang}
      style={{ ...look.vars, "--icon-ink": `url(#${inkId})` } as CSSProperties}
      {...look.attributes}
      data-header={header}
      data-background={background}
      data-still={still}
    >
      {(pageCards === "clear" ||
        cards.some(
          (block) =>
            block.look?.cards === "clear" ||
            block.look?.phone?.cards === "clear"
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
        <div className={styles.backdrop} aria-hidden="true">
          {background === "photo" && photo && (
            <Image src={photo} alt="" fill sizes="128px" />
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
        <header
          className={styles.profile}
          data-block-id="profile"
          style={{ "--longest-word": longestWord } as CSSProperties}
        >
          {photo &&
            (header === "hero" || header === "frame" ? (
              <div className={styles[header]}>
                <Image
                  src={photo}
                  alt={page.avatar_alt}
                  priority
                  fill
                  sizes="(min-width: 640px) 480px, 100vw"
                />
              </div>
            ) : (
              <Image
                className={styles.avatar}
                src={photo}
                alt={page.avatar_alt}
                priority
                width={136}
                height={136}
              />
            ))}
          {page.badge_text && <p className={styles.badge}>{page.badge_text}</p>}
          <h1 className={styles.name}>
            {header === "frame" && nameWords.length > 1 ? (
              <>
                {nameWords[0]} <span>{nameWords.slice(1).join(" ")}</span>
              </>
            ) : (
              page.display_name
            )}
          </h1>
          {page.bio && <p className={styles.bio}>{page.bio}</p>}
          <SocialLinks
            blocks={socials}
            iconsOnly={page.style.socials === "icons"}
          />
          {(page.vcard || page.style.share || otherLang) && (
            <div className={styles.actions}>
              {page.vcard && (
                <a
                  className={styles.socialLink}
                  href={`/contact.vcf${page.slug ? `?page=${page.slug}` : ""}`}
                >
                  {italian ? "Salva contatto" : "Save contact"}
                </a>
              )}
              {page.style.share && (
                <ShareButton
                  title={page.display_name}
                  italian={italian}
                  classes={{
                    button: styles.socialLink,
                    dialog: styles.shareDialog,
                    qr: styles.qr,
                    actions: styles.actions,
                  }}
                />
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
          <div className={styles.sections}>
            {sections.map(({ heading, cards }) => (
              <div
                key={heading?.id ?? "intro"}
                className={styles.section}
                data-screen={onlyScreen(cards)}
              >
                {heading && (heading.title || heading.subtitle) && (
                  <div
                    className={styles.sectionHeader}
                    data-block-id={heading.id}
                  >
                    <h2>{heading.title || heading.subtitle}</h2>
                    {heading.title && heading.subtitle && (
                      <p>{heading.subtitle}</p>
                    )}
                  </div>
                )}
                {cards.length > 0 && (
                  <div className={styles.cards}>
                    {cards.flatMap((card) =>
                      cardVariants(card).map(({ screen, block }) => (
                        <BioCard
                          preview={!live}
                          italian={italian}
                          lang={page.lang}
                          key={`${block.id}-${screen ?? "all"}`}
                          live={live?.[block.id]}
                          block={block}
                          screen={screen}
                          index={order.get(block.id) ?? 0}
                          layout={page.layout_mode}
                          pageCards={pageCards}
                        />
                      ))
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </main>
  )
}
