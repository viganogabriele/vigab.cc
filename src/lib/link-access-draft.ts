import { type Availability, availabilityProblem } from "./availability"
import type { UrlRecord } from "./schemas"
import {
  isSafeHttpUrl,
  type LinkNotice,
  type LinkSettingsInput,
  type LinkTarget,
  type LinkVariant,
  linkTargetSchema,
  linkVariantSchema,
  MIN_PASSWORD_LENGTH,
} from "./validations"

/** One rule in the form. Lists are what was typed, e.g. "IT, CH". */
export type TargetDraft = {
  key: string
  countries: string
  devices: LinkTarget["devices"]
  systems: NonNullable<LinkTarget["systems"]>
  languages: string
  sources: string
  days: number[]
  /** "HH:MM"; both or none. */
  hoursFrom: string
  hoursTo: string
  from: Date | null
  until: Date | null
  /** Zone of the days and hours. */
  timeZone: string
  url: string
}

export type VariantDraft = {
  key: string
  name: string
  url: string
  weight: string
}

/** Dates and hours are typed on the clock of this device. */
const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone

export const newTarget = (): TargetDraft => ({
  key: crypto.randomUUID(),
  countries: "",
  devices: [],
  systems: [],
  languages: "",
  sources: "",
  days: [],
  hoursFrom: "",
  hoursTo: "",
  from: null,
  until: null,
  timeZone: deviceZone(),
  url: "",
})

export const NO_NOTICE: LinkNotice = {
  title: "",
  text: "",
  button: "",
  color: null,
  image: null,
  confirm: true,
}

/** Form state of the link settings. */
export type LinkSettingsDraft = {
  availability: Availability
  /** Turned off here: the server uses its own clock, so it is off at once. */
  off: boolean
  fallbackUrl: string
  maxClicks: string
  password: string
  removePassword: boolean
  ogTitle: string
  ogDescription: string
  ogImage: string
  targets: TargetDraft[]
  variants: VariantDraft[]
  /** Null without a page before the redirect. */
  notice: LinkNotice | null
  backupUrl: string
  project: string
  notes: string
  trackConversions: boolean
}

export function toLocalInput(date: Date | null): string {
  if (!date) return ""
  const local = new Date(+date - date.getTimezoneOffset() * 60_000)
  return local.toISOString().slice(0, 16)
}

export function accessDraft(link?: UrlRecord): LinkSettingsDraft {
  return {
    availability: {
      from: link?.active_from ?? null,
      until: link?.expires_at ?? null,
    },
    off: false,
    fallbackUrl: link?.fallback_url ?? "",
    maxClicks: link?.max_clicks?.toString() ?? "",
    password: "",
    removePassword: false,
    ogTitle: link?.og_title ?? "",
    ogDescription: link?.og_description ?? "",
    ogImage: link?.og_image ?? "",
    targets: (link?.targets ?? []).map((target, index) => ({
      key: String(index),
      countries: target.countries.join(", "),
      devices: target.devices,
      systems: target.systems ?? [],
      languages: (target.languages ?? []).join(", "),
      sources: (target.sources ?? []).join(", "),
      days: target.days ?? [],
      hoursFrom: target.hours?.from ?? "",
      hoursTo: target.hours?.to ?? "",
      from: target.from ? new Date(target.from) : null,
      until: target.until ? new Date(target.until) : null,
      timeZone:
        target.time_zone ??
        (target.days?.length || target.hours ? "UTC" : deviceZone()),
      url: target.url,
    })),
    variants: (link?.variants ?? []).map(({ name, url, weight }, index) => ({
      key: String(index),
      name,
      url,
      weight: String(weight),
    })),
    notice: link?.notice ?? null,
    backupUrl: link?.backup_url ?? "",
    project: link?.project ?? "",
    notes: link?.notes ?? "",
    trackConversions: link?.track_conversions ?? false,
  }
}

const listOf = (typed: string) => typed.split(/[\s,;]+/).filter(Boolean)

/** A rule as it is sent; conditions nobody set are left out. */
export function toTarget(draft: TargetDraft): LinkTarget {
  const languages = listOf(draft.languages.toLowerCase())
  const sources = listOf(draft.sources.toLowerCase())
  const { hoursFrom: from, hoursTo: to } = draft
  return {
    countries: listOf(draft.countries.toUpperCase()),
    devices: draft.devices,
    ...(draft.systems.length && { systems: draft.systems }),
    ...(languages.length && { languages }),
    ...(sources.length && { sources }),
    ...(draft.days.length && { days: draft.days }),
    ...((from || to) && { hours: { from, to } }),
    ...((from || to || draft.days.length) && { time_zone: draft.timeZone }),
    ...(draft.from && { from: draft.from.toISOString() }),
    ...(draft.until && { until: draft.until.toISOString() }),
    url: draft.url.trim(),
  }
}

/** What is missing in a rule before it can be saved. */
export function targetProblem(draft: TargetDraft): string | null {
  const target = toTarget(draft)
  if (target.hours && !(target.hours.from && target.hours.to))
    return "Enter both hours, or neither."
  const complete = isSafeHttpUrl(target.url)
  const result = linkTargetSchema.safeParse({
    ...target,
    // Conditions come first: they are above the destination.
    url: complete ? target.url : "https://example.com",
  })
  if (!result.success) return result.error.issues[0].message
  return complete ? null : "Enter where these visitors go."
}

export const toVariant = ({
  name,
  url,
  weight,
}: VariantDraft): LinkVariant => ({
  name: name.trim(),
  url: url.trim(),
  weight: Number(weight),
})

/** What is wrong with the split between destinations, if anything. */
export function variantsProblem(drafts: VariantDraft[]): string | null {
  if (drafts.length === 1) return "Add at least two destinations to split."
  const variants = drafts.map(toVariant)
  for (const variant of variants) {
    if (!isSafeHttpUrl(variant.url))
      return "Every variant needs a full web address."
    const result = linkVariantSchema.safeParse(variant)
    if (!result.success)
      return result.error.issues[0].path[0] === "weight"
        ? "The share of a variant is a whole number from 1 to 100."
        : result.error.issues[0].message
  }
  return new Set(variants.map(({ name }) => name.toLowerCase())).size ===
    variants.length
    ? null
    : "Every variant needs its own name."
}

const sameDate = (a: Date | null, b: Date | null) =>
  a?.getTime() === b?.getTime()

/** What keeps these settings from being saved, in words for whoever typed. */
export function accessProblem(draft: LinkSettingsDraft): string | null {
  const clicks = draft.maxClicks.trim()
  if (!draft.off && availabilityProblem(draft.availability))
    return availabilityProblem(draft.availability)
  if (clicks && !(Number.isInteger(Number(clicks)) && Number(clicks) >= 1))
    return "The click limit must be a whole number, at least 1."
  if (draft.fallbackUrl.trim() && !isSafeHttpUrl(draft.fallbackUrl.trim()))
    return "The fallback must be a full web address, like https://example.com."
  if (draft.password && draft.password.length < MIN_PASSWORD_LENGTH)
    return `The password needs at least ${MIN_PASSWORD_LENGTH} characters.`
  if (draft.backupUrl.trim() && !isSafeHttpUrl(draft.backupUrl.trim()))
    return "The backup must be a full web address, like https://example.com."
  return variantsProblem(draft.variants)
}

const differs = (a: unknown, b: unknown) =>
  JSON.stringify(a) !== JSON.stringify(b)

/** Only the settings that differ, so an unrelated save never rewrites them. */
export function accessChanges(
  draft: LinkSettingsDraft,
  saved: LinkSettingsDraft = accessDraft()
): LinkSettingsInput {
  const changes: LinkSettingsInput = {}
  const { from, until } = draft.availability
  if (draft.off) changes.expires_in_minutes = 0
  else {
    if (!sameDate(from, saved.availability.from))
      changes.active_from = from?.toISOString() ?? null
    if (!sameDate(until, saved.availability.until))
      changes.expires_at = until?.toISOString() ?? null
  }
  if (draft.fallbackUrl.trim() !== saved.fallbackUrl)
    changes.fallback_url = draft.fallbackUrl.trim() || null
  const maxClicks = draft.maxClicks.trim()
  if (maxClicks !== saved.maxClicks.trim())
    changes.max_clicks = maxClicks ? Number(maxClicks) : null
  if (draft.password) changes.password = draft.password
  else if (draft.removePassword) changes.password = null
  for (const [name, field] of [
    ["og_title", "ogTitle"],
    ["og_description", "ogDescription"],
    ["og_image", "ogImage"],
  ] as const)
    if (draft[field].trim() !== saved[field])
      changes[name] = draft[field].trim() || null
  for (const [name, field] of [
    ["backup_url", "backupUrl"],
    ["project", "project"],
    ["notes", "notes"],
  ] as const)
    if (draft[field].trim() !== saved[field])
      changes[name] = draft[field].trim() || null
  const targets = draft.targets.map(toTarget)
  if (differs(targets, saved.targets.map(toTarget))) changes.targets = targets
  const variants = draft.variants.map(toVariant)
  if (differs(variants, saved.variants.map(toVariant)))
    changes.variants = variants
  if (differs(draft.notice, saved.notice)) changes.notice = draft.notice
  if (draft.trackConversions !== saved.trackConversions)
    changes.track_conversions = draft.trackConversions
  return changes
}

/**
 * What puts `link` back as it was before `draft` was saved, or `null` when that
 * is not possible: a stored password is never sent here, and a click limit that
 * comes back starts counting from 0, which would reopen a used-up link.
 */
export function undoChanges(
  draft: LinkSettingsDraft,
  link: UrlRecord
): LinkSettingsInput | null {
  const saved = accessDraft(link)
  const lostPassword =
    link.has_password && (draft.password !== "" || draft.removePassword)
  const lostCount =
    link.max_clicks !== null &&
    link.limited_clicks > 0 &&
    !draft.maxClicks.trim()
  if (lostPassword || lostCount) return null
  const changes = accessChanges(saved, {
    ...draft,
    password: "",
    removePassword: false,
  })
  if (draft.password) changes.password = null
  if (draft.off) {
    // The server set the end, and may have cleared the start.
    changes.active_from = link.active_from?.toISOString() ?? null
    changes.expires_at = link.expires_at?.toISOString() ?? null
  }
  return changes
}
