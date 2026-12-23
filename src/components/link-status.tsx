"use client"

import { useQueryClient } from "@tanstack/react-query"
import { Lock, Pointer } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import { useNow } from "@/hooks/use-now"
import { editUrlAction } from "@/lib/actions"
import { describeAvailability } from "@/lib/availability"
import { linkState } from "@/lib/link-access"
import {
  accessChanges,
  accessDraft,
  accessProblem,
  undoChanges,
} from "@/lib/link-access-draft"
import type { UrlRecord } from "@/lib/schemas"
import { cn } from "@/lib/utils"
import { StateDot } from "./availability-field"
import { LinkAccessFields } from "./link-access-fields"
import { Button } from "./ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover"

/**
 * Everything that shows links or whether they work. "bio" too: merging two
 * links moves the blocks that use them.
 */
export const LINK_QUERIES = ["urls", "tags", "analytics", "bio"]

/** The click limit and the password of a link, when it has them. */
export function LinkLimits({ url }: { url: UrlRecord }) {
  return (
    <>
      {url.max_clicks !== null && url.limited_clicks < url.max_clicks && (
        <span
          title={`${url.limited_clicks} of ${url.max_clicks} clicks used`}
          className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground tabular-nums"
        >
          <Pointer className="size-3" />
          {url.limited_clicks}/{url.max_clicks}
          <span className="sr-only">clicks used</span>
        </span>
      )}
      {url.has_password && (
        <Lock
          aria-label="Password"
          className="size-3 shrink-0 text-muted-foreground"
        />
      )}
    </>
  )
}

/**
 * Whether a link works, as a button that changes it: availability, click limit,
 * password and fallback, saved without opening the whole editor.
 */
export function LinkStatus({
  url,
  canWrite,
  note,
  compact = false,
  className,
}: {
  url: UrlRecord
  canWrite: boolean
  /** Only the dot, for the list: the words are in its tooltip and panel. */
  compact?: boolean
  /** Shown above the buttons, e.g. that a change applies everywhere. */
  note?: string
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const now = useNow(url.active_from, url.expires_at)
  const state = linkState(url, now)
  const text = describeAvailability(
    { from: url.active_from, until: url.expires_at },
    now
  )
  const label = state === "used-up" ? "No clicks left" : text.short
  const content = (
    <>
      <StateDot state={state} />
      <span
        className={cn(
          "truncate",
          state !== "online" && "text-foreground",
          compact && "sr-only"
        )}
      >
        {label}
      </span>
      {!compact && <LinkLimits url={url} />}
    </>
  )
  const title = state === "used-up" ? label : text.title
  const look =
    "flex min-w-0 max-w-full items-center gap-1.5 text-xs text-muted-foreground"
  if (!canWrite)
    return (
      <span
        className={cn(look, "h-6", compact && "shrink-0 px-2", className)}
        title={title}
      >
        {content}
      </span>
    )
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        type="button"
        title={`${title}. Press to change it`}
        aria-label={`${label}: change when /${url.short_code} is online`}
        className={cn(
          look,
          "h-7 w-fit rounded-full outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 data-[state=open]:bg-accent max-sm:h-9",
          compact
            ? "min-w-7 shrink-0 justify-center px-2 max-sm:min-w-9"
            : "border px-2.5",
          className
        )}
      >
        {content}
      </PopoverTrigger>
      <PopoverContent
        align={compact ? "start" : "center"}
        aria-label={`When /${url.short_code} is online`}
        className="max-h-(--radix-popover-content-available-height) w-104 max-w-[calc(100vw-1.5rem)] overflow-y-auto"
      >
        <StatusForm url={url} note={note} close={() => setOpen(false)} />
      </PopoverContent>
    </Popover>
  )
}

function StatusForm({
  url,
  note,
  close,
}: {
  url: UrlRecord
  note?: string
  close: () => void
}) {
  const client = useQueryClient()
  // The link as it was when the panel opened, whatever is fetched meanwhile.
  const [before] = useState(url)
  const [saved] = useState(() => accessDraft(url))
  const [draft, setDraft] = useState(saved)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const problem = accessProblem(draft)
  const changes = accessChanges(draft, saved)
  const changed = Object.keys(changes).length > 0

  const apply = async (settings: typeof changes) => {
    const result = await editUrlAction(url.id, { settings }).catch(() => ({
      error: "Something went wrong. Check your connection and retry.",
    }))
    if (!result.error)
      for (const key of LINK_QUERIES)
        void client.invalidateQueries({ queryKey: [key] })
    return result.error
  }
  const undo = async (settings: typeof changes) => {
    const failed = await apply(settings)
    if (failed) toast.error(failed)
    else toast.success(`/${url.short_code} is back as it was`)
  }
  const save = async (event: React.FormEvent) => {
    event.preventDefault()
    // The dialog behind can hold a form of its own.
    event.stopPropagation()
    if (saving || problem || !changed) return
    setSaving(true)
    const failed = await apply(changes)
    setSaving(false)
    if (failed) return setError(failed)
    close()
    const { title } = describeAvailability(draft.availability, new Date())
    const back = undoChanges(draft, before)
    toast.success(`/${url.short_code} saved`, {
      description: draft.off ? "Offline" : title,
      action: back && { label: "Undo", onClick: () => void undo(back) },
    })
  }

  return (
    <form onSubmit={save} noValidate className="flex flex-col gap-3">
      <LinkAccessFields
        draft={draft}
        link={url}
        onChange={(next) => {
          setDraft(next)
          setError(null)
        }}
      />
      {note && <p className="text-xs text-muted-foreground">{note}</p>}
      <div className="sticky -bottom-3 -mx-3 -mb-3 flex items-center justify-end gap-2 border-t bg-popover p-3">
        <p role="alert" className="mr-auto min-w-0 text-xs text-destructive">
          {error ?? problem}
        </p>
        <Button type="button" variant="ghost" size="sm" onClick={close}>
          Cancel
        </Button>
        <Button
          type="submit"
          size="sm"
          className="w-16"
          aria-busy={saving}
          disabled={!changed || !!problem || saving}
        >
          {saving ? "Saving" : "Save"}
        </Button>
      </div>
    </form>
  )
}
