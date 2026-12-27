"use client"

import { useQueryClient } from "@tanstack/react-query"
import { Copy, FileText, Link2, Loader2, Trash2, Upload, X } from "lucide-react"
import { useFiles, useMissingCodes } from "@/hooks/platform"
import { useAction } from "@/hooks/use-action"
import { copyToClipboard } from "@/lib/clipboard"
import type { NewLink } from "@/lib/new-link"
import { displayCode } from "@/lib/utils"
import { MAX_FILE_MB, request, uploadFile } from "./bio/editor/api"
import { ConfirmButton } from "./confirm-button"
import { useSiteUrl } from "./domain-provider"
import { IconButton } from "./icon-button"
import { Badge } from "./ui/badge"
import { Button } from "./ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog"

type Props = {
  open: boolean
  canWrite: boolean
  onOpenChange: (open: boolean) => void
  /** Opens the form for a new link with these fields. */
  onCreate: (link: NewLink) => void
}

/** Addresses that people asked for and nobody made. */
export function MissingCodesDialog({
  open,
  canWrite,
  onOpenChange,
  onCreate,
}: Props) {
  const client = useQueryClient()
  const { data, error } = useMissingCodes(open)
  const [busy, run] = useAction()
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Addresses that lead nowhere</DialogTitle>
          <DialogDescription>
            People opened these and found nothing: a typo on a poster, or a link
            that was deleted. Make the ones worth having.
          </DialogDescription>
        </DialogHeader>
        {error && <p className="text-sm text-destructive">{error.message}</p>}
        {data?.length === 0 && (
          <p className="py-6 text-center text-sm text-muted-foreground">
            None. Every address that people opened works.
          </p>
        )}
        <ul className="divide-y">
          {data?.map(({ code, hits, last_day }) => (
            <li key={code} className="flex items-center gap-2 py-2">
              <div className="min-w-0 flex-1">
                <p className="truncate font-mono text-sm">
                  {displayCode(code)}
                </p>
                <p className="text-xs text-muted-foreground">
                  {hits} {hits === 1 ? "time" : "times"}, last on {last_day}
                </p>
              </div>
              {canWrite && (
                <>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => onCreate({ shortCode: code })}
                  >
                    <Link2 /> Create
                  </Button>
                  <IconButton
                    label={`Forget ${displayCode(code)}`}
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        await request(
                          `missing-codes/${encodeURIComponent(code)}`,
                          "DELETE"
                        )
                        await client.invalidateQueries({
                          queryKey: ["missing-codes"],
                        })
                      })
                    }
                  >
                    <X />
                  </IconButton>
                </>
              )}
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  )
}

/** PDFs kept here, for links and bio pages. */
export function FilesDialog({ open, canWrite, onOpenChange, onCreate }: Props) {
  const site = useSiteUrl()
  const client = useQueryClient()
  const { data, error } = useFiles(open)
  const [busy, run] = useAction()
  const reload = () => client.invalidateQueries({ queryKey: ["files"] })
  const upload = (file: File | undefined) =>
    file &&
    run(async () => {
      await uploadFile(file)
      await reload()
    }, "File stored")
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>PDF files</DialogTitle>
          <DialogDescription>
            Keep menus, flyers and programmes here. Anyone with the address can
            open them. Up to {MAX_FILE_MB} MB each.
          </DialogDescription>
        </DialogHeader>
        {canWrite && (
          <Button
            asChild
            variant="outline"
            className="self-start focus-within:ring-[3px] focus-within:ring-ring/50"
          >
            <label>
              {busy ? <Loader2 className="animate-spin" /> : <Upload />}
              Add a PDF
              <input
                type="file"
                accept="application/pdf,.pdf"
                className="sr-only"
                disabled={busy}
                onChange={(e) => {
                  void upload(e.target.files?.[0])
                  e.target.value = ""
                }}
              />
            </label>
          </Button>
        )}
        {error && <p className="text-sm text-destructive">{error.message}</p>}
        {data?.length === 0 && (
          <p className="py-6 text-center text-sm text-muted-foreground">
            No files yet.
          </p>
        )}
        <ul className="divide-y">
          {data?.map((file) => {
            const href = new URL(file.url, site).href
            return (
              <li key={file.name} className="flex items-center gap-2 py-2">
                <FileText className="size-4 shrink-0 text-muted-foreground" />
                <div className="min-w-0 flex-1">
                  <a
                    href={file.url}
                    target="_blank"
                    rel="noopener"
                    className="block truncate text-sm hover:underline"
                  >
                    {file.filename}
                  </a>
                  <p className="flex items-center gap-2 text-xs text-muted-foreground">
                    {Math.max(1, Math.round(file.size / 1024))} KB
                    {file.used && <Badge variant="secondary">In use</Badge>}
                  </p>
                </div>
                <IconButton
                  label={`Copy the address of ${file.filename}`}
                  onClick={() => copyToClipboard(href)}
                >
                  <Copy />
                </IconButton>
                {canWrite && (
                  <>
                    <IconButton
                      label={`Short link to ${file.filename}`}
                      onClick={() => onCreate({ url: href })}
                    >
                      <Link2 />
                    </IconButton>
                    <ConfirmButton
                      title={`Delete “${file.filename}”?`}
                      detail={
                        file.used
                          ? "A link or a bio page leads to it and will stop working."
                          : "Its address stops working."
                      }
                      action="Delete file"
                      disabled={busy}
                      onConfirm={() =>
                        run(async () => {
                          await request(`files/${file.name}`, "DELETE")
                          await reload()
                        }, "File deleted")
                      }
                    >
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        aria-label={`Delete ${file.filename}`}
                      >
                        <Trash2 className="stroke-destructive" />
                      </Button>
                    </ConfirmButton>
                  </>
                )}
              </li>
            )
          })}
        </ul>
      </DialogContent>
    </Dialog>
  )
}
