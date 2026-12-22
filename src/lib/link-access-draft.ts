import { type Availability, availabilityProblem } from "./availability"
import type { UrlRecord } from "./schemas"
import {
  isSafeHttpUrl,
  type LinkSettingsInput,
  type LinkTarget,
  MIN_PASSWORD_LENGTH,
} from "./validations"

/** One rule in the form. `countries` is what was typed, e.g. "IT, CH". */
export type TargetDraft = {
  key: string
  countries: string
  devices: LinkTarget["devices"]
  url: string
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
    targets: (link?.targets ?? []).map(
      ({ countries, devices, url }, index) => ({
        key: String(index),
        countries: countries.join(", "),
        devices,
        url,
      })
    ),
  }
}

const countryCodes = (typed: string) =>
  typed
    .toUpperCase()
    .split(/[\s,;]+/)
    .filter(Boolean)

/** What is missing in a rule before it can be saved. */
export function targetProblem({
  countries,
  devices,
  url,
}: TargetDraft): string | null {
  const codes = countryCodes(countries)
  if (codes.some((code) => !/^[A-Z]{2}$/.test(code)))
    return "Use two-letter country codes, like IT."
  if (!codes.length && !devices.length)
    return "Choose at least one country or device."
  return isSafeHttpUrl(url.trim()) ? null : "Enter where these visitors go."
}

const toTargets = (drafts: TargetDraft[]): LinkTarget[] =>
  drafts.map(({ countries, devices, url }) => ({
    countries: countryCodes(countries),
    devices,
    url: url.trim(),
  }))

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
  return null
}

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
  if (draft.maxClicks !== saved.maxClicks)
    changes.max_clicks = draft.maxClicks ? Number(draft.maxClicks) : null
  if (draft.password) changes.password = draft.password
  else if (draft.removePassword) changes.password = null
  for (const [name, field] of [
    ["og_title", "ogTitle"],
    ["og_description", "ogDescription"],
    ["og_image", "ogImage"],
  ] as const)
    if (draft[field].trim() !== saved[field])
      changes[name] = draft[field].trim() || null
  const targets = toTargets(draft.targets)
  if (JSON.stringify(targets) !== JSON.stringify(toTargets(saved.targets)))
    changes.targets = targets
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
    link.max_clicks !== null && link.limited_clicks > 0 && !draft.maxClicks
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
