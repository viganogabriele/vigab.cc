"use client"

import { useId } from "react"
import { useNow } from "@/hooks/use-now"
import { describeAvailability } from "@/lib/availability"
import { linkState } from "@/lib/link-access"
import type { LinkSettingsDraft } from "@/lib/link-access-draft"
import type { UrlRecord } from "@/lib/schemas"
import { displayUrl } from "@/lib/utils"
import { MIN_PASSWORD_LENGTH } from "@/lib/validations"
import { AvailabilityField } from "./availability-field"
import { Button } from "./ui/button"
import { Disclosure } from "./ui/disclosure"
import { Input } from "./ui/input"

/** Clicks a used-up link gets back in one press. */
const MORE_CLICKS = 10

type Props = {
  draft: LinkSettingsDraft
  /** The saved link, when editing one. */
  link?: UrlRecord
  onChange: (draft: LinkSettingsDraft) => void
}

const usedClicks = (link?: UrlRecord) =>
  // A link without a limit starts counting when it gets one.
  link?.max_clicks != null ? link.limited_clicks : 0

/** The settings of a link in a few words, for when its section is closed. */
export function useAccessSummary(draft: LinkSettingsDraft, link?: UrlRecord) {
  const { from, until } = draft.availability
  const now = useNow(from, until)
  return [
    draft.off ? "Offline" : describeAvailability({ from, until }, now).title,
    draft.maxClicks && `${usedClicks(link)}/${draft.maxClicks} clicks`,
    hasPassword(draft, link) && "Password",
    draft.fallbackUrl && "Fallback",
  ]
    .filter(Boolean)
    .join(" · ")
}

const hasPassword = (draft: LinkSettingsDraft, link?: UrlRecord) =>
  !!draft.password || (!!link?.has_password && !draft.removePassword)

/** When a link is online, and the limits it can have on top of that. */
export function LinkAccessFields({ draft, link, onChange }: Props) {
  const id = useId()
  const set = (patch: Partial<LinkSettingsDraft>) =>
    onChange({ ...draft, ...patch })
  const used = usedClicks(link)
  const usedUp = !!draft.maxClicks && used >= Number(draft.maxClicks)
  const protectedNow = hasPassword(draft, link)
  const online =
    linkState({
      active_from: draft.availability.from,
      expires_at: draft.availability.until,
      max_clicks: null,
      limited_clicks: 0,
    }) !== "expired"
  const moreClicks = (
    <Button
      type="button"
      size="sm"
      variant="outline"
      onClick={() => set({ maxClicks: String(used + MORE_CLICKS) })}
    >
      {MORE_CLICKS} more clicks
    </Button>
  )

  return (
    <div className="flex flex-col gap-3">
      <AvailabilityField
        value={draft.availability}
        off={draft.off}
        canTurnOff={!!link}
        notice={
          usedUp && online
            ? {
                title: "No clicks left",
                detail: `The limit of ${draft.maxClicks} is reached.`,
                action: moreClicks,
              }
            : undefined
        }
        onChange={({ off, ...availability }) => set({ off, availability })}
      />
      <div className="border-t pt-1">
        <Disclosure
          title="Click limit"
          summary={
            draft.maxClicks ? `${used} of ${draft.maxClicks} used` : "None"
          }
        >
          <div className="flex gap-1.5">
            <Input
              id={`${id}-clicks`}
              aria-label="Click limit"
              type="number"
              inputMode="numeric"
              min={1}
              step={1}
              value={draft.maxClicks}
              onChange={(e) => set({ maxClicks: e.target.value })}
              placeholder="No limit. 1 means it opens once"
            />
            <Button
              type="button"
              variant="outline"
              disabled={!draft.maxClicks}
              onClick={() => set({ maxClicks: "" })}
            >
              Remove
            </Button>
          </div>
        </Disclosure>
        <Disclosure title="Password" summary={protectedNow ? "Set" : "None"}>
          <div className="flex gap-1.5">
            <Input
              id={`${id}-password`}
              aria-label={protectedNow ? "New password" : "Password"}
              type="text"
              autoComplete="off"
              minLength={MIN_PASSWORD_LENGTH}
              maxLength={128}
              value={draft.password}
              onChange={(e) =>
                set({ password: e.target.value, removePassword: false })
              }
              placeholder={
                link?.has_password && !draft.removePassword
                  ? "Type a new one to replace it"
                  : `At least ${MIN_PASSWORD_LENGTH} characters`
              }
            />
            <Button
              type="button"
              variant="outline"
              disabled={!protectedNow}
              onClick={() =>
                set({ password: "", removePassword: !!link?.has_password })
              }
            >
              Remove
            </Button>
          </div>
        </Disclosure>
        <Disclosure
          title="When it is offline"
          summary={
            draft.fallbackUrl ? displayUrl(draft.fallbackUrl) : "Show a notice"
          }
        >
          <div className="flex gap-1.5">
            <Input
              id={`${id}-fallback`}
              aria-label="Fallback destination"
              type="url"
              value={draft.fallbackUrl}
              onChange={(e) => set({ fallbackUrl: e.target.value })}
              placeholder="Send visitors to https://…"
            />
            <Button
              type="button"
              variant="outline"
              disabled={!draft.fallbackUrl}
              onClick={() => set({ fallbackUrl: "" })}
            >
              Remove
            </Button>
          </div>
          <p className="mt-1.5 text-xs text-muted-foreground">
            Used before it starts, after it ends and when no clicks are left.
          </p>
        </Disclosure>
      </div>
    </div>
  )
}
