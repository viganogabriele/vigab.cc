"use client"

import { useQueryClient } from "@tanstack/react-query"
import {
  Archive,
  ArchiveRestore,
  FolderInput,
  Replace,
  Tag,
  Trash2,
  X,
} from "lucide-react"
import { type ReactNode, useState } from "react"
import { toast } from "sonner"
import { refreshLinks } from "@/hooks/platform"
import { useAction } from "@/hooks/use-action"
import type { BulkEditInput } from "@/lib/validations"
import { request } from "./bio/editor/api"
import { ConfirmButton } from "./confirm-button"
import { IconButton } from "./icon-button"
import { ProjectSelect } from "./project-select"
import { Button } from "./ui/button"
import { Input } from "./ui/input"
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover"

function Panel({
  icon,
  label,
  children,
}: {
  icon: ReactNode
  label: string
  children: ReactNode
}) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button size="sm" variant="ghost" aria-label={label}>
          {icon}
          <span className="max-md:hidden">{label}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent
        aria-label={label}
        className="flex w-80 flex-col gap-3"
        side="top"
      >
        {children}
      </PopoverContent>
    </Popover>
  )
}

/** Changes many links at once. Stays at the bottom while links are chosen. */
export function BulkBar({
  codes,
  archived,
  onDone,
}: {
  codes: string[]
  /** The list shows archived links. */
  archived: boolean
  /** Leaves the choice; without a change when `changed` is missing. */
  onDone: () => void
}) {
  const client = useQueryClient()
  const [busy, run] = useAction()
  const [tag, setTag] = useState("")
  const [project, setProject] = useState("")
  const [from, setFrom] = useState("")
  const [to, setTo] = useState("")
  const none = !codes.length || busy
  const edit = (change: Omit<BulkEditInput, "codes">) =>
    run(async () => {
      const { changed } = await request("bulk", "POST", { codes, ...change })
      refreshLinks(client)
      toast.success(`${changed} ${changed === 1 ? "link" : "links"} changed`)
    })
  return (
    <section
      aria-label="Chosen links"
      className="sticky bottom-3 z-20 flex flex-wrap items-center gap-1 rounded-lg border bg-popover p-1.5 shadow-lg"
    >
      <span className="px-2 text-sm font-medium tabular-nums">
        {codes.length} chosen
      </span>
      <div className="ml-auto flex flex-wrap items-center gap-1">
        <Panel icon={<Tag />} label="Tags">
          <Input
            aria-label="Tag"
            placeholder="work"
            maxLength={50}
            value={tag}
            onChange={(e) => setTag(e.target.value)}
          />
          <div className="flex gap-2">
            <Button
              size="sm"
              className="flex-1"
              disabled={none || !tag.trim()}
              onClick={() => edit({ addTags: [tag.trim()] })}
            >
              Add
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="flex-1"
              disabled={none || !tag.trim()}
              onClick={() => edit({ removeTags: [tag.trim()] })}
            >
              Remove
            </Button>
          </div>
        </Panel>
        <Panel icon={<FolderInput />} label="Project">
          <ProjectSelect value={project} onChange={setProject} />
          <Button
            size="sm"
            disabled={none}
            onClick={() => edit({ project: project.trim() || null })}
          >
            {project.trim() ? "Move here" : "Take out of their project"}
          </Button>
        </Panel>
        <Panel icon={<Replace />} label="Destinations">
          <p className="text-xs text-muted-foreground">
            Replaces a piece of every destination, for a site that has moved.
          </p>
          <Input
            aria-label="Replace this"
            placeholder="https://old.example.com"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
          <Input
            aria-label="With this"
            placeholder="https://new.example.com"
            value={to}
            onChange={(e) => setTo(e.target.value)}
          />
          <Button
            size="sm"
            disabled={none || from.trim().length < 4}
            onClick={() =>
              edit({ replace: { from: from.trim(), to: to.trim() } })
            }
          >
            Replace
          </Button>
        </Panel>
        <Button
          size="sm"
          variant="ghost"
          disabled={none}
          aria-label={archived ? "Restore" : "Archive"}
          onClick={async () => {
            if (await edit({ archived: !archived })) onDone()
          }}
        >
          {archived ? <ArchiveRestore /> : <Archive />}
          <span className="max-md:hidden">
            {archived ? "Restore" : "Archive"}
          </span>
        </Button>
        <ConfirmButton
          title={`Delete ${codes.length} ${codes.length === 1 ? "link" : "links"}?`}
          detail="They stop working. The history can bring them back, one at a time."
          action="Delete"
          disabled={none}
          onConfirm={async () => {
            if (await edit({ remove: true })) onDone()
          }}
        >
          <Button size="sm" variant="ghost" aria-label="Delete">
            <Trash2 className="stroke-destructive" />
            <span className="max-md:hidden">Delete</span>
          </Button>
        </ConfirmButton>
        <IconButton label="Stop choosing" onClick={onDone}>
          <X />
        </IconButton>
      </div>
    </section>
  )
}
