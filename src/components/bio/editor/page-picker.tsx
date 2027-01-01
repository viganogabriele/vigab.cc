import {
  type CollisionDetection,
  DndContext,
  type DragEndEvent,
  DragOverlay,
  KeyboardSensor,
  type Modifier,
  MouseSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from "@dnd-kit/core"
import { useQueryClient } from "@tanstack/react-query"
import {
  ArrowDownAZ,
  ChevronDown,
  ChevronRight,
  Ellipsis,
  Folder,
  FolderOpen,
  FolderPlus,
  FolderX,
  ListChecks,
  Loader2,
  Pencil,
} from "lucide-react"
import {
  type ReactNode,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from "react"
import { createPortal } from "react-dom"
import { toast } from "sonner"
import { IconButton } from "@/components/icon-button"
import { ProjectSelect } from "@/components/project-select"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import { useProjects } from "@/hooks/platform"
import type { BioPageSummary } from "@/lib/bio-contract"
import { cn } from "@/lib/utils"
import type { RemovedFolder } from "@/lib/validations"
import { request } from "./api"
import {
  dropAt,
  folderId,
  folderOf,
  MAIN,
  type Mark,
  movePage,
  NEW_FOLDER,
  type PageFolder,
  type SubPage,
  toFolders,
} from "./page-folders"
import { usePageOrder } from "./use-page-order"

const row =
  "flex h-9 w-full min-w-0 items-center gap-2 rounded-md px-2 text-left text-sm outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset"
/** Half a row, so that every place between two rows can be reached. */
const STEP = 18
/** A closed folder opens when something is held over it. */
const OPEN_AFTER = 700

/** Outside the component, so that it runs only when the row appears. */
const reveal = (node: HTMLElement | null) =>
  node?.scrollIntoView({ block: "nearest" })

const note = (page: BioPageSummary) =>
  !page.is_published
    ? "Draft"
    : page.has_password
      ? "Password"
      : `${page.views} views`

const pageWords = (page: SubPage) => (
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

type Drag = ReturnType<typeof useDraggable>

/** A row that can be dragged, and that others can be dropped at. */
function Place({
  id,
  fixed,
  mark,
  className,
  children,
}: {
  id: string
  /** Others can come here, but this stays. */
  fixed: boolean
  mark: Mark | null
  className?: string
  children: (drag: Partial<Pick<Drag, "attributes" | "listeners">>) => ReactNode
}) {
  const drag = useDraggable({ id, disabled: fixed })
  const { setNodeRef } = useDroppable({ id })
  const side = mark?.id === id ? mark.side : null
  return (
    <div
      ref={(node) => {
        drag.setNodeRef(node)
        setNodeRef(node)
      }}
      className={cn(
        "relative rounded-md",
        drag.isDragging && "opacity-40",
        className
      )}
    >
      {children(
        fixed ? {} : { attributes: drag.attributes, listeners: drag.listeners }
      )}
      {side && <Line side={side} />}
    </div>
  )
}

const Line = ({ side }: { side: Mark["side"] }) => (
  <span
    aria-hidden
    className={cn(
      "pointer-events-none absolute z-10",
      side === "in"
        ? "inset-0 rounded-md bg-primary/15 ring-2 ring-primary ring-inset"
        : "inset-x-1 h-0.5 rounded-full bg-primary",
      side === "top" && "top-0",
      side === "bottom" && "bottom-0"
    )}
  />
)

/** The place closest to the pointer, or to what the arrow keys move. */
const findPlace =
  (list: RefObject<HTMLElement | null>): CollisionDetection =>
  ({ active, droppableContainers, pointerCoordinates, collisionRect }) => {
    const view = list.current?.getBoundingClientRect()
    if (!view) return []
    const x = pointerCoordinates?.x ?? view.left + 1
    const at =
      pointerCoordinates?.y ?? collisionRect.top + collisionRect.height / 2
    // Far to a side it goes back where it was.
    if (x < view.left - 48 || x > view.right + 48) return []
    const places = droppableContainers
      .map(({ id, node }) => ({
        id: String(id),
        box: node.current?.getBoundingClientRect(),
      }))
      .filter((place): place is { id: string; box: DOMRect } => !!place.box)
    const found = (id: string, side: Mark["side"]) => [{ id, data: { side } }]

    if (folderOf(String(active.id)) !== null) {
      const folders = places
        .filter(({ id }) => folderOf(id) !== null)
        .sort((a, b) => a.box.top - b.box.top)
      const next = folders.find(({ box }) => at < box.top + box.height / 2)
      const last = folders.at(-1)
      if (next) return found(next.id, "top")
      return last ? found(last.id, "bottom") : []
    }

    const button = places.find(({ id }) => id === NEW_FOLDER)
    if (
      pointerCoordinates &&
      button &&
      at >= button.box.top &&
      at <= button.box.bottom
    )
      return x <= button.box.right ? found(NEW_FOLDER, "in") : []
    // Rows scrolled out of sight are not there for the pointer.
    const y = pointerCoordinates
      ? Math.min(Math.max(at, view.top + 1), view.bottom - 1)
      : at
    const away = ({ box }: { box: DOMRect }) =>
      Math.max(box.top - y, y - box.bottom, 0)
    const rows = places.filter(({ id }) => id !== NEW_FOLDER)
    if (!rows.length) return []
    const { id, box } = rows.reduce((best, place) =>
      away(place) < away(best) ? place : best
    )
    if (id === MAIN) return found(id, "bottom")
    if (folderOf(id) !== null) return found(id, "in")
    return found(id, y < box.top + box.height / 2 ? "top" : "bottom")
  }

/** Next to the pointer, or it would hide the place where it goes. */
const besidePointer: Modifier[] = [
  ({ activatorEvent, draggingNodeRect: box, transform }) => {
    const finger = (activatorEvent as TouchEvent | null)?.touches?.[0]
    const at =
      finger ?? (activatorEvent instanceof MouseEvent ? activatorEvent : null)
    if (!box) return transform
    if (!at) return { ...transform, x: transform.x + box.width / 2 }
    return {
      ...transform,
      x: transform.x + at.clientX - box.left + 14,
      y: transform.y + at.clientY - box.top + (finger ? -52 : 12),
    }
  },
]

const markOf = ({ collisions }: Pick<DragEndEvent, "collisions">) => {
  const first = collisions?.[0]
  return first
    ? { id: String(first.id), side: first.data?.side as Mark["side"] }
    : null
}

/** Picks the page to edit: the projects are its folders. */
export function PagePicker({
  disabled,
  go,
  ...list
}: Omit<React.ComponentProps<typeof PageList>, "onEscape"> & {
  disabled: boolean
}) {
  const { slug } = list
  const onEscape = useRef<(() => void) | null>(null)
  const [open, setOpen] = useState(false)
  return (
    // Not modal: that would block the "Undo" of the notices.
    <Popover modal={false} open={open} onOpenChange={setOpen}>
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
      <PopoverContent
        onInteractOutside={(event) => {
          // The notices are about the list, which stays to show the result.
          if ((event.target as Element).closest("[data-sonner-toaster]"))
            event.preventDefault()
        }}
        onEscapeKeyDown={(event) => {
          // Escape first leaves what is going on in the list.
          if (!onEscape.current) return
          event.preventDefault()
          onEscape.current()
        }}
        className="flex max-h-(--radix-popover-content-available-height) w-96 max-w-[calc(100vw-1.5rem)] flex-col gap-2 p-2"
      >
        <PageList
          {...list}
          onEscape={onEscape}
          go={(next) => {
            setOpen(false)
            if (next !== slug) go(next)
          }}
        />
      </PopoverContent>
    </Popover>
  )
}

/** A name being typed: of a new folder, or of one that has another. */
type Naming = {
  from?: string
  /** Page dropped on "New folder", which goes in it. */
  slug?: string
  name: string
}

function PageList({
  slug,
  pages,
  folders: order,
  canMove,
  canRename,
  onEscape,
  go,
}: {
  slug: string | null
  pages: BioPageSummary[]
  /** Names of the folders, in order. */
  folders: string[]
  canMove: boolean
  /** A project holds short links too, so its name needs that right. */
  canRename: boolean
  /** What Escape does instead of closing the list. */
  onEscape: RefObject<(() => void) | null>
  go: (slug: string | null) => void
}) {
  const [busy, setBusy] = useState(false)
  const client = useQueryClient()
  const arrange = usePageOrder()
  const { data: projects } = useProjects()
  const [search, setSearch] = useState("")
  const [opened, setOpened] = useState(
    () => new Set([pages.find((page) => page.slug === slug)?.project])
  )
  /** Pages ticked to be moved; null while choosing the one to edit. */
  const [picked, setPicked] = useState<ReadonlySet<string> | null>(null)
  const [project, setProject] = useState("")
  const [naming, setNaming] = useState<Naming | null>(null)
  /** The folder just made, to show it. */
  const [fresh, setFresh] = useState<string>()
  const [dragged, setDragged] = useState<string | null>(null)
  const [mark, setMark] = useState<Mark | null>(null)
  const list = useRef<HTMLUListElement>(null)
  const [collision] = useState(() => findPlace(list))
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    // Fingers scroll the list, unless they rest on a row first.
    useSensor(TouchSensor, {
      activationConstraint: { delay: 250, tolerance: 8 },
    }),
    // Enter still opens the page or the folder.
    useSensor(KeyboardSensor, {
      keyboardCodes: {
        start: ["Space"],
        cancel: ["Escape"],
        end: ["Space", "Enter"],
      },
      coordinateGetter: (event, { currentCoordinates: { x, y } }) =>
        event.code === "ArrowDown"
          ? { x, y: y + STEP }
          : event.code === "ArrowUp"
            ? { x, y: y - STEP }
            : undefined,
    })
  )

  const searching = !!search.trim()
  const all = toFolders(pages, order)
  const { loose, folders } = searching ? toFolders(pages, order, search) : all
  const names = all.folders.map(({ name }) => name)
  const first = loose[0] ?? folders.find(({ pages }) => pages.length)?.pages[0]
  const fixed = !canMove || searching || !!picked || !!naming

  useEffect(() => {
    onEscape.current =
      dragged !== null ? () => {} : naming ? () => setNaming(null) : null
    return () => {
      onEscape.current = null
    }
  }, [onEscape, dragged, naming])

  const setFolder = (name: string, open: boolean) =>
    setOpened((before) => {
      const next = new Set(before)
      if (open) next.add(name)
      else next.delete(name)
      return next
    })
  const held =
    dragged !== null && folderOf(dragged) === null && mark?.side === "in"
      ? folderOf(mark.id)
      : null
  useEffect(() => {
    if (held === null) return
    const timer = setTimeout(
      () => setOpened((before) => new Set(before).add(held)),
      OPEN_AFTER
    )
    return () => clearTimeout(timer)
  }, [held])

  const pick = (slugs: string[], on: boolean) =>
    setPicked((before) => {
      const next = new Set(before)
      for (const each of slugs) on ? next.add(each) : next.delete(each)
      return next
    })
  const move = async () => {
    const name = project.trim()
    setBusy(true)
    // In line with what was dragged just before, or that could win.
    const moved = await arrange({}, () =>
      request("bio/pages", "PATCH", {
        slugs: [...(picked ?? [])],
        project: name || null,
      })
    )
    setBusy(false)
    if (!moved) return
    toast.success("Pages moved")
    if (name) setFolder(name, true)
    setPicked(null)
    setProject("")
  }

  const choosePhoto = async (main_photo: boolean) => {
    setBusy(true)
    const saved = await arrange({}, () =>
      request("bio/pages", "PATCH", { slugs: [...(picked ?? [])], main_photo })
    )
    setBusy(false)
    if (!saved) return
    // One of them can be the page that is open.
    void client.invalidateQueries({ queryKey: ["bio"] })
    toast.success(
      main_photo
        ? "These pages show the photo of the main page"
        : "These pages show their own photo"
    )
    setPicked(null)
  }

  /*
   * Each request says what was done, never how the whole list should be: with
   * another tab open, that would undo what was done there.
   */
  const drop = (id: string, at: Mark) => {
    const to = dropAt(all, id, at)
    if (!to) return
    if (to.type === "new") return setNaming({ slug: id, name: "" })
    if (to.type === "page")
      return arrange(
        { pages: (pages) => movePage(pages, id, to.project, to.before) },
        () =>
          request("bio/pages", "PATCH", {
            slugs: [id],
            project: to.project,
            before: to.before,
          })
      )
    const name = folderOf(id) ?? ""
    const others = names.filter((other) => other !== name)
    const next = others.toSpliced(
      to.before === null ? others.length : others.indexOf(to.before),
      0,
      name
    )
    return arrange({ folders: next }, () =>
      request("bio/folders", "PATCH", { name, before: to.before })
    )
  }

  const typed = naming?.name.trim() ?? ""
  // Two projects with one name would become one, for good.
  const taken =
    !!naming &&
    typed !== naming.from &&
    (names.includes(typed) ||
      (!!naming.from && !!projects?.some(({ name }) => name === typed)))
  const saveName = () => {
    if (!naming || !typed || taken) return
    const { from, slug } = naming
    setNaming(null)
    if (typed === from) return
    if (from) {
      setOpened((before) =>
        before.has(from) ? new Set(before).add(typed) : before
      )
      return arrange(
        {
          folders: names.map((name) => (name === from ? typed : name)),
          pages: (pages) =>
            pages.map((page) =>
              page.slug !== null && page.project === from
                ? { ...page, project: typed }
                : page
            ),
        },
        () =>
          request("projects/rename", "POST", { from, to: typed, merge: false })
      )
    }
    setFolder(typed, true)
    setFresh(typed)
    return arrange(
      {
        folders: [...names, typed],
        pages: slug ? (pages) => movePage(pages, slug, typed, null) : undefined,
      },
      () =>
        request("bio/folders", "POST", {
          name: typed,
          slugs: slug ? [slug] : [],
        })
    )
  }

  const sort = ({ name, pages: inside }: PageFolder) =>
    arrange(
      {
        // Only the order inside each folder is shown, so these can go last.
        pages: (pages) => [
          ...pages.filter((page) => !page.slug || page.project !== name),
          ...inside.toSorted((a, b) => a.slug.localeCompare(b.slug)),
        ],
      },
      () => request("bio/folders/sort", "POST", { name })
    )
  const removeFolder = async ({ name, pages: inside }: PageFolder) => {
    let removed: RemovedFolder | undefined
    const saved = await arrange(
      {
        pages: (pages) =>
          inside.reduce(
            (pages, page) => movePage(pages, page.slug, null, null),
            pages
          ),
        folders: names.filter((other) => other !== name),
      },
      async () => {
        removed = await request("bio/folders/remove", "POST", { name })
      }
    )
    if (!saved || !removed) return
    toast(`${name} removed`, {
      description: removed.pages.length
        ? "Its pages are still there, without a folder."
        : undefined,
      action: {
        label: "Undo",
        // The server knows what became of its pages since.
        onClick: () =>
          void arrange({}, () =>
            request("bio/folders/restore", "POST", removed)
          ),
      },
    })
  }

  const pageRow = (page: SubPage) => {
    const current = page.slug === slug
    return (
      <li key={page.id} ref={current ? reveal : undefined}>
        <Place id={page.slug} fixed={fixed} mark={mark}>
          {({ attributes, listeners }) =>
            picked ? (
              // biome-ignore lint/a11y/noLabelWithoutControl: the checkbox is inside
              <label className={cn(row, "cursor-pointer")}>
                <Checkbox
                  checked={picked.has(page.slug)}
                  onCheckedChange={(on) => pick([page.slug], on === true)}
                />
                {pageWords(page)}
              </label>
            ) : (
              <button
                {...attributes}
                {...listeners}
                type="button"
                aria-current={current || undefined}
                className={cn(row, "select-none", current && "bg-accent")}
                onClick={() => go(page.slug)}
              >
                {pageWords(page)}
              </button>
            )
          }
        </Place>
      </li>
    )
  }

  const folderRow = (folder: PageFolder, index: number) => {
    const { name, pages: inside } = folder
    const expanded = searching || opened.has(name)
    const ticked = inside.filter((page) => picked?.has(page.slug)).length
    const Icon = expanded ? FolderOpen : Folder
    const id = folderId(name)
    // The last place is under all that the folder holds.
    const last =
      index === folders.length - 1 && mark?.id === id && mark.side === "bottom"
    return (
      <li
        key={name}
        ref={name === fresh ? reveal : undefined}
        className="relative"
      >
        <Place
          id={id}
          fixed={fixed}
          mark={last ? null : mark}
          className="flex items-center"
        >
          {({ attributes, listeners }) => (
            <>
              {picked && (
                <Checkbox
                  aria-label={`All pages in ${name}`}
                  className="ml-2"
                  disabled={!inside.length}
                  checked={
                    inside.length > 0 &&
                    (ticked === inside.length ||
                      (ticked > 0 && "indeterminate"))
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
                {...attributes}
                {...listeners}
                type="button"
                aria-expanded={expanded}
                disabled={searching}
                className={cn(row, "font-medium select-none")}
                onClick={() => setFolder(name, !expanded)}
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
              {canMove && !picked && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <IconButton
                      label={`Options of ${name}`}
                      className="shrink-0 text-muted-foreground"
                    >
                      <Ellipsis />
                    </IconButton>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    // The field for the name takes the focus instead.
                    onCloseAutoFocus={(event) => event.preventDefault()}
                  >
                    {canRename && (
                      <DropdownMenuItem
                        // Without the projects, a name in use goes unnoticed.
                        disabled={!projects}
                        onSelect={() => setNaming({ from: name, name })}
                      >
                        <Pencil /> Rename
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuItem
                      disabled={inside.length < 2 || searching}
                      onSelect={() => void sort(folder)}
                    >
                      <ArrowDownAZ /> Sort A to Z
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      disabled={searching}
                      onSelect={() => removeFolder(folder)}
                    >
                      <FolderX /> Remove folder, keep pages
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </>
          )}
        </Place>
        {expanded && (
          <ul className="ml-4 border-l pl-2">
            {inside.map(pageRow)}
            {!inside.length && (
              <li className="px-2 py-1.5 text-xs text-muted-foreground">
                Empty. Drag pages here.
              </li>
            )}
          </ul>
        )}
        {last && <Line side="bottom" />}
      </li>
    )
  }

  const draggedFolder = dragged === null ? null : folderOf(dragged)
  const draggedPage = pages.find(
    (page): page is SubPage => page.slug !== null && page.slug === dragged
  )
  const stop = () => {
    setDragged(null)
    setMark(null)
  }

  return (
    <DndContext
      id="bio-pages"
      sensors={sensors}
      collisionDetection={collision}
      onDragStart={({ active }) => setDragged(String(active.id))}
      onDragMove={(event) => {
        const next = markOf(event)
        const shown = next && dropAt(all, String(event.active.id), next)
        setMark((before) =>
          !shown
            ? null
            : before?.id === next.id && before.side === next.side
              ? before
              : next
        )
      }}
      onDragCancel={stop}
      onDragEnd={(event) => {
        stop()
        const at = markOf(event)
        if (at) void drop(String(event.active.id), at)
      }}
    >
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
      <ul ref={list} className="h-96 min-h-24 shrink overflow-y-auto">
        {!searching && !picked && (
          <li>
            <Place id={MAIN} fixed mark={mark}>
              {() => (
                <button
                  type="button"
                  aria-current={slug === null || undefined}
                  className={cn(row, slug === null && "bg-accent")}
                  onClick={() => go(null)}
                >
                  Main page
                </button>
              )}
            </Place>
          </li>
        )}
        {loose.map(pageRow)}
        {folders.map(folderRow)}
        {searching && !first && (
          <li className="px-2 py-6 text-center text-sm text-muted-foreground">
            No page matches.
          </li>
        )}
      </ul>
      {canMove && (
        <div className="shrink-0 space-y-1 border-t pt-2">
          {picked ? (
            <>
              <div className="flex items-center gap-2">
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
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Button
                  variant="outline"
                  disabled={busy || !picked.size}
                  onClick={() => void choosePhoto(true)}
                >
                  Main page’s photo
                </Button>
                <Button
                  variant="outline"
                  disabled={busy || !picked.size}
                  onClick={() => void choosePhoto(false)}
                >
                  Their own photo
                </Button>
              </div>
            </>
          ) : naming ? (
            <form
              className="flex items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                void saveName()
              }}
            >
              <Input
                autoFocus
                aria-label="Name of the folder"
                aria-invalid={taken || undefined}
                placeholder="Name of the folder"
                autoComplete="off"
                maxLength={50}
                className="min-w-0 flex-1"
                value={naming.name}
                onChange={(e) => setNaming({ ...naming, name: e.target.value })}
              />
              <Button
                type="button"
                variant="ghost"
                onClick={() => setNaming(null)}
              >
                Cancel
              </Button>
              <Button type="submit" className="w-24" disabled={!typed || taken}>
                {naming.from ? "Rename" : "Create"}
              </Button>
            </form>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <Place id={NEW_FOLDER} fixed mark={mark}>
                {() => (
                  <Button
                    variant="ghost"
                    className="w-full justify-start px-2"
                    onClick={() => setNaming({ name: "" })}
                  >
                    <FolderPlus /> New folder
                  </Button>
                )}
              </Place>
              <Button
                variant="ghost"
                className="w-full justify-start px-2"
                onClick={() => setPicked(new Set())}
              >
                <ListChecks /> Change several
              </Button>
            </div>
          )}
          <p className="px-2 text-xs text-muted-foreground">
            {taken
              ? "This name is already in use."
              : naming?.slug
                ? `/${naming.slug} goes in the new folder.`
                : picked
                  ? "Tick the pages, then choose where they go or which photo they show."
                  : "Drag pages and folders to put them in order."}
          </p>
        </div>
      )}
      {createPortal(
        // The list moves with a transform, which would shift what is fixed.
        <DragOverlay dropAnimation={null} modifiers={besidePointer}>
          {(draggedPage || draggedFolder !== null) && (
            <span className="inline-flex max-w-56 items-center gap-2 rounded-md border bg-popover px-2.5 py-1.5 text-sm text-popover-foreground shadow-lg">
              {draggedFolder !== null && (
                <Folder className="size-4 shrink-0 text-muted-foreground" />
              )}
              <span className="truncate">
                {draggedFolder ?? `/${draggedPage?.slug}`}
              </span>
            </span>
          )}
        </DragOverlay>,
        document.body
      )}
    </DndContext>
  )
}
