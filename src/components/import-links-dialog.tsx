"use client"

import { FileSpreadsheet } from "lucide-react"
import { useRef, useState } from "react"
import { ImportResult } from "@/lib/schemas"
import { cn } from "@/lib/utils"
import { Button } from "./ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog"
import { Disclosure } from "./ui/disclosure"

export function ImportLinksDialog({
  open,
  onOpenChange,
  onImported,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onImported: () => void
}) {
  const [file, setFile] = useState<File | null>(null)
  const [over, setOver] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<ImportResult | null>(null)
  const runId = useRef(0)

  const reset = (next: File | null) => {
    runId.current += 1
    setFile(next)
    setPending(false)
    setError(null)
    setResult(null)
  }

  const submit = async () => {
    if (!file) return
    const run = ++runId.current
    setPending(true)
    setError(null)
    try {
      const response = await fetch("/api/import/links", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ csv: await file.text() }),
      })
      const body = await response.json().catch(() => null)
      // An import that stopped half way may have created some links.
      if (response.status >= 500) onImported()
      if (!response.ok)
        throw new Error(body?.error ?? "The file could not be imported.")
      const imported = ImportResult.parse(body)
      if (imported.created.length) onImported()
      if (run === runId.current) setResult(imported)
    } catch (e) {
      if (run === runId.current)
        setError(e instanceof Error ? e.message : "Import failed")
    } finally {
      if (run === runId.current) setPending(false)
    }
  }

  const close = () => {
    reset(null)
    onOpenChange(false)
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) reset(null)
        onOpenChange(next)
      }}
    >
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Import links from CSV</DialogTitle>
          <DialogDescription>
            An export of this site, Bitly, Short.io, Dub, Rebrandly or YOURLS,
            or any table with a <code>url</code> column. Up to 500 links.
          </DialogDescription>
        </DialogHeader>
        <Disclosure title="Columns" className="text-sm text-muted-foreground">
          <p>
            Only <code>url</code> is required. Also read:{" "}
            <code className="wrap-anywhere">
              short_code, aliases, tags, project, notes, active_from,
              expires_at, fallback_url, backup_url, max_clicks, password,
              og_title, og_description, og_image, targets, variants, notice,
              archived, track_conversions
            </code>
            . Separate several aliases or tags with <code>|</code>.
          </p>
          <p className="mt-2">
            Exports do not contain passwords: links that had one need the{" "}
            <code>password</code> column. Links with no clicks left are skipped.
          </p>
        </Disclosure>

        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-medium">CSV file</span>
          <label
            htmlFor="import-file"
            className={cn(
              "flex h-16 cursor-pointer items-center gap-3 rounded-lg border border-dashed px-3 transition-colors hover:bg-accent has-focus-visible:ring-[3px] has-focus-visible:ring-ring/50",
              over && "border-primary bg-primary/15"
            )}
            onDragOver={(e) => {
              e.preventDefault()
              setOver(true)
            }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => {
              e.preventDefault()
              setOver(false)
              if (e.dataTransfer.files[0]) reset(e.dataTransfer.files[0])
            }}
          >
            <span className="grid size-10 shrink-0 place-items-center rounded-md bg-muted">
              <FileSpreadsheet className="size-5 text-muted-foreground" />
            </span>
            <span className="min-w-0 text-sm">
              <span className="block truncate">
                {file?.name ?? "Choose a file"}
              </span>
              <span className="block text-xs text-muted-foreground">
                {file ? "Choose or drop another one" : "or drop it here"}
              </span>
            </span>
            <input
              id="import-file"
              type="file"
              accept=".csv,text/csv"
              className="sr-only"
              onChange={(e) => {
                if (e.target.files?.[0]) reset(e.target.files[0])
                e.target.value = ""
              }}
            />
          </label>
        </div>
        <div aria-live="polite" className="flex flex-col gap-2 text-sm">
          {error && <p className="text-destructive">{error}</p>}
          {result && (
            <>
              <p>
                {result.created.length} created, {result.errors.length} skipped.
              </p>
              {result.errors.length > 0 && (
                <ul className="max-h-48 overflow-y-auto rounded-md border p-3 text-muted-foreground">
                  {result.errors.map(({ line, error }) => (
                    <li key={line}>
                      Line {line}: {error}
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={close}>
            {result ? "Close" : "Cancel"}
          </Button>
          <Button onClick={submit} disabled={!file || pending || !!result}>
            {pending ? "Importing…" : "Import"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
