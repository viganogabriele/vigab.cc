"use client"

import { useId, useState } from "react"
import { useNow } from "@/hooks/use-now"
import {
  type Availability,
  type AvailabilityKind,
  always,
  availabilityProblem,
  describeAvailability,
  extend,
  PRESETS,
  type PresetKey,
  turnOff,
} from "@/lib/availability"
import { toLocalInput } from "@/lib/link-access-draft"
import { cn } from "@/lib/utils"
import { Button } from "./ui/button"
import { DateTimePicker } from "./ui/date-time-picker"
import { Label } from "./ui/label"

const dots = {
  online: "bg-emerald-500",
  scheduled: "bg-amber-400",
  expired: "bg-muted-foreground",
  "used-up": "bg-red-400",
}

export function StateDot({ state }: { state: keyof typeof dots }) {
  return (
    <span
      aria-hidden="true"
      className={cn("size-2 shrink-0 rounded-full", dots[state])}
    />
  )
}

/** Days that one press adds to the end. */
const EXTENSIONS = [
  [1, "1 day"],
  [7, "1 week"],
  [30, "30 days"],
] as const

type Change = Availability & { off: boolean }

/**
 * The one control for when something is online: the state in a sentence, quick
 * choices that show their date at once, and a date that can also be typed.
 */
export function AvailabilityField({
  value,
  off = false,
  kind = "link",
  presets = ["hour", "tonight", "week"],
  canTurnOff,
  notice,
  onChange,
}: {
  value: Availability
  /** Off whatever the dates say: a hidden card, or a link turned off here. */
  off?: boolean
  kind?: AvailabilityKind
  presets?: readonly PresetKey[]
  /** New links are never created offline. */
  canTurnOff?: boolean
  /** Replaces the sentence when something else keeps a link offline. */
  notice?: { title: string; detail: string; action?: React.ReactNode }
  onChange: (value: Change) => void
}) {
  const id = useId()
  const now = useNow(value.from, value.until)
  // Which quick choice the current dates came from.
  const [picked, setPicked] = useState<{ key: PresetKey; until: number }>()
  const text = describeAvailability(value, now, kind)
  const problem = off ? null : availabilityProblem(value)
  const isLink = kind === "link"
  const state = off || problem ? "expired" : text.state
  const title = off
    ? isLink
      ? "Offline"
      : "Hidden"
    : notice
      ? notice.title
      : text.title
  const detail =
    problem ??
    (off
      ? isLink
        ? "Nobody can open it once you save."
        : "Visitors do not see this card."
      : (notice?.detail ?? text.detail))
  const isOff = off || state === "expired"

  const set = (next: Availability) => onChange({ ...next, off: false })
  const choice = (label: string, pressed: boolean, choose: () => void) => (
    <Button
      key={label}
      type="button"
      size="sm"
      variant={pressed ? "default" : "outline"}
      className="border px-0 max-sm:h-10 max-sm:text-xs"
      aria-pressed={pressed}
      onClick={choose}
    >
      {label}
    </Button>
  )
  const columns = presets.length + (canTurnOff ? 2 : 1)

  return (
    <div className="flex flex-col gap-3">
      <div className="flex min-h-10 items-center gap-3">
        <StateDot state={notice && !off ? "used-up" : state} />
        <p className="min-w-0 flex-1 text-sm" aria-live="polite">
          <span className="block truncate font-medium" title={title}>
            {title}
          </span>
          <span
            className={cn(
              "block text-xs",
              problem ? "text-destructive" : "text-muted-foreground"
            )}
          >
            {detail}
          </span>
        </p>
        {!off && notice?.action}
      </div>

      <fieldset
        aria-label={isLink ? "Online for" : "Visible for"}
        className="grid gap-1.5"
        style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
      >
        {canTurnOff &&
          choice(isLink ? "Off" : "Hidden", isOff, () =>
            onChange({
              // A hidden card keeps its dates for when it comes back.
              ...(isLink ? turnOff(value, new Date()) : value),
              off: true,
            })
          )}
        {choice("Always", !isOff && !value.from && !value.until, () => {
          setPicked(undefined)
          set(always)
        })}
        {presets.map((key) =>
          choice(
            PRESETS[key].label,
            !isOff &&
              picked?.key === key &&
              picked.until === +(value.until ?? 0),
            () => {
              const next = PRESETS[key].apply(value, new Date())
              setPicked({ key, until: +(next.until ?? 0) })
              set(next)
            }
          )
        )}
      </fieldset>

      <div className="grid grid-cols-[3rem_minmax(0,1fr)] items-center gap-1.5">
        <Label htmlFor={`${id}-from`} className="text-muted-foreground">
          Starts
        </Label>
        <DateTimePicker
          id={`${id}-from`}
          placeholder="Right away, or type mon 9:00"
          value={off && isLink ? "" : toLocalInput(value.from)}
          onChange={(next) =>
            set({
              // Turning a link off put its end at now: a new start drops it.
              until: off && isLink ? null : value.until,
              from: next ? new Date(next) : null,
            })
          }
        />
        <Label htmlFor={`${id}-until`} className="text-muted-foreground">
          Ends
        </Label>
        <DateTimePicker
          id={`${id}-until`}
          placeholder="Never, or type 3 days"
          defaultTime="23:59"
          base={value.from}
          value={off && isLink ? "" : toLocalInput(value.until)}
          onChange={(next) =>
            set({ ...value, until: next ? new Date(next) : null })
          }
        />
        <fieldset
          aria-label="Move the end later"
          className="col-start-2 grid grid-cols-3 gap-1.5"
        >
          {EXTENSIONS.map(([days, label]) => (
            <Button
              key={days}
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 px-0 text-xs text-muted-foreground max-sm:h-9"
              title={`End ${label} later`}
              aria-label={`End ${label} later`}
              disabled={!value.until || (off && isLink)}
              onClick={() => set(extend(value, days, new Date()))}
            >
              +{label}
            </Button>
          ))}
        </fieldset>
      </div>
    </div>
  )
}
