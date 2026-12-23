import type { Device, System } from "./click-dimensions"
import type { LinkTarget, LinkVariant } from "./validations"

/** Values of our own `?src=` marker: where a click on a short link comes from. */
export const CLICK_SOURCES = ["bio", "qr"] as const
export type ClickSource = (typeof CLICK_SOURCES)[number]

export function clickSource(params: URLSearchParams): ClickSource | null {
  const src = params.get("src")
  return CLICK_SOURCES.find((source) => source === src) ?? null
}

/** What a rule can ask about a visitor. Nothing of it is stored. */
export interface Visitor {
  country: string
  device: Device
  system?: System | null
  /** Languages of the browser, best first. */
  languages?: readonly string[]
  /** `?src=`, `utm_source`, the QR code, the referring host. */
  sources?: readonly string[]
  now?: Date
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]

/** Day of the week and "HH:MM" on the clocks of a time zone. */
function localTime(at: Date, timeZone = "UTC") {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(at)
      .map(({ type, value }) => [type, value])
  )
  return {
    day: WEEKDAYS.indexOf(parts.weekday),
    time: `${parts.hour}:${parts.minute}`,
  }
}

/** Whether the days and hours of a rule include this moment. */
function inSchedule({ days, hours, time_zone }: LinkTarget, now: Date) {
  if (!days?.length && !hours) return true
  const { day, time } = localTime(now, time_zone)
  const on = (value: number) => !days?.length || days.includes(value)
  if (!hours) return on(day)
  const { from, to } = hours
  if (from < to) return on(day) && time >= from && time < to
  // Past midnight, the hours belong to the day on which they started.
  return time >= from ? on(day) : time < to && on((day + 6) % 7)
}

const some = <T>(
  wanted: readonly T[] | undefined,
  has: (value: T) => boolean
) => !wanted?.length || wanted.some(has)

export function matchesTarget(target: LinkTarget, visitor: Visitor): boolean {
  const now = visitor.now ?? new Date()
  return (
    some(target.countries, (country) => country === visitor.country) &&
    some(target.devices, (device) => device === visitor.device) &&
    some(target.systems, (system) => system === visitor.system) &&
    // Only the first language: most browsers also list English.
    some(target.languages, (language) => language === visitor.languages?.[0]) &&
    some(target.sources, (source) =>
      Boolean(
        visitor.sources?.some(
          (from) => from === source || from.endsWith(`.${source}`)
        )
      )
    ) &&
    (!target.from || now >= new Date(target.from)) &&
    (!target.until || now < new Date(target.until)) &&
    inSchedule(target, now)
  )
}

export interface Destinations {
  originalUrl: string
  targets?: readonly LinkTarget[]
  variants?: readonly LinkVariant[]
}

/**
 * Destination for a visitor: the first rule that matches, else one of the
 * variants, else the normal one. `draw`, from 0 to 1, chooses the variant: the
 * same number always gives the same one.
 */
export function chooseDestination(
  link: Destinations,
  visitor: Visitor,
  draw: number
): { url: string; variant: string | null; rule: number | null } {
  const rule = link.targets?.findIndex((target) =>
    matchesTarget(target, visitor)
  )
  if (link.targets && rule !== undefined && rule >= 0)
    return { url: link.targets[rule].url, variant: null, rule }
  const variants = link.variants ?? []
  let rest = draw * variants.reduce((total, { weight }) => total + weight, 0)
  for (const { name, url, weight } of variants) {
    rest -= weight
    if (rest < 0) return { url, variant: name, rule: null }
  }
  const last = variants.at(-1)
  return {
    url: last?.url ?? link.originalUrl,
    variant: last?.name ?? null,
    rule: null,
  }
}

/** Like `chooseDestination`, for links without variants. */
export function pickDestination(link: Destinations, visitor: Visitor): string {
  return chooseDestination(link, visitor, 0).url
}

/** Names a QR code printed in one place: `?src=qr&q=poster`. */
export const QR_KEY = /^[a-z\d][a-z\d-]{0,39}$/

export function qrKey(params: URLSearchParams): string | null {
  const key = params.get("q")
  return clickSource(params) === "qr" && key && QR_KEY.test(key) ? key : null
}

/** What a rule about sources can match: marks in the address and the referrer. */
export function visitorSources(
  params: URLSearchParams,
  referrer: string
): string[] {
  return [params.get("src"), params.get("utm_source"), qrKey(params), referrer]
    .filter((source) => source !== null)
    .map((source) => source.trim().toLowerCase())
}

/** Parameter that tells the destination which link and variant brought someone. */
export const CONVERSION_PARAM = "vgb"

export function conversionRef(code: string, variant: string | null) {
  return variant ? `${code}~${variant}` : code
}

export function parseConversionRef(ref: string) {
  const [code, ...variant] = ref.split("~")
  return { code, variant: variant.join("~") }
}

/**
 * Forward the query string of a short URL to its destination, except for our
 * own `src` marker. A forwarded parameter replaces the one with the same name.
 */
export function forwardQuery(
  destination: string,
  params: URLSearchParams
): string {
  const url = new URL(destination)
  const extra = new URLSearchParams(params)
  if (qrKey(extra)) extra.delete("q")
  if (clickSource(extra)) extra.delete("src")
  const names = [...new Set(extra.keys())]
  if (!names.length) return url.href

  if (names.some((name) => url.searchParams.has(name)))
    for (const name of names) url.searchParams.delete(name)
  // Appending keeps the exact encoding of the existing query.
  url.search = [url.search.slice(1), extra.toString()].filter(Boolean).join("&")
  return url.href
}

export const UTM_FIELDS = [
  "source",
  "medium",
  "campaign",
  "term",
  "content",
] as const
export type UtmField = (typeof UTM_FIELDS)[number]

/** The utm_* values of a URL, or null while it is not a valid HTTP URL. */
export function readUtm(raw: string): Record<UtmField, string> | null {
  if (!/^https?:\/\//i.test(raw) || !URL.canParse(raw)) return null
  const { searchParams } = new URL(raw)
  return Object.fromEntries(
    UTM_FIELDS.map((field) => [field, searchParams.get(`utm_${field}`) ?? ""])
  ) as Record<UtmField, string>
}

export function writeUtm(raw: string, field: UtmField, value: string): string {
  const url = new URL(raw)
  if (value) url.searchParams.set(`utm_${field}`, value)
  else url.searchParams.delete(`utm_${field}`)
  return url.href
}
