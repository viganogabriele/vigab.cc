"use client"

import { useQueryClient } from "@tanstack/react-query"
import { MapPin, Nfc, Paintbrush, Plus, X } from "lucide-react"
import { useEffect, useState } from "react"
import { toast } from "sonner"
import { useQrCodes } from "@/hooks/platform"
import type { QrCodeRecord, UrlRecord } from "@/lib/schemas"
import { cn, displayUrl, makeAliasUrl, makeShortUrl } from "@/lib/utils"
import { request } from "./bio/editor/api"
import { useDomain } from "./domain-provider"
import { IconButton } from "./icon-button"
import { QrStudio, useQrStyle } from "./qr-studio"
import { Button } from "./ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog"
import { Input } from "./ui/input"

export interface QrCodeDialogProps {
  open: boolean
  url?: UrlRecord
  aliasCode?: string
  canWrite?: boolean
  onOpenChange: (open: boolean) => void
}

/** Chrome on Android can write tags that open the link when touched. */
function NfcButton({ url }: { url: string }) {
  const [supported, setSupported] = useState(false)
  const [waiting, setWaiting] = useState(false)
  useEffect(() => setSupported("NDEFReader" in window), [])
  if (!supported) return null
  const write = async () => {
    setWaiting(true)
    toast("Hold the tag against the back of the phone.")
    try {
      const Reader = (
        window as unknown as {
          NDEFReader: new () => { write(message: unknown): Promise<void> }
        }
      ).NDEFReader
      await new Reader().write({
        records: [{ recordType: "url", data: url }],
      })
      toast.success("The tag now opens this link")
    } catch {
      toast.error("The tag could not be written")
    } finally {
      setWaiting(false)
    }
  }
  return (
    <Button variant="outline" disabled={waiting} onClick={write}>
      <Nfc />
      Write to an NFC tag
    </Button>
  )
}

/** One code for each poster or table, to see which one people scan. */
function Places({
  codes,
  shortCode,
  canWrite,
  selected,
  select,
  keepLook,
}: {
  codes: QrCodeRecord[]
  shortCode: string
  canWrite: boolean
  selected?: number
  select: (code?: QrCodeRecord) => void
  keepLook: (code: QrCodeRecord) => void
}) {
  const client = useQueryClient()
  const [label, setLabel] = useState("")
  const [busy, setBusy] = useState(false)
  const reload = () =>
    client.invalidateQueries({ queryKey: ["qr-codes", shortCode] })
  const run = async (task: () => Promise<unknown>) => {
    setBusy(true)
    try {
      await task()
      await reload()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "It did not work")
    } finally {
      setBusy(false)
    }
  }
  const row = (code: QrCodeRecord | undefined, title: string, note: string) => (
    <li
      key={code?.id ?? "link"}
      className={cn(
        "flex items-center gap-1 rounded-md pr-1",
        selected === code?.id && "bg-accent"
      )}
    >
      <button
        type="button"
        aria-pressed={selected === code?.id}
        onClick={() => select(code)}
        className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-3 py-2 text-left text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        <span className="min-w-0 flex-1 truncate">{title}</span>
        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
          {note}
        </span>
      </button>
      {code && canWrite && (
        <>
          <IconButton
            label={`Keep the look on the left for ${code.label}`}
            disabled={busy || selected !== code.id}
            onClick={() => keepLook(code)}
          >
            <Paintbrush />
          </IconButton>
          <IconButton
            label={`Stop counting ${code.label} on its own`}
            disabled={busy}
            onClick={() =>
              run(async () => {
                await request(`qr-codes/${code.id}`, "DELETE")
                if (selected === code.id) select()
              })
            }
          >
            <X />
          </IconButton>
        </>
      )}
    </li>
  )
  return (
    <div className="flex flex-col gap-3">
      <p className="text-xs text-muted-foreground">
        Give each poster, table or badge its own code: they open the same link,
        and the statistics say which one was scanned.
      </p>
      <ul className="rounded-md border p-1">
        {row(undefined, "Shared code", "for anywhere")}
        {codes.map((code) =>
          row(
            code,
            code.label,
            `${code.scans} ${code.scans === 1 ? "scan" : "scans"}`
          )
        )}
      </ul>
      {canWrite && (
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            const place = label.trim()
            if (!place) return
            void run(async () => {
              const code = await request(
                `urls/${encodeURIComponent(shortCode)}/qr-codes`,
                "POST",
                { label: place }
              )
              setLabel("")
              select(code)
            })
          }}
        >
          <Input
            aria-label="New place"
            placeholder="Poster in the main hall"
            maxLength={60}
            value={label}
            onChange={(e) => setLabel(e.target.value)}
          />
          <Button
            type="submit"
            variant="outline"
            disabled={busy || !label.trim()}
          >
            <Plus />
            Add
          </Button>
        </form>
      )}
    </div>
  )
}

export function QrCodeDialog({
  open,
  url,
  aliasCode,
  canWrite = false,
  onOpenChange,
}: QrCodeDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {url && (
        <LinkQr
          key={url.id}
          url={url}
          aliasCode={aliasCode}
          canWrite={canWrite}
        />
      )}
    </Dialog>
  )
}

function LinkQr({
  url,
  aliasCode,
  canWrite,
}: {
  url: UrlRecord
  aliasCode?: string
  canWrite: boolean
}) {
  const domain = useDomain()
  const client = useQueryClient()
  const [style, setStyle] = useQrStyle()
  const { data: codes = [] } = useQrCodes(url.short_code)
  const [placeId, setPlaceId] = useState<number>()
  const place = codes.find((code) => code.id === placeId)
  const shortUrl = aliasCode
    ? makeAliasUrl(domain, aliasCode)
    : makeShortUrl(domain, url)
  // Lets the analytics tell scans from clicks; the redirect drops it.
  const address = (code?: QrCodeRecord) =>
    `${shortUrl}?src=qr${code ? `&q=${code.key}` : ""}`
  const code = (aliasCode ?? url.short_code).replace(/[^\w.-]+/g, "-")

  const keepLook = async (target: QrCodeRecord) => {
    try {
      await request(`qr-codes/${target.id}`, "PATCH", {
        label: target.label,
        style,
      })
      toast.success(`Look kept for ${target.label}`)
      await client.invalidateQueries({ queryKey: ["qr-codes", url.short_code] })
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "It did not work")
    }
  }

  return (
    <DialogContent className="max-h-[92dvh] overflow-y-auto md:max-w-4xl">
      <DialogHeader>
        <DialogTitle>QR code</DialogTitle>
        <DialogDescription className="flex min-w-0 items-center gap-1.5">
          <span className="truncate">
            Opens{" "}
            <span className="font-mono text-foreground">
              {displayUrl(shortUrl)}
            </span>
            {aliasCode && " (alias)"}
          </span>
          {place && (
            <span className="flex min-w-0 items-center gap-1">
              <MapPin className="size-3.5 shrink-0" />
              <span className="truncate">{place.label}</span>
            </span>
          )}
        </DialogDescription>
      </DialogHeader>
      <QrStudio
        data={address(place)}
        name={place ? `${code}-${place.key}` : code}
        style={style}
        onStyle={setStyle}
        batch={{
          label: "One for each place",
          items: codes.map((item) => ({
            data: address(item),
            text: item.label,
            style: item.style,
          })),
        }}
        first={{
          label: "Places",
          panel: (
            <Places
              codes={codes}
              shortCode={url.short_code}
              canWrite={canWrite}
              selected={place?.id}
              select={(next) => {
                setPlaceId(next?.id)
                if (next?.style) setStyle(next.style)
              }}
              keepLook={keepLook}
            />
          ),
        }}
      >
        <NfcButton url={shortUrl} />
      </QrStudio>
    </DialogContent>
  )
}
