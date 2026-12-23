import { useQueryClient } from "@tanstack/react-query"
import {
  ChevronDown,
  ChevronRight,
  Folder,
  FolderInput,
  FolderOpen,
  Loader2,
} from "lucide-react"
import { useState } from "react"
import { ProjectSelect } from "@/components/project-select"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import { useAction } from "@/hooks/use-action"
import type { BioPageSummary } from "@/lib/bio-contract"
import { cn } from "@/lib/utils"
import { request } from "./api"
import { type SubPage, toFolders } from "./page-folders"

const row =
  "flex h-9 w-full min-w-0 items-center gap-2 rounded-md px-2 text-left text-sm outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50"

/** Outside the component, so that it runs only when the row appears. */
const reveal = (node: HTMLElement | null) =>
  node?.scrollIntoView({ block: "nearest" })

const note = (page: BioPageSummary) =>
  !page.is_published
    ? "Draft"
    : page.has_password
      ? "Password"
      : `${page.views} views`

/** Picks the page to edit: the projects are its folders. */
export function PagePicker({
  slug,
  pages,
  disabled,
  canMove,
  go,
}: {
  slug: string | null
  pages: BioPageSummary[]
  disabled: boolean
  canMove: boolean
  go: (slug: string | null) => void
}) {
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          disabled={disabled}
          aria-label={`Page to edit: ${slug ? `/${slug}` : "Main page"}`}
          className="w-44 justify-between font-normal max-sm:w-full"
        >
          <span className="truncate">{slug ? `/${slug}` : "Main page"}</span>
          <ChevronDown className="opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="flex max-h-(--radix-popover-content-available-height) w-96 max-w-[calc(100vw-1.5rem)] flex-col gap-2 p-2">
        <PageList
          slug={slug}
          pages={pages}
          canMove={canMove}
          go={(next) => {
            setOpen(false)
            if (next !== slug) go(next)
          }}
        />
      </PopoverContent>
    </Popover>
  )
}

function PageList({
  slug,
  pages,
  canMove,
  go,
}: {
  slug: string | null
  pages: BioPageSummary[]
  canMove: boolean
  go: (slug: string | null) => void
}) {
  const client = useQueryClient()
  const [busy, run] = useAction()
  const [search, setSearch] = useState("")
  const [opened, setOpened] = useState(
    () => new Set([pages.find((page) => page.slug === slug)?.project])
  )
  /** Pages ticked to be moved; null while choosing the one to edit. */
  const [picked, setPicked] = useState<ReadonlySet<string> | null>(null)
  const [project, setProject] = useState("")

  const searching = !!search.trim()
  const { loose, folders } = toFolders(pages, search)
  const first = loose[0] ?? folders[0]?.pages[0]

  const toggle = (name: string) =>
    setOpened((before) => {
      const next = new Set(before)
      if (!next.delete(name)) next.add(name)
      return next
    })
  const pick = (slugs: string[], on: boolean) =>
    setPicked((before) => {
      const next = new Set(before)
      for (const each of slugs) on ? next.add(each) : next.delete(each)
      return next
    })
  const move = () =>
    run(async () => {
      const name = project.trim()
      await request("bio/pages", "PATCH", {
        slugs: [...(picked ?? [])],
        project: name || null,
      })
      for (const key of ["projects", "bio-settings", "overview"])
        void client.invalidateQueries({ queryKey: [key] })
      await client.invalidateQueries({ queryKey: ["bio-pages"] })
      setOpened((before) => new Set(before).add(name))
      setPicked(null)
      setProject("")
    }, "Pages moved")

  const pageRow = (page: SubPage) => {
    const current = page.slug === slug
    const words = (
      <>
        <span className="max-w-[60%] shrink-0 truncate">/{page.slug}</span>
        <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
          {page.display_name}
        </span>
        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
          {note(page)}
        </span>
      </>
    )
    return (
      <li key={page.id} ref={current ? reveal : undefined}>
        {picked ? (
          // biome-ignore lint/a11y/noLabelWithoutControl: the checkbox is inside
          <label className={cn(row, "cursor-pointer")}>
            <Checkbox
              checked={picked.has(page.slug)}
              onCheckedChange={(on) => pick([page.slug], on === true)}
            />
            {words}
          </label>
        ) : (
          <button
            type="button"
            aria-current={current || undefined}
            className={cn(row, current && "bg-accent")}
            onClick={() => go(page.slug)}
          >
            {words}
          </button>
        )}
      </li>
    )
  }

  return (
    <>
      <Input
        type="search"
        aria-label="Search pages"
        placeholder="Search pages"
        className="shrink-0"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && searching && first && !picked) go(first.slug)
        }}
      />
      <ul className="h-96 min-h-24 shrink overflow-y-auto">
        {!searching && !picked && (
          <li>
            <button
              type="button"
              aria-current={slug === null || undefined}
              className={cn(row, slug === null && "bg-accent")}
              onClick={() => go(null)}
            >
              Main page
            </button>
          </li>
        )}
        {loose.map(pageRow)}
        {folders.map(({ name, pages: inside }) => {
          const expanded = searching || opened.has(name)
          const ticked = inside.filter((page) => picked?.has(page.slug)).length
          const Icon = expanded ? FolderOpen : Folder
          return (
            <li key={name}>
              <div className="flex items-center">
                {picked && (
                  <Checkbox
                    aria-label={`All pages in ${name}`}
                    className="ml-2"
                    checked={
                      ticked === inside.length ||
                      (ticked > 0 && "indeterminate")
                    }
                    onCheckedChange={(on) =>
                      pick(
                        inside.map((page) => page.slug),
                        on === true
                      )
                    }
                  />
                )}
                <button
                  type="button"
                  aria-expanded={expanded}
                  disabled={searching}
                  className={cn(row, "font-medium")}
                  onClick={() => toggle(name)}
                >
                  <Icon className="size-4 shrink-0 text-muted-foreground" />
                  <span className="truncate">{name}</span>
                  <span className="ml-auto text-xs font-normal text-muted-foreground tabular-nums">
                    {inside.length}
                  </span>
                  <ChevronRight
                    className={cn(
                      "size-4 shrink-0 text-muted-foreground transition-transform",
                      expanded && "rotate-90"
                    )}
                  />
                </button>
              </div>
              {expanded && (
                <ul className="ml-4 border-l pl-2">{inside.map(pageRow)}</ul>
              )}
            </li>
          )
        })}
        {searching && !first && (
          <li className="px-2 py-6 text-center text-sm text-muted-foreground">
            No page matches.
          </li>
        )}
      </ul>
      {canMove && (
        <div className="flex shrink-0 items-center gap-2 border-t pt-2">
          {picked ? (
            <>
              <div className="min-w-0 flex-1">
                <ProjectSelect value={project} onChange={setProject} />
              </div>
              <Button
                variant="ghost"
                disabled={busy}
                onClick={() => setPicked(null)}
              >
                Cancel
              </Button>
              <Button
                className="w-24 tabular-nums"
                disabled={busy || !picked.size}
                onClick={() => void move()}
              >
                {busy ? (
                  <Loader2 className="animate-spin" />
                ) : (
                  `Move${picked.size ? ` ${picked.size}` : ""}`
                )}
              </Button>
            </>
          ) : (
            <Button
              variant="ghost"
              className="w-full justify-start px-2"
              onClick={() => setPicked(new Set())}
            >
              <FolderInput /> Move pages to a project
            </Button>
          )}
        </div>
      )}
    </>
  )
}
