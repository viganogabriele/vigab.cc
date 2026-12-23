import Image from "next/image"
import type { CSSProperties } from "react"
import { eventOf, googleCalendarUrl } from "@/lib/bio-calendar"
import type { BioBlock } from "@/lib/schemas"
import { type BioItem, isAllowedImageUrl, isSafeHref } from "@/lib/validations"
import { lines } from "@/lib/widget-data"
import styles from "./bio-page-view.module.css"
import { Carousel } from "./carousel"
import { Compare } from "./compare"
import { PICTURE_SIZES } from "./pictures"

/** Links inside a card count as clicks of the card. */
const linkTo = (url: string | null, id: number) =>
  url && isSafeHref(url)
    ? { href: url, "data-block-id": id, rel: "noopener" }
    : null

/** Questions that open one at a time. */
export function Questions({ id, items }: { id: number; items: BioItem[] }) {
  return (
    <div className={styles.questions}>
      {items
        .filter(({ title }) => title)
        .map((item, index) => {
          const link = linkTo(item.url, id)
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: items have no id and never move here
            <details key={index} name={`faq-${id}`}>
              <summary>{item.title}</summary>
              <p>
                {item.text}
                {link && (
                  <>
                    {" "}
                    <a {...link}>{hostOf(link.href)}</a>
                  </>
                )}
              </p>
            </details>
          )
        })}
    </div>
  )
}

const hostOf = (href: string) =>
  URL.canParse(href) ? new URL(href).hostname.replace(/^www\./, "") : href

/** Pictures side by side, to swipe through. */
export function Gallery({ id, items }: { id: number; items: BioItem[] }) {
  const pictures = picturesOf(items)
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: scrolls with the arrow keys
    <ul className={styles.gallery} tabIndex={0}>
      {pictures.map((item, index) => {
        const link = linkTo(item.url, id)
        const picture = (
          <>
            <Image
              src={item.image_url ?? ""}
              alt={item.text || item.title}
              fill
              sizes="(min-width: 640px) 320px, 70vw"
            />
            {item.title && <span>{item.title}</span>}
          </>
        )
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: items have no id and never move here
          <li key={index}>{link ? <a {...link}>{picture}</a> : picture}</li>
        )
      })}
    </ul>
  )
}

/** The newest entries of a feed. */
export function Entries({
  id,
  items,
}: {
  id: number
  items: { title: string; url: string; date: string | null }[]
}) {
  return (
    <ul className={styles.entries}>
      {items.map(({ title, url, date }) => (
        <li key={url}>
          <a href={url} data-block-id={id} rel="noopener">
            <b>{title}</b>
            {date && <small>{date}</small>}
          </a>
        </li>
      ))}
    </ul>
  )
}

/** A price list, a menu or a program: a name, a dotted line and a word. */
export function Rows({ id, items }: { id: number; items: BioItem[] }) {
  return (
    <ul className={styles.rows}>
      {items
        .filter(({ title }) => title)
        .map((item, index) => {
          const link = linkTo(item.url, id)
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: items have no id and never move here
            <li key={index}>
              <span>
                {link ? <a {...link}>{item.title}</a> : <b>{item.title}</b>}
                {item.text && <small>{item.text}</small>}
              </span>
              {item.detail && (
                <>
                  <i aria-hidden="true" />
                  <span>{item.detail}</span>
                </>
              )}
            </li>
          )
        })}
    </ul>
  )
}

/** The date as a leaf of a calendar. */
export function DateLeaf({
  block,
  lang,
}: {
  block: Pick<BioBlock, "event_at" | "extra">
  lang: string
}) {
  if (!block.event_at) return null
  const date = new Date(block.event_at)
  const timeZone = block.extra?.time_zone ?? "UTC"
  const part = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(lang, { timeZone, ...options })
      .format(date)
      .replace(".", "")
  return (
    <time dateTime={date.toISOString()} className={styles.leaf}>
      <span>{part({ month: "short" })}</span>
      <b>{part({ day: "numeric" })}</b>
      <span>{part({ weekday: "short" })}</span>
    </time>
  )
}

/** When and where an event is, and the ways to remember it. */
export function EventDetails({
  block,
  lang,
  italian,
  href,
}: {
  block: Pick<
    BioBlock,
    "id" | "title" | "subtitle" | "content" | "event_at" | "extra"
  >
  lang: string
  italian: boolean
  /** Page of the event. */
  href: string | null
}) {
  const event = eventOf(block)
  if (!event) return null
  const timeZone = block.extra?.time_zone ?? "UTC"
  const time = new Intl.DateTimeFormat(lang, {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
  })
  const day = new Intl.DateTimeFormat(lang, {
    timeZone,
    day: "numeric",
    month: "short",
  })
  const hasEnd = !!block.extra?.ends_at
  const sameDay = day.format(event.starts) === day.format(event.ends)
  const when = hasEnd
    ? `${time.format(event.starts)} – ${sameDay ? "" : `${day.format(event.ends)}, `}${time.format(event.ends)}`
    : time.format(event.starts)
  const count = { "data-block-id": block.id }
  return (
    <div className={styles.event}>
      <p>{[when, event.location].filter(Boolean).join(", ")}</p>
      <div>
        {href && (
          <a {...count} href={href}>
            {italian ? "Dettagli" : "Details"}
          </a>
        )}
        <a {...count} href={`/bio-events/${block.id}`}>
          {italian ? "Aggiungi al calendario" : "Add to calendar"}
        </a>
        <a
          {...count}
          href={googleCalendarUrl(event)}
          target="_blank"
          rel="noopener noreferrer"
        >
          Google
        </a>
        {event.location && (
          <a
            {...count}
            href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(event.location)}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            {italian ? "Mappa" : "Map"}
          </a>
        )}
      </div>
    </div>
  )
}

/** The pictures of a card that this site can show. */
export const picturesOf = (items: readonly BioItem[]) =>
  items.filter(({ image_url }) => image_url && isAllowedImageUrl(image_url))

/** Fewer than this leave holes in the ring: they go round more than once. */
const RING = 6

/** Pictures on a ring in 3D, to turn. */
export function RingOfPictures({
  id,
  items,
  italian,
}: {
  id: number
  items: BioItem[]
  italian: boolean
}) {
  const pictures = picturesOf(items)
  if (!pictures.length) return null
  const rounds = Math.ceil(RING / pictures.length)
  const places = Array.from({ length: rounds }, () => pictures).flat()
  return (
    <Carousel
      count={places.length}
      className={styles.carousel}
      label={
        italian
          ? "Immagini da far girare con le frecce"
          : "Pictures, turn them with the arrow keys"
      }
    >
      <ul style={{ "--count": places.length } as CSSProperties}>
        {places.map((item, index) => {
          const again = index >= pictures.length
          const link = linkTo(item.url, id)
          const picture = (
            <>
              <Image
                src={item.image_url ?? ""}
                alt={again ? "" : item.text || item.title}
                fill
                sizes={PICTURE_SIZES.ring}
                draggable={false}
              />
              {item.title && <span>{item.title}</span>}
            </>
          )
          return (
            <li
              // biome-ignore lint/suspicious/noArrayIndexKey: items have no id and never move here
              key={index}
              aria-hidden={again || undefined}
              style={{ "--place": index } as CSSProperties}
            >
              {link ? (
                <a {...link} tabIndex={again ? -1 : undefined}>
                  {picture}
                </a>
              ) : (
                <div>{picture}</div>
              )}
            </li>
          )
        })}
      </ul>
    </Carousel>
  )
}

/** Two pictures of the same thing, before and after. */
export function BeforeAfter({
  items,
  italian,
}: {
  items: BioItem[]
  italian: boolean
}) {
  const [before, after] = picturesOf(items)
  if (!before || !after) return null
  const names = [
    before.title || (italian ? "Prima" : "Before"),
    after.title || (italian ? "Dopo" : "After"),
  ]
  return (
    <Compare
      label={
        italian ? "Quanto si vede di ognuna" : "How much of each one shows"
      }
      classes={{ root: styles.compare, line: styles.compareLine }}
    >
      {[after, before].map((item, index) => (
        <span
          key={index ? "before" : "after"}
          data-side={index ? "before" : "after"}
        >
          <Image
            src={item.image_url ?? ""}
            alt={item.text || names[1 - index]}
            fill
            sizes={PICTURE_SIZES.cover}
            draggable={false}
          />
          <small>{names[1 - index]}</small>
        </span>
      ))}
    </Compare>
  )
}

/** Phrases that run past in an endless line. */
export function Marquee({ text, back }: { text: string; back: boolean }) {
  const phrases = lines(text)
  // Few words still fill the widest card, so the line never shows its end.
  const long = phrases.join(" ").length + phrases.length * 4
  const times = Math.max(1, Math.ceil(90 / long))
  const seconds = Math.round(Math.max(14, (long * times) / 5))
  return (
    <div
      className={styles.marquee}
      data-back={back || undefined}
      style={{ "--lap": `${seconds}s` } as CSSProperties}
    >
      {[0, 1].map((copy) => (
        <ul key={copy} aria-hidden={copy === 1 || undefined}>
          {Array.from({ length: times }, () => phrases)
            .flat()
            .map((phrase, index) => (
              <li
                // biome-ignore lint/suspicious/noArrayIndexKey: phrases can repeat and never move
                key={index}
                aria-hidden={index >= phrases.length || undefined}
              >
                {phrase}
              </li>
            ))}
        </ul>
      ))}
    </div>
  )
}
