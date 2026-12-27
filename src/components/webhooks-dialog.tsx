"use client"

import { useQueryClient } from "@tanstack/react-query"
import { Copy, Send, Trash2 } from "lucide-react"
import { useId, useState } from "react"
import { toast } from "sonner"
import { useWebhooks } from "@/hooks/platform"
import { useAction } from "@/hooks/use-action"
import { copyToClipboard } from "@/lib/clipboard"
import { platformContract } from "@/lib/platform-contract"
import { relativeTime } from "@/lib/utils"
import { WEBHOOK_EVENTS, type WebhookEvent } from "@/lib/validations"
import { request } from "./bio/editor/api"
import { ConfirmButton } from "./confirm-button"
import { IconButton } from "./icon-button"
import { Badge } from "./ui/badge"
import { Button } from "./ui/button"
import { Checkbox } from "./ui/checkbox"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog"
import { Input } from "./ui/input"
import { Label } from "./ui/label"

const EVENT_LABELS: Record<WebhookEvent, string> = {
  "link.created": "A link is created",
  "link.updated": "A link changes",
  "link.deleted": "A link is deleted",
  "link.broken": "A destination breaks",
  "link.recovered": "A destination works again",
  "link.expiring": "A link is about to end",
  "link.milestone": "A link passes a round number of clicks",
  "bio.published": "A bio page is published",
  "report.weekly": "Every week, a summary",
}

const DEFAULTS: WebhookEvent[] = [
  "link.broken",
  "link.recovered",
  "link.expiring",
  "report.weekly",
]

/** Where messages go when something happens. */
export function WebhooksDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const id = useId()
  const client = useQueryClient()
  const { data, error } = useWebhooks(open)
  const [url, setUrl] = useState("")
  const [events, setEvents] = useState(DEFAULTS)
  const [secret, setSecret] = useState<string>()
  const [busy, run] = useAction()
  const reload = () => client.invalidateQueries({ queryKey: ["webhooks"] })
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setSecret(undefined)
        onOpenChange(next)
      }}
    >
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Messages and webhooks</DialogTitle>
          <DialogDescription>
            Paste a webhook of Slack, Discord, Telegram or ntfy to read messages
            there. Any other address receives signed JSON.
          </DialogDescription>
        </DialogHeader>
        {secret && (
          <div className="flex flex-col gap-2 rounded-md border border-primary p-3">
            <p className="text-sm font-medium" aria-live="polite">
              Copy the secret now: it will not be shown again. It signs the{" "}
              <code>X-Webhook-Signature</code> header.
            </p>
            <div className="flex gap-2">
              <Input
                readOnly
                aria-label="Secret"
                className="font-mono text-xs"
                value={secret}
                onFocus={(e) => e.target.select()}
              />
              <IconButton
                size="icon"
                variant="outline"
                label="Copy the secret"
                onClick={() => copyToClipboard(secret)}
              >
                <Copy />
              </IconButton>
            </div>
          </div>
        )}
        <form
          className="flex flex-col gap-3 rounded-md border p-3"
          onSubmit={(event) => {
            event.preventDefault()
            void run(async () => {
              const created =
                platformContract.createWebhook.responses[201].parse(
                  await request("webhooks", "POST", { url: url.trim(), events })
                )
              setSecret(created.secret)
              setUrl("")
              await reload()
            })
          }}
        >
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-url`}>Address</Label>
            <Input
              id={`${id}-url`}
              type="url"
              autoComplete="off"
              placeholder="https://hooks.slack.com/…"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
            />
          </div>
          <fieldset className="grid gap-2 sm:grid-cols-2">
            <legend className="mb-2 text-sm font-medium">Tell me when</legend>
            {WEBHOOK_EVENTS.map((event) => (
              <label
                key={event}
                htmlFor={`${id}-${event}`}
                className="flex items-center gap-2 text-sm"
              >
                <Checkbox
                  id={`${id}-${event}`}
                  checked={events.includes(event)}
                  onCheckedChange={(checked) =>
                    setEvents(
                      WEBHOOK_EVENTS.filter((name) =>
                        name === event
                          ? checked === true
                          : events.includes(name)
                      )
                    )
                  }
                />
                {EVENT_LABELS[event]}
              </label>
            ))}
          </fieldset>
          <Button
            type="submit"
            className="self-start"
            disabled={busy || !url.trim() || !events.length}
          >
            Add
          </Button>
        </form>
        {error && <p className="text-sm text-destructive">{error.message}</p>}
        <ul className="flex flex-col gap-2">
          {data?.map((hook) => (
            <li
              key={hook.id}
              className="flex items-center gap-2 rounded-md border p-3"
            >
              <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                <p className="truncate text-sm font-medium">{hook.url}</p>
                <div className="flex flex-wrap gap-1">
                  {hook.events.map((event) => (
                    <Badge key={event} variant="secondary">
                      {event}
                    </Badge>
                  ))}
                </div>
                <p className="text-xs text-muted-foreground">
                  {!hook.last_at
                    ? "Nothing sent yet"
                    : hook.last_error
                      ? `Failed ${relativeTime(hook.last_at)}: ${hook.last_error}`
                      : `Worked ${relativeTime(hook.last_at)}`}
                  {hook.waiting > 0 && `. ${hook.waiting} waiting to be sent`}
                </p>
              </div>
              <IconButton
                label="Send a test"
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    const { ok, error } = await request(
                      `webhooks/${hook.id}/test`,
                      "POST",
                      {}
                    )
                    await reload()
                    if (!ok) throw Error(error ?? "It did not arrive")
                    toast.success("Test sent")
                  })
                }
              >
                <Send />
              </IconButton>
              <ConfirmButton
                title="Delete this webhook?"
                detail="Messages that are waiting are dropped too."
                action="Delete webhook"
                disabled={busy}
                onConfirm={() =>
                  run(async () => {
                    await request(`webhooks/${hook.id}`, "DELETE")
                    await reload()
                  })
                }
              >
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label="Delete the webhook"
                >
                  <Trash2 className="stroke-destructive" />
                </Button>
              </ConfirmButton>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  )
}
