import { addDays } from "./availability"

/** Minutes in each unit; the days of longer ones are counted on the calendar. */
const units: [RegExp, number][] = [
  [/^(m|min|mins|minutes?|minut[oi])$/, 1],
  [/^(h|hrs?|hours?|or[ae])$/, 60],
  [/^(d|days?|g|giorn[oi])$/, 1440],
  [/^(w|wks?|weeks?|settiman[ae])$/, 10_080],
]
const months = [
  ["jan", "january", "gen", "gennaio"],
  ["feb", "february", "febbraio"],
  ["mar", "march", "marzo"],
  ["apr", "april", "aprile"],
  ["may", "mag", "maggio"],
  ["jun", "june", "giu", "giugno"],
  ["jul", "july", "lug", "luglio"],
  ["aug", "august", "ago", "agosto"],
  ["sep", "sept", "september", "set", "settembre"],
  ["oct", "october", "ott", "ottobre"],
  ["nov", "november", "novembre"],
  ["dec", "december", "dic", "dicembre"],
]
const weekdays = [
  ["sun", "sunday", "dom", "domenica"],
  ["mon", "monday", "lun", "lunedì", "lunedi"],
  ["tue", "tues", "tuesday", "mar", "martedì", "martedi"],
  ["wed", "weds", "wednesday", "mer", "mercoledì", "mercoledi"],
  ["thu", "thur", "thurs", "thursday", "gio", "giovedì", "giovedi"],
  ["fri", "friday", "ven", "venerdì", "venerdi"],
  ["sat", "saturday", "sab", "sabato"],
]
const find = (names: string[][], word: string) =>
  names.findIndex((list) =>
    list.some(
      (name) => name === word || (word.length >= 3 && name.startsWith(word))
    )
  )

/** "18:30", "18.30", "6pm" and, next to a date, a lone hour. */
export function parseTime(text: string): [number, number] | null {
  const match = text
    .trim()
    .toLowerCase()
    .match(/^(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?$/)
  if (!match) return null
  const [, h, m, half] = match
  let hours = Number(h)
  const minutes = Number(m ?? 0)
  if (half) {
    if (hours < 1 || hours > 12) return null
    hours = (hours % 12) + (half === "pm" ? 12 : 0)
  }
  return hours < 24 && minutes < 60 ? [hours, minutes] : null
}

function parseDuration(text: string, base: Date) {
  const parts = [...text.matchAll(/(\d+(?:[.,]\d+)?)\s*([a-z]+)/g)]
  if (!parts.length) return null
  // Everything typed must be part of the duration: "3 days ago" is not one.
  if (text.replace(/(\d+(?:[.,]\d+)?)\s*([a-z]+)|and|\s/g, "")) return null
  let minutes = 0
  let days = 0
  for (const [, amount, unit] of parts) {
    const size = units.find(([pattern]) => pattern.test(unit))?.[1]
    if (!size) return null
    const value = Number(amount.replace(",", "."))
    if (size >= 1440 && Number.isInteger(value)) days += (value * size) / 1440
    else minutes += value * size
  }
  if (days + minutes / 1440 > 36_500) return null
  const end = addDays(base, days)
  return new Date(+end + Math.round(minutes) * 60_000)
}

/**
 * The moment someone typed: a duration ("3 days", "1h 30m"), a time ("18:30"),
 * a day ("fri 18:00", "tomorrow") or a date ("26/12", "26 Dec 2026, 23:59").
 * Durations count from `base`. `null` when it is none of these.
 */
export function parseWhen(
  raw: string,
  {
    now,
    base = now,
    defaultTime = "00:00",
  }: { now: Date; base?: Date; defaultTime?: string }
): Date | null {
  const text = raw.trim().toLowerCase().replace(/\s+/g, " ")
  if (!text) return null
  const duration = parseDuration(text.replace(/^(\+|in |for )\s*/, ""), base)
  if (duration) return duration

  const fallback = parseTime(defaultTime) ?? [0, 0]
  const on = (day: Date, time: [number, number]) => {
    const date = new Date(day)
    date.setHours(time[0], time[1], 0, 0)
    return date
  }

  // A time alone means the next time the clock shows it. A lone number could
  // still become anything, so it needs minutes or am/pm.
  const alone = /[:.]|am$|pm$/.test(text) ? parseTime(text) : null
  if (alone) {
    const today = on(now, alone)
    return today > now ? today : addDays(today, 1)
  }

  const splitTime = (rest: string) => {
    const trimmed = rest.replace(/,\s*$/, "").trim()
    if (!trimmed) return fallback
    const typed = trimmed
      .replace(/^(?:,\s*)?(?:(?:at|alle|ore)\b|t(?=\d))\s*/, "")
      .replace(/^,\s*/, "")
      .trim()
    return typed ? parseTime(typed) : null
  }

  const word = text.match(/^([a-zà-ù]+)(.*)$/)
  if (word) {
    const [, name, rest] = word
    const time = splitTime(rest)
    if (!time) return null
    if (name === "now") return rest ? null : now
    if (name === "today" || name === "oggi") return on(now, time)
    if (name === "tonight" || name === "stasera")
      return on(now, rest.replace(/,\s*$/, "").trim() ? time : [23, 59])
    if (name === "tomorrow" || name === "domani")
      return on(addDays(now, 1), time)
    const day = name.length >= 3 ? find(weekdays, name) : -1
    if (day < 0) return null
    const date = on(addDays(now, (day - now.getDay() + 7) % 7), time)
    return date > now ? date : addDays(date, 7)
  }

  const iso = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(.*)$/)
  // Day first, as it is shown everywhere else in the dashboard.
  const numeric = text.match(
    /^(\d{1,2})[/-](\d{1,2})(?:[/-](\d{4}|\d{2}(?!\d)))?(.*)$/
  )
  const written = text.match(/^(\d{1,2}) ([a-z]{3,})\.?,?(?: (\d{4}))?(.*)$/)
  const [day, month, year, rest] = iso
    ? [iso[3], Number(iso[2]) - 1, iso[1], iso[4]]
    : numeric
      ? [numeric[1], Number(numeric[2]) - 1, numeric[3], numeric[4]]
      : written
        ? [written[1], find(months, written[2]), written[3], written[4]]
        : [null, -1, undefined, ""]
  const time = splitTime(rest)
  if (day === null || month < 0 || month > 11 || !time) return null
  const make = (y: number) => {
    const date = new Date(y, month, Number(day))
    // 31/02 would silently become a day in March.
    return date.getMonth() === month && date.getDate() === Number(day)
      ? on(date, time)
      : null
  }
  if (year) return make(Number(year.length === 2 ? `20${year}` : year))
  const date = make(now.getFullYear())
  // Without a year, a day already gone means the next one.
  return date && +date < +addDays(now, -1) ? make(now.getFullYear() + 1) : date
}
