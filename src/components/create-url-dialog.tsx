"use client"

import { Check, Copy } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { describeAvailability } from "@/lib/availability"
import { copyToClipboard } from "@/lib/clipboard"
import type { NewLink } from "@/lib/new-link"
import { URLRecord, type UrlRecord } from "@/lib/schemas"
import { displayUrl, makeShortUrl } from "@/lib/utils"
import { useSiteUrl } from "./domain-provider"
import { LinkForm, type LinkFormValues } from "./link-form"
import { Button } from "./ui/button"

interface CreateUrlDialogProps {
  open: boolean
  /** What the first link of this dialog begins with. */
  start?: NewLink
  onOpenChange: (open: boolean) => void
  /** Called for every new link; the dialog stays open to copy it. */
  onSuccess: () => void
}

/** The new link, with "Copy" already focused: Enter copies it. */
function Created({
  link,
  onAnother,
  onDone,
}: {
  link: UrlRecord
  onAnother: () => void
  onDone: () => void
}) {
  const copy = useRef<HTMLButtonElement>(null)
  const [copied, setCopied] = useState(false)
  const shortUrl = makeShortUrl(useSiteUrl(), link)
  useEffect(() => copy.current?.focus(), [])
  return (
    <>
      <DialogHeader>
        <DialogTitle>Your link is ready</DialogTitle>
        <DialogDescription className="truncate">
          Opens {displayUrl(link.original_url)}
        </DialogDescription>
      </DialogHeader>
      <div className="flex min-w-0 flex-col gap-3 rounded-lg border bg-input/30 p-4 sm:flex-row sm:items-center">
        <div className="min-w-0 flex-1">
          <p className="truncate font-mono text-lg" title={shortUrl}>
            {displayUrl(shortUrl)}
          </p>
          <p className="text-xs text-muted-foreground">
            {
              describeAvailability(
                { from: link.active_from, until: link.expires_at },
                new Date()
              ).title
            }
          </p>
        </div>
        <Button
          ref={copy}
          type="button"
          className="w-full sm:w-24"
          onClick={() => {
            void copyToClipboard(shortUrl)
            setCopied(true)
          }}
        >
          {copied ? <Check /> : <Copy />}
          {copied ? "Copied" : "Copy"}
        </Button>
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onAnother}>
          Create another
        </Button>
        <Button type="button" variant="outline" onClick={onDone}>
          Done
        </Button>
      </DialogFooter>
    </>
  )
}

export function CreateUrlDialog({
  open,
  start,
  onOpenChange,
  onSuccess,
}: CreateUrlDialogProps) {
  const [created, setCreated] = useState<UrlRecord | null>(null)
  const [used, setUsed] = useState<NewLink>()
  const change = (next: boolean) => {
    if (next) setCreated(null)
    onOpenChange(next)
  }
  const create = async ({ shortCode, settings, ...values }: LinkFormValues) => {
    const response = await fetch("/api/urls", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...values,
        ...settings,
        shortCode: shortCode || undefined,
      }),
    })
    const body = await response.json().catch(() => null)
    if (!response.ok) {
      return typeof body?.error === "string"
        ? body.error
        : (body?.bodyErrors?.issues?.[0]?.message ??
            "Failed to create the link")
    }
    setCreated(URLRecord.parse(body))
    onSuccess()
    return null
  }

  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogContent
        className="max-h-[90dvh] overflow-y-auto"
        onCloseAutoFocus={() => setCreated(null)}
      >
        {created ? (
          <Created
            link={created}
            onAnother={() => {
              setUsed(start)
              setCreated(null)
            }}
            onDone={() => change(false)}
          />
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>New short link</DialogTitle>
              <DialogDescription>
                Paste an address and press Enter.
              </DialogDescription>
            </DialogHeader>
            <LinkForm
              start={used === start ? undefined : start}
              submitLabel="Create"
              submittingLabel="Creating…"
              onSubmit={create}
              onCancel={() => change(false)}
            />
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
