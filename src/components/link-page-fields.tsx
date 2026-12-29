"use client"

import { useQueryClient } from "@tanstack/react-query"
import { Archive, Loader2, X } from "lucide-react"
import { useId, useState } from "react"
import { toast } from "sonner"
import { inkOn } from "@/lib/colors"
import { type LinkSettingsDraft, NO_NOTICE } from "@/lib/link-access-draft"
import { displayUrl } from "@/lib/utils"
import type { LinkNotice } from "@/lib/validations"
import { request } from "./bio/editor/api"
import { IconButton } from "./icon-button"
import { UploadButton } from "./link-sharing-fields"
import { ProjectSelect } from "./project-select"
import { Button } from "./ui/button"
import { ColorPicker } from "./ui/color-picker"
import { Input } from "./ui/input"
import { Label } from "./ui/label"
import { Segmented } from "./ui/segmented"
import { Switch } from "./ui/switch"
import { Textarea } from "./ui/textarea"

type Props = {
  draft: LinkSettingsDraft
  onChange: (draft: LinkSettingsDraft) => void
}

type NoticeMode = "none" | "confirm" | "look"

export const noticeMode = (notice: LinkNotice | null): NoticeMode =>
  notice ? (notice.confirm ? "confirm" : "look") : "none"

/** The page before the redirect, also the look of the password page. */
export function LinkNoticeFields({
  draft,
  destination,
  onChange,
}: Props & { destination: string }) {
  const id = useId()
  const host = URL.canParse(destination)
    ? new URL(destination).hostname
    : "example.com"
  // Choosing "none" and coming back must not lose what was written.
  const [kept, setKept] = useState(draft.notice ?? NO_NOTICE)
  const { notice } = draft
  const shown = notice ?? kept
  const set = (patch: Partial<LinkNotice>) => {
    const next = { ...shown, ...patch }
    setKept(next)
    onChange({ ...draft, notice: next })
  }
  const color = shown.color ?? "#fafafa"
  return (
    <div className="flex flex-col gap-3">
      <Segmented
        label="Page before the redirect"
        className="w-full"
        value={noticeMode(notice)}
        options={[
          { value: "none", label: "None" },
          { value: "confirm", label: "Show a page" },
          { value: "look", label: "Password page" },
        ]}
        onChange={(mode) =>
          mode === "none"
            ? onChange({ ...draft, notice: null })
            : set({ confirm: mode === "confirm" })
        }
      />
      <p className="text-xs text-muted-foreground">
        {
          {
            none: "Visitors go straight to the destination.",
            confirm:
              "Visitors read this page and press the button to go on. A password page looks the same.",
            look: "Only changes how the page that asks for the password looks.",
          }[noticeMode(notice)]
        }
      </p>
      <div
        inert={!notice}
        className={notice ? "grid gap-3" : "grid gap-3 opacity-50"}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-title`}>Title</Label>
            <Input
              id={`${id}-title`}
              maxLength={80}
              value={shown.title}
              onChange={(e) => set({ title: e.target.value })}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-button`}>Button</Label>
            <Input
              id={`${id}-button`}
              maxLength={30}
              placeholder="Continue"
              value={shown.button}
              onChange={(e) => set({ button: e.target.value })}
            />
          </div>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-text`}>Text</Label>
          <Textarea
            id={`${id}-text`}
            maxLength={600}
            value={shown.text}
            onChange={(e) => set({ text: e.target.value })}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ColorPicker
            label="Color of the button"
            value={color}
            onChange={(next) => set({ color: next })}
          />
          <UploadButton maxSize={600} onUploaded={(image) => set({ image })}>
            Logo
          </UploadButton>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="text-muted-foreground"
            disabled={!shown.image && !shown.color}
            onClick={() => set({ image: null, color: null })}
          >
            <X /> Reset
          </Button>
        </div>
        <div className="flex flex-col items-center gap-2 rounded-md border bg-[#0b0c10] px-6 py-5 text-center text-[#fafafa]">
          {shown.image && (
            // biome-ignore lint/performance/noImgElement: an upload of any shape
            <img
              src={shown.image}
              alt=""
              className="max-h-14 max-w-40 object-contain"
            />
          )}
          <p className="font-semibold break-words">
            {shown.title || `You are going to ${host}`}
          </p>
          <p className="text-sm whitespace-pre-wrap break-words text-[#a1a1aa]">
            {shown.text}
          </p>
          <span
            className="mt-1 rounded-md px-4 py-2 text-sm font-medium"
            style={{ background: color, color: inkOn(color) }}
          >
            {shown.button || "Continue"}
          </span>
        </div>
      </div>
    </div>
  )
}

/** For the people who manage links; visitors never see it. */
export function LinkNotesFields({ draft, onChange }: Props) {
  const id = useId()
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-project`}>Project</Label>
        <ProjectSelect
          id={`${id}-project`}
          value={draft.project}
          onChange={(project) => onChange({ ...draft, project })}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-notes`}>Private notes</Label>
        <Textarea
          id={`${id}-notes`}
          maxLength={2000}
          placeholder="Where it is printed, who asked for it…"
          value={draft.notes}
          onChange={(e) => onChange({ ...draft, notes: e.target.value })}
        />
      </div>
    </div>
  )
}

/** A second destination for bad days, and what clicks lead to. */
export function LinkBackupFields({
  draft,
  destination,
  onChange,
}: Props & { destination: string }) {
  const id = useId()
  const client = useQueryClient()
  const [copying, setCopying] = useState(false)
  const copy = async () => {
    setCopying(true)
    try {
      const { url } = await request("files", "POST", { from_url: destination })
      void client.invalidateQueries({ queryKey: ["files"] })
      onChange({
        ...draft,
        backupUrl: new URL(url, window.location.origin).href,
      })
      toast.success("Copy saved")
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "It did not work")
    } finally {
      setCopying(false)
    }
  }
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-backup`}>If the destination breaks</Label>
        <div className="flex gap-1.5">
          <Input
            id={`${id}-backup`}
            type="url"
            placeholder="Send visitors to https://…"
            value={draft.backupUrl}
            onChange={(e) => onChange({ ...draft, backupUrl: e.target.value })}
          />
          <IconButton
            label="Remove the backup"
            size="icon"
            disabled={!draft.backupUrl}
            onClick={() => onChange({ ...draft, backupUrl: "" })}
          >
            <X />
          </IconButton>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="self-start"
          disabled={!destination || copying}
          onClick={copy}
        >
          {copying ? <Loader2 className="animate-spin" /> : <Archive />}
          Keep a copy of this PDF here
        </Button>
        <p className="text-xs text-muted-foreground">
          Used after two daily checks fail in a row, until the destination
          answers again.
        </p>
      </div>
      <div className="flex items-start gap-3 border-t pt-3">
        <Switch
          id={`${id}-conversions`}
          checked={draft.trackConversions}
          onCheckedChange={(trackConversions) =>
            onChange({ ...draft, trackConversions })
          }
        />
        <div className="flex flex-col gap-1">
          <Label htmlFor={`${id}-conversions`}>Count conversions</Label>
          <p className="text-xs text-muted-foreground">
            Adds <code>?vgb=</code> to the destination. Your site sends it back
            to <code>/api/conversions</code> when someone signs up or buys.
          </p>
        </div>
      </div>
    </div>
  )
}

export const backupSummary = (draft: LinkSettingsDraft) =>
  [
    draft.backupUrl && displayUrl(draft.backupUrl),
    draft.trackConversions && "Conversions",
  ]
    .filter(Boolean)
    .join(", ") || "None"
