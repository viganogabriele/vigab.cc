"use client"

import { ImagePlus, Loader2 } from "lucide-react"
import { useId, useState } from "react"
import { toast } from "sonner"
import type { LinkSettingsDraft } from "@/lib/link-access-draft"
import { uploadImage } from "./bio/editor/api"
import { useDomain } from "./domain-provider"
import { Button } from "./ui/button"
import { Input } from "./ui/input"
import { Label } from "./ui/label"
import { Textarea } from "./ui/textarea"

/** Uploads a picture and hands back its address. */
export function UploadButton({
  maxSize,
  type,
  children = "Upload",
  onUploaded,
}: {
  maxSize: number
  type?: string
  children?: React.ReactNode
  onUploaded: (url: string) => void
}) {
  const [uploading, setUploading] = useState(false)
  const upload = async (file: File | undefined) => {
    if (!file) return
    setUploading(true)
    try {
      onUploaded(await uploadImage(file, maxSize, type))
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Upload failed")
    } finally {
      setUploading(false)
    }
  }
  return (
    <Button
      asChild
      variant="outline"
      className="focus-within:ring-[3px] focus-within:ring-ring/50"
    >
      <label>
        {uploading ? <Loader2 className="animate-spin" /> : <ImagePlus />}
        {children}
        <input
          type="file"
          accept="image/*"
          className="sr-only"
          disabled={uploading}
          onChange={(e) => {
            void upload(e.target.files?.[0])
            e.target.value = ""
          }}
        />
      </label>
    </Button>
  )
}

type Props = {
  draft: LinkSettingsDraft
  onChange: (draft: LinkSettingsDraft) => void
}

/** Title, description and image shown when the link is shared. */
export function LinkPreviewFields({ draft, onChange }: Props) {
  const domain = useDomain()
  const id = useId()
  const set = (patch: Partial<LinkSettingsDraft>) =>
    onChange({ ...draft, ...patch })
  const hasCard = draft.ogTitle || draft.ogDescription || draft.ogImage

  return (
    <div className="flex flex-col gap-3 rounded-md border p-3">
      <p className="text-xs text-muted-foreground">
        What chats and social networks show for this link. Leave everything
        empty to use the card of the destination.
      </p>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-title`}>Title</Label>
        <Input
          id={`${id}-title`}
          value={draft.ogTitle}
          maxLength={200}
          onChange={(e) => set({ ogTitle: e.target.value })}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-description`}>Description</Label>
        <Textarea
          id={`${id}-description`}
          value={draft.ogDescription}
          maxLength={300}
          onChange={(e) => set({ ogDescription: e.target.value })}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-image`}>Image address</Label>
        <div className="flex gap-2">
          <Input
            id={`${id}-image`}
            value={draft.ogImage}
            placeholder="https://… (1200 × 630 works best)"
            onChange={(e) => set({ ogImage: e.target.value })}
          />
          {/* Not every chat can read WebP. */}
          <UploadButton
            maxSize={1200}
            type="image/jpeg"
            onUploaded={(ogImage) => set({ ogImage })}
          />
        </div>
      </div>
      {hasCard && (
        <div className="overflow-hidden rounded-md border bg-muted/40 text-sm">
          {draft.ogImage && (
            // biome-ignore lint/performance/noImgElement: any host is allowed here
            <img
              src={draft.ogImage}
              alt=""
              referrerPolicy="no-referrer"
              className="aspect-[1200/630] w-full object-cover"
            />
          )}
          <div className="p-3">
            <p className="text-xs text-muted-foreground">{domain}</p>
            <p className="font-medium break-words">{draft.ogTitle || domain}</p>
            <p className="text-muted-foreground break-words">
              {draft.ogDescription}
            </p>
          </div>
        </div>
      )}
    </div>
  )
}
