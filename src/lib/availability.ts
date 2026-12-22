import { windowState } from "./link-access"

/** When something is online. `null` means "right away" and "never ends". */
export type Availability = { from: Date | null; until: Date | null }

export const always: Availability = { from: null, until: null }

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

/** Whole days on the calendar, so 23:59 stays 23:59 when the clocks change. */
export function addDays(date: Date, days: number) {
  const next = new Date(date)
  next.setDate(next.getDate() + days)
  return next
}

function at(date: Date, hours: number, minutes: number) {
  const next = new Date(date)
  next.setHours(hours, minutes, 0, 0)
  return next
}

/** A date still ahead, or now. */
const notPast = (date: Date | null, now: Date) =>
  date && date > now ? date : now

/** Quick choices. They count from the start when that is still ahead. */
export const PRESETS = {
  hour: {
    label: "1 hour",
    apply: ({ from }: Availability, now: Date): Availability => ({
      from,
      until: new Date(+notPast(from, now) + HOUR),
    }),
  },
  tonight: {
    label: "Tonight",
    apply: ({ from }: Availability, now: Date): Availability => {
      const start = notPast(from, now)
      const end = at(start, 23, 59)
      return { from, until: end > start ? end : addDays(end, 1) }
    },
  },
  weekend: {
    label: "Weekend",
    apply: (_: Availability, now: Date): Availability => {
      // On a Sunday, the weekend is the one that is already running.
      const day = now.getDay()
      const saturday = at(addDays(now, day === 0 ? -1 : 6 - day), 0, 0)
      return { from: saturday, until: at(addDays(saturday, 1), 23, 59) }
    },
  },
  week: {
    label: "1 week",
    apply: ({ from }: Availability, now: Date): Availability => ({
      from,
      until: addDays(notPast(from, now), 7),
    }),
  },
} as const
export type PresetKey = keyof typeof PRESETS

/** Later by some days; something that already ended comes back from now. */
export function extend(value: Availability, days: number, now: Date) {
  return { ...value, until: addDays(notPast(value.until, now), days) }
}

export function turnOff({ from }: Availability, now: Date): Availability {
  return { from: from && from < now ? from : null, until: now }
}

export function availabilityProblem({ from, until }: Availability) {
  return from && until && until <= from
    ? "The end must come after the start."
    : null
}

const words = {
  link: { on: "Online", off: "Offline" },
  block: { on: "Visible", off: "Hidden" },
}
export type AvailabilityKind = keyof typeof words

const clock = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
})
const weekday = new Intl.DateTimeFormat("en-GB", {
  weekday: "short",
  day: "numeric",
  month: "short",
})
const dated = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
})

/** "today, 18:30", "Fri 26 Dec, 23:59" or "3 Jan 2028, 10:00". */
export function formatMoment(date: Date, now: Date) {
  const days = Math.round((+at(date, 0, 0) - +at(now, 0, 0)) / DAY)
  const day =
    days === 0
      ? "today"
      : days === 1
        ? "tomorrow"
        : days === -1
          ? "yesterday"
          : Math.abs(days) < 180
            ? weekday.format(date).replace(",", "")
            : dated.format(date)
  return `${day}, ${clock.format(date)}`
}

/** "3 days", "5 hours" or "12 minutes"; never more precise than useful. */
export function formatDistance(ms: number) {
  const [value, unit] =
    ms >= 2 * DAY
      ? [ms / DAY, "day"]
      : ms >= HOUR
        ? [ms / HOUR, "hour"]
        : [ms / MINUTE, "minute"]
  // A week chosen a moment ago is still "7 days", not 6.
  const rounded = Math.floor(value + 0.02)
  if (rounded < 1) return "less than a minute"
  return `${rounded} ${unit}${rounded === 1 ? "" : "s"}`
}

/** The state in one sentence, and what follows from it. */
export function describeAvailability(
  value: Availability,
  now: Date,
  kind: AvailabilityKind = "link"
) {
  const { from, until } = value
  const { on, off } = words[kind]
  const state = windowState(from, until, now)
  if (state === "expired" && until)
    return {
      state,
      title: `${off} since ${formatMoment(until, now)}`,
      detail: `Ended ${formatDistance(+now - +until)} ago`,
      short: off,
    }
  if (state === "scheduled" && from)
    return {
      state,
      title: `${on} from ${formatMoment(from, now)}`,
      detail: until
        ? `Then until ${formatMoment(until, now)}`
        : `Starts in ${formatDistance(+from - +now)}`,
      short: `From ${formatMoment(from, now)}`,
    }
  if (until)
    return {
      state,
      title: `${on} until ${formatMoment(until, now)}`,
      detail: `${formatDistance(+until - +now)} left`,
      short: `${formatDistance(+until - +now)} left`,
    }
  return {
    state,
    title: `Always ${on.toLowerCase()}`,
    detail: "No end date",
    short: on,
  }
}
