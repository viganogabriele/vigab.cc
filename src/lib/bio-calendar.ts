import type { BioBlock } from "./schemas"

/** Without an end, an event is shown as lasting this long. */
const HOUR = 3_600_000

export type BioEvent = {
  title: string
  starts: Date
  ends: Date
  location: string
  details: string
}

export function eventOf(
  block: Pick<BioBlock, "title" | "subtitle" | "content" | "event_at" | "extra">
): BioEvent | null {
  if (!block.event_at) return null
  const starts = new Date(block.event_at)
  const end = block.extra?.ends_at && new Date(block.extra.ends_at)
  return {
    title: block.title || block.subtitle || "Event",
    starts,
    ends: end && end > starts ? end : new Date(+starts + HOUR),
    location: block.extra?.location ?? "",
    details: [block.title && block.subtitle, block.content]
      .filter(Boolean)
      .join("\n\n"),
  }
}

/** 20270318T170000Z */
const stamp = (date: Date) =>
  `${date.toISOString().slice(0, 19).replace(/[-:]/g, "")}Z`

const escapeText = (text: string) =>
  text
    .replace(/[\\;,]/g, "\\$&")
    .replace(/\r\n?|\n/g, "\\n")
    .replace(/\p{Cc}/gu, "")

const utf8Encoder = new TextEncoder()

/** Lines hold at most 75 bytes; the next one starts with a space. */
function fold(line: string) {
  const parts: string[] = []
  let part = ""
  let size = 0
  for (const char of line) {
    const bytes = utf8Encoder.encode(char).length
    if (size + bytes > 73) {
      parts.push(part)
      part = ""
      size = 0
    }
    part += char
    size += bytes
  }
  return [...parts, part].join("\r\n ")
}

/** The event as a file that every calendar opens. */
export function buildIcs(
  event: BioEvent,
  { id, url, now = new Date() }: { id: string; url: string; now?: Date }
): string {
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//vigab//bio//EN",
    "BEGIN:VEVENT",
    `UID:${id}`,
    `DTSTAMP:${stamp(now)}`,
    `DTSTART:${stamp(event.starts)}`,
    `DTEND:${stamp(event.ends)}`,
    `SUMMARY:${escapeText(event.title)}`,
    ...(event.location ? [`LOCATION:${escapeText(event.location)}`] : []),
    ...(event.details ? [`DESCRIPTION:${escapeText(event.details)}`] : []),
    `URL:${url}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ]
    .map((line) => `${fold(line)}\r\n`)
    .join("")
}

export function googleCalendarUrl(event: BioEvent): string {
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: event.title,
    dates: `${stamp(event.starts)}/${stamp(event.ends)}`,
    ...(event.location && { location: event.location }),
    ...(event.details && { details: event.details.slice(0, 800) }),
  })
  return `https://calendar.google.com/calendar/render?${params}`
}
