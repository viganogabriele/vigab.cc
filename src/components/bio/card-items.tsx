import Image from "next/image"
import { eventOf, googleCalendarUrl } from "@/lib/bio-calendar"
import type { BioBlock } from "@/lib/schemas"
import { type BioItem, isAllowedImageUrl, isSafeHref } from "@/lib/validations"
import styles from "./bio-page-view.module.css"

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
  const pictures = items.filter(
    ({ image_url }) => image_url && isAllowedImageUrl(image_url)
  )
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
      <p>{[when, event.location].filter(Boolean).join(" · ")}</p>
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
