"use client"

import { toast } from "sonner"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { editUrlAction } from "@/lib/actions"
import type { UrlRecord } from "@/lib/schemas"
import { LinkForm, type LinkFormValues } from "./link-form"

const missingFrom = (list: string[], other: string[]) =>
  list.filter((item) => !other.includes(item))

export function EditUrlDialog({
  url,
  onClose,
  onSuccess,
}: {
  url?: UrlRecord
  onClose: () => void
  onSuccess: (shortCode: string) => void
}) {
  const save = async (url: UrlRecord, values: LinkFormValues) => {
    const before = [url.short_code, ...url.aliases]
    const after = [values.shortCode, ...values.aliases]
    const { error } = await editUrlAction(url.id, {
      url: values.url === url.original_url ? undefined : values.url,
      shortCode:
        values.shortCode === url.short_code ? undefined : values.shortCode,
      addAliases: missingFrom(values.aliases, before),
      removeCodes: missingFrom(before, after),
      addTags: missingFrom(values.tags, url.tags),
      removeTags: missingFrom(url.tags, values.tags),
      settings: values.settings,
    })
    if (error) return error
    toast.success("Changes saved")
    onSuccess(values.shortCode)
    return null
  }

  return (
    <Dialog open={!!url} onOpenChange={(open) => !open && onClose()}>
      {url && (
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="truncate pr-6">
              Edit <span className="font-mono">/{url.short_code}</span>
            </DialogTitle>
            <DialogDescription>
              Nothing changes until you save.
            </DialogDescription>
          </DialogHeader>
          <LinkForm
            key={url.id}
            initial={url}
            submitLabel="Save"
            submittingLabel="Saving…"
            onSubmit={(values) => save(url, values)}
            onCancel={onClose}
          />
        </DialogContent>
      )}
    </Dialog>
  )
}
