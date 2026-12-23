"use client"

import { useQueryClient } from "@tanstack/react-query"
import { Undo2 } from "lucide-react"
import { useState } from "react"
import { z } from "zod"
import { apiPath, refreshLinks, useHistory } from "@/hooks/platform"
import { useAction } from "@/hooks/use-action"
import { LinkChange } from "@/lib/schemas"
import { displayCode, relativeTime } from "@/lib/utils"
import { request } from "./bio/editor/api"
import { Button } from "./ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog"

const NAMES: Record<string, string> = {
  original_url: "Destination",
  short_code: "Address",
  active_from: "Start",
  expires_at: "End",
  fallback_url: "When offline",
  max_clicks: "Click limit",
  has_password: "Password",
  og_title: "Preview title",
  og_description: "Preview text",
  og_image: "Preview image",
  targets: "Rules",
  variants: "Split test",
  notice: "Page before the redirect",
  backup_url: "Backup",
  project: "Project",
  notes: "Notes",
  archived_at: "Archived",
  track_conversions: "Conversions",
}

/** A stored value in a few words. */
function say(name: string, value: unknown): string {
  if (value === null || value === undefined || value === "") return "none"
  if (Array.isArray(value)) return value.length ? `${value.length} set` : "none"
  if (typeof value === "object") return "set"
  if (typeof value === "boolean") return value ? "on" : "off"
  if (/_at$|_from$/.test(name)) return new Date(String(value)).toLocaleString()
  return String(value)
}

/** What happened to one link, or to all of them. */
export function HistoryDialog({
  open,
  shortCode,
  canWrite,
  onClose,
}: {
  open: boolean
  shortCode?: string
  canWrite: boolean
  onClose: () => void
}) {
  const client = useQueryClient()
  const history = useHistory(open, shortCode)
  const [older, setOlder] = useState<LinkChange[]>([])
  const [ended, setEnded] = useState(false)
  const [busy, run] = useAction()
  const changes = [...(history.data ?? []), ...older]
  const reset = () => {
    setOlder([])
    setEnded(false)
  }
  const undo = (change: LinkChange) =>
    run(
      async () => {
        await request(`history/${change.id}/undo`, "POST", {})
        reset()
        refreshLinks(client)
      },
      change.kind === "deleted" ? "The link is back" : "Change undone"
    )
  const more = () =>
    run(async () => {
      const next = z
        .array(LinkChange)
        .parse(
          await request(
            apiPath("history", { shortCode, before: changes.at(-1)?.id })
          )
        )
      setOlder([...older, ...next])
      setEnded(!next.length)
    })
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) return
        reset()
        onClose()
      }}
    >
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="truncate pr-6">
            History
            {shortCode && (
              <>
                {" "}
                of <span className="font-mono">{displayCode(shortCode)}</span>
              </>
            )}
          </DialogTitle>
          <DialogDescription>
            Changes of the last year. Undoing one is a change too, so it can be
            undone as well.
          </DialogDescription>
        </DialogHeader>
        {history.error && (
          <p className="text-sm text-destructive">{history.error.message}</p>
        )}
        {history.data && !changes.length && (
          <p className="py-6 text-center text-sm text-muted-foreground">
            Nothing has changed yet.
          </p>
        )}
        <ul className="divide-y">
          {changes.map((change) => (
            <li key={change.id} className="flex items-start gap-3 py-3">
              <div className="min-w-0 flex-1 text-sm">
                <p className="truncate">
                  <span className="font-mono">
                    {displayCode(change.short_code)}
                  </span>{" "}
                  {change.kind === "deleted" ? "deleted" : "changed"}
                  {change.actor && ` by ${change.actor}`}
                  <span
                    className="text-muted-foreground"
                    title={change.changed_at.toLocaleString()}
                  >
                    {" · "}
                    {relativeTime(change.changed_at)}
                  </span>
                </p>
                <ul className="mt-1 flex flex-col gap-0.5 text-xs text-muted-foreground">
                  {change.fields.map(({ name, before, after }) => (
                    <li key={name} className="break-words">
                      {NAMES[name] ?? name}: {say(name, before)}
                      {change.kind !== "deleted" && ` → ${say(name, after)}`}
                    </li>
                  ))}
                </ul>
              </div>
              {canWrite && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!change.can_undo || busy}
                  onClick={() => undo(change)}
                >
                  <Undo2 />
                  {change.kind === "deleted" ? "Bring back" : "Undo"}
                </Button>
              )}
            </li>
          ))}
        </ul>
        {(history.data?.length ?? 0) >= 50 && (
          <Button variant="ghost" disabled={busy || ended} onClick={more}>
            {ended ? "That is all" : "Show older changes"}
          </Button>
        )}
      </DialogContent>
    </Dialog>
  )
}
