"use client"

import { useState } from "react"
import { toast } from "sonner"
import type { UrlRecord } from "@/lib/schemas"
import { displayUrl, makeAliasUrl } from "@/lib/utils"
import { useDomain } from "./domain-provider"
import { Button } from "./ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog"

export function DeleteUrlDialog({
  url,
  onClose,
  onDeleted,
}: {
  url?: UrlRecord
  onClose: () => void
  onDeleted: () => void
}) {
  const domain = useDomain()
  const [deleting, setDeleting] = useState(false)

  const handleDelete = async (shortCode: string) => {
    setDeleting(true)
    try {
      const response = await fetch(
        `/api/urls/${encodeURIComponent(shortCode)}`,
        {
          method: "DELETE",
        }
      )
      if (response.ok) {
        toast.success("Link deleted")
        onDeleted()
      } else {
        // 409: the link is used by a bio block; show the server's reason.
        const body = (await response.json().catch(() => null)) as {
          error?: string
        } | null
        toast.error(body?.error ?? "Failed to delete the link")
      }
    } catch {
      toast.error("Failed to delete the link")
    } finally {
      setDeleting(false)
    }
  }

  return (
    <Dialog open={!!url} onOpenChange={(open) => !open && onClose()}>
      {url && (
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete this link?</DialogTitle>
            <DialogDescription>
              {url.aliases.length > 0
                ? `The link and its ${url.aliases.length === 1 ? "alias" : `${url.aliases.length} aliases`} will stop working, and the detailed statistics will be lost.`
                : "It will stop working, and its detailed statistics will be lost."}{" "}
              The history can bring the link back. To only hide it from the
              list, archive it instead.
            </DialogDescription>
          </DialogHeader>
          <ul className="max-h-48 overflow-y-auto rounded-md border bg-muted/40 px-3 py-2 font-mono text-sm">
            {[url.short_code, ...url.aliases].map((code) => (
              <li key={code} className="truncate">
                {displayUrl(makeAliasUrl(domain, code))}
              </li>
            ))}
          </ul>
          <DialogFooter>
            <Button variant="outline" onClick={onClose} disabled={deleting}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => handleDelete(url.short_code)}
              disabled={deleting}
            >
              {deleting ? "Deleting…" : "Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      )}
    </Dialog>
  )
}
