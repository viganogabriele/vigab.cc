"use client"

import { useQueryClient } from "@tanstack/react-query"
import {
  Code,
  Download,
  Ellipsis,
  FileCodeCorner,
  FileText,
  History,
  KeyRound,
  ListChecks,
  LockKeyhole,
  LogOut,
  Menu,
  Plus,
  Puzzle,
  QrCode,
  Search,
  SearchX,
  Settings,
  SlidersHorizontal,
  Star,
  Tag,
  Unlink,
  Upload,
  Webhook,
  X,
} from "lucide-react"
import dynamic from "next/dynamic"
import { useEffect, useState } from "react"
import { toast } from "sonner"
import { useDebounce } from "use-debounce"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  Table,
  TableBody,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { refreshLinks } from "@/hooks/platform"
import { useAllTags, useUrls } from "@/hooks/urls"
import { failure } from "@/hooks/use-action"
import type { Role } from "@/lib/auth"
import { type NewLink, takeNewLink } from "@/lib/new-link"
import type { UrlRecord, UrlsQueryParams } from "@/lib/schemas"
import { siteIcon } from "@/lib/site-url"
import { cn, getTagColor } from "@/lib/utils"
import { IGNORE_COOKIE } from "@/lib/visits"
import type { BioTarget } from "./bio/editor"
import { request } from "./bio/editor/api"
import { readPlace } from "./bio/editor/place"
import { bioQuery } from "./bio/editor/query"
import { BioEditorSkeleton } from "./bio/editor/skeleton"
import { BulkBar } from "./bulk-bar"
import { CreateUrlDialog } from "./create-url-dialog"
import { DeleteUrlDialog } from "./delete-url-dialog"
import { useDomain } from "./domain-provider"
import { EditUrlDialog } from "./edit-url-dialog"
import { IconButton } from "./icon-button"
import { PaginationControls } from "./pagination"
import { ProjectFilter } from "./project-filter"
import { type SiteNotice, SiteNotices } from "./site-notices"
import { Badge } from "./ui/badge"
import { Checkbox } from "./ui/checkbox"
import { Toggle } from "./ui/toggle"
import { MobileRow, UrlRecordRow } from "./url-record-row"

// A tab left open during a deploy asks for files that no longer exist.
function ReloadNotice() {
  useEffect(() => {
    toast.error("This part of the dashboard could not be loaded.", {
      // Many parts can be missing at once: one notice is enough.
      id: "reload",
      duration: Number.POSITIVE_INFINITY,
      action: { label: "Reload", onClick: () => window.location.reload() },
    })
  }, [])
  return null
}

const loadBioEditor = () =>
  import("./bio/editor").then(
    (editor) => editor.BioEditor,
    () => ReloadNotice
  )
const BioEditor = dynamic(loadBioEditor, {
  ssr: false,
  loading: () => <BioEditorSkeleton />,
})
const Insights = dynamic(
  () =>
    import("./insights").then(
      (insights) => insights.Insights,
      () => ReloadNotice
    ),
  {
    ssr: false,
    loading: () => (
      <div aria-busy="true" className="h-96 animate-pulse rounded-xl bg-card" />
    ),
  }
)
const QrCodeDialog = dynamic(
  () =>
    import("./qr-code-dialog").then(
      (dialog) => dialog.QrCodeDialog,
      () => ReloadNotice
    ),
  { ssr: false }
)

const DirectQrDialog = dynamic(
  () =>
    import("./direct-qr-dialog").then(
      (dialog) => dialog.DirectQrDialog,
      () => ReloadNotice
    ),
  { ssr: false }
)

// Closed when the dashboard opens: they come right after it, so the list is
// there sooner and they still open at once.
const AnalyticsDialog = dynamic(
  () =>
    import("./analytics-dialog").then(
      (dialog) => dialog.AnalyticsDialog,
      () => ReloadNotice
    ),
  { ssr: false }
)
const ApiTokensDialog = dynamic(
  () =>
    import("./api-tokens-dialog").then(
      (dialog) => dialog.ApiTokensDialog,
      () => ReloadNotice
    ),
  { ssr: false }
)
const HistoryDialog = dynamic(
  () =>
    import("./history-dialog").then(
      (dialog) => dialog.HistoryDialog,
      () => ReloadNotice
    ),
  { ssr: false }
)
const ImportLinksDialog = dynamic(
  () =>
    import("./import-links-dialog").then(
      (dialog) => dialog.ImportLinksDialog,
      () => ReloadNotice
    ),
  { ssr: false }
)
const FilesDialog = dynamic(
  () =>
    import("./library-dialogs").then(
      (dialog) => dialog.FilesDialog,
      () => ReloadNotice
    ),
  { ssr: false }
)
const MissingCodesDialog = dynamic(
  () =>
    import("./library-dialogs").then(
      (dialog) => dialog.MissingCodesDialog,
      () => ReloadNotice
    ),
  { ssr: false }
)
const ToolsDialog = dynamic(
  () =>
    import("./tools-dialog").then(
      (dialog) => dialog.ToolsDialog,
      () => ReloadNotice
    ),
  { ssr: false }
)
const PasswordDialog = dynamic(
  () =>
    import("./account-forms").then(
      (dialog) => dialog.PasswordDialog,
      () => ReloadNotice
    ),
  { ssr: false }
)
const WebhooksDialog = dynamic(
  () =>
    import("./webhooks-dialog").then(
      (dialog) => dialog.WebhooksDialog,
      () => ReloadNotice
    ),
  { ssr: false }
)

export interface DashboardProps {
  user?: { name: string; email: string }
  userRole?: Role
  readUrls: boolean
  writeUrls: boolean
  readBio: boolean
  writeBio: boolean
  manageTokens?: boolean
  authEnabled?: boolean
  /** Signed in with the password of the account, which can be changed. */
  ownPassword?: boolean
  /** Where the program that runs this site can be read and copied. */
  source: string
  notices?: readonly SiteNotice[]
}

type Section = "links" | "bio" | "insights"

/** Keeps the open section in the address, so that a reload comes back to it. */
function useSectionAddress(section: Section, first: Section) {
  useEffect(() => {
    const write = () => {
      const url = new URL(window.location.href)
      if (section === first) url.searchParams.delete("section")
      else url.searchParams.set("section", section)
      if (url.href === window.location.href) return
      // The router adds its own part, and must hear of the new address.
      const { bioDepth } = window.history.state ?? {}
      window.history.replaceState({ bioDepth }, "", url)
    }
    write()
    // Back closes a panel of the editor, with the address of that moment.
    window.addEventListener("popstate", write)
    return () => window.removeEventListener("popstate", write)
  }, [section, first])
}

export function Dashboard({
  start,
  ...props
}: DashboardProps & {
  /** Section in the address, as it was written there. */
  start?: string
}) {
  const first: Section = props.readUrls ? "links" : "bio"
  const [section, setSection] = useState<Section>(
    start === "bio" && props.readBio
      ? "bio"
      : start === "insights" && props.readUrls
        ? "insights"
        : first
  )
  const [opened, setOpened] = useState<Section[]>([section])
  const [bioTarget, setBioTarget] = useState<BioTarget>()
  const [creating, setCreating] = useState<NewLink & { open: boolean }>({
    open: false,
  })
  const create = (link: NewLink = {}) => setCreating({ ...link, open: true })
  const client = useQueryClient()
  useEffect(() => {
    if (props.readBio)
      void client.prefetchQuery(bioQuery(props.readUrls, readPlace()?.slug))
  }, [client, props.readBio, props.readUrls])
  const { writeUrls } = props
  useEffect(() => {
    const link = writeUrls && takeNewLink()
    if (link) setCreating({ ...link, open: true })
  }, [writeUrls])
  useSectionAddress(section, first)
  const show = (next: Section) => {
    if (!opened.includes(next)) setOpened([...opened, next])
    // The links stay mounted, so nothing else refreshes old data.
    if (next === "links" && section !== "links")
      for (const key of ["urls", "tags", "projects"])
        void client.refetchQueries(
          { queryKey: [key], type: "active", stale: true },
          { cancelRefetch: false }
        )
    setSection(next)
  }
  // The sections stay mounted, so filters and drafts survive the switch.
  return (
    <div
      data-dashboard
      className="container mx-auto flex flex-col gap-3 p-3 sm:gap-6 sm:p-6"
    >
      <DashboardHeader
        {...props}
        section={section}
        show={show}
        create={() => create()}
      />
      <SiteNotices notices={props.notices ?? []} />
      {props.readUrls && (
        <div hidden={section !== "links"}>
          <ShortLinks
            {...props}
            create={create}
            openBio={
              props.readBio
                ? (url) => {
                    setBioTarget({ urlId: url.id, page: url.bio[0].page })
                    show("bio")
                  }
                : undefined
            }
          />
        </div>
      )}
      {opened.includes("insights") && (
        <div hidden={section !== "insights"}>
          <Insights canWrite={props.writeUrls} />
        </div>
      )}
      {props.readBio && opened.includes("bio") && (
        <div hidden={section !== "bio"}>
          <BioEditor
            {...props}
            target={bioTarget}
            targetDone={() => setBioTarget(undefined)}
          />
        </div>
      )}
      <CreateUrlDialog
        open={creating.open}
        start={creating}
        onOpenChange={(open) =>
          // The fields stay until the dialog has closed.
          setCreating((prev) => ({ ...prev, open }))
        }
        onSuccess={() => refreshLinks(client)}
      />
    </div>
  )
}

/** The same in every section, so nothing at the top moves between them. */
function DashboardHeader({
  section,
  show,
  create,
  readUrls,
  readBio,
  writeUrls,
  writeBio,
  user,
  userRole = "admin",
  manageTokens,
  authEnabled = true,
  ownPassword,
  source,
}: DashboardProps & {
  section: Section
  show: (section: Section) => void
  create: () => void
}) {
  const domain = useDomain()
  const [dialog, setDialog] = useState<
    "tokens" | "webhooks" | "tools" | "password"
  >()
  const [ignored, setIgnored] = useState(false)
  useEffect(
    () => setIgnored(document.cookie.includes(`${IGNORE_COOKIE}=1`)),
    []
  )
  const ignoreMe = (ignore: boolean) => {
    // biome-ignore lint/suspicious/noDocumentCookie: Safari has no Cookie Store
    document.cookie = `${IGNORE_COOKIE}=1; path=/; samesite=lax; max-age=${ignore ? 31_536_000 : 0}`
    setIgnored(ignore)
    toast.success(
      ignore
        ? "Your visits from this browser are not counted any more."
        : "Your visits from this browser count again."
    )
  }
  const sections: { value: Section; label: string }[] = [
    ...(readUrls ? [{ value: "links" as const, label: "Links" }] : []),
    ...(readBio ? [{ value: "bio" as const, label: "Bio" }] : []),
    ...(readUrls ? [{ value: "insights" as const, label: "Insights" }] : []),
  ]
  const settings = (
    <>
      {manageTokens && (
        <>
          <DropdownMenuItem onSelect={() => setDialog("tokens")}>
            <KeyRound />
            API tokens
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setDialog("webhooks")}>
            <Webhook />
            Messages and webhooks
          </DropdownMenuItem>
        </>
      )}
      {ownPassword && (
        <DropdownMenuItem onSelect={() => setDialog("password")}>
          <LockKeyhole />
          Change password
        </DropdownMenuItem>
      )}
      <DropdownMenuItem onSelect={() => setDialog("tools")}>
        <Puzzle />
        Shorten from anywhere
      </DropdownMenuItem>
      <DropdownMenuCheckboxItem
        checked={ignored}
        onCheckedChange={(checked) => ignoreMe(checked === true)}
      >
        Do not count my visits
      </DropdownMenuCheckboxItem>
    </>
  )
  const readOnly = !writeUrls && !writeBio
  const account = user && `${user.email || user.name}, ${userRole}`
  // Icons side by side on large screens, one menu on small ones.
  const links = [
    {
      label: "Source code",
      href: source,
      icon: <Code />,
    },
    { label: "API docs", href: "/api", icon: <FileCodeCorner /> },
  ]
  return (
    <header className="flex h-9 items-center gap-3">
      <div className="flex items-center gap-2.5">
        {/* biome-ignore lint/performance/noImgElement: already the right size */}
        <img src={siteIcon(64)} alt="" className="size-8 shrink-0 rounded-md" />
        <h1 className="text-lg font-semibold tracking-tight max-sm:sr-only">
          {domain}
        </h1>
      </div>
      <span aria-hidden="true" className="h-5 w-px bg-border max-sm:hidden" />
      <nav aria-label="Dashboard" className="flex items-center gap-1">
        {sections.map(({ value, label }) => {
          const current = value === section
          return (
            <Button
              key={value}
              size="sm"
              variant="ghost"
              aria-pressed={current}
              className={
                current
                  ? "bg-accent dark:hover:bg-accent"
                  : "text-muted-foreground"
              }
              onClick={() => show(value)}
              {...(value === "bio" && {
                onPointerEnter: loadBioEditor,
                onFocus: loadBioEditor,
              })}
            >
              {label}
            </Button>
          )
        })}
      </nav>
      <div className="ml-auto flex items-center gap-1">
        {readOnly && (
          <Badge
            variant="secondary"
            className="mr-1 text-xs uppercase max-md:hidden"
          >
            {userRole}, read-only
          </Badge>
        )}
        <div className="flex items-center gap-1 text-muted-foreground max-md:hidden">
          {links.map(({ label, href, icon }) => (
            <IconButton key={href} asChild size="icon" label={label}>
              <a href={href} target="_blank" rel="noopener noreferrer">
                {icon}
              </a>
            </IconButton>
          ))}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <IconButton size="icon" label="Settings and tools">
                <Settings />
              </IconButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">{settings}</DropdownMenuContent>
          </DropdownMenu>
        </div>
        {writeUrls && (
          <Button
            aria-label="New short link"
            className="mx-1 max-md:size-9 max-md:p-0"
            onClick={create}
          >
            <Plus />
            <span className="max-md:hidden">New short link</span>
          </Button>
        )}
        {authEnabled && (
          <form method="post" action="/auth/logout" className="max-md:hidden">
            <IconButton
              type="submit"
              size="icon"
              className="text-muted-foreground"
              label={account ? `Logout (${account})` : "Logout"}
            >
              <LogOut />
            </IconButton>
          </form>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <IconButton size="icon" className="md:hidden" label="Menu">
              <Menu />
            </IconButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent className="md:hidden">
            {(account || readOnly) && (
              <>
                <DropdownMenuLabel>
                  {account ?? userRole}
                  {readOnly && ", read-only"}
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
              </>
            )}
            {settings}
            <DropdownMenuSeparator />
            {links.map(({ label, href, icon }) => (
              <DropdownMenuItem key={href} asChild>
                <a href={href} target="_blank" rel="noopener noreferrer">
                  {icon}
                  {label}
                </a>
              </DropdownMenuItem>
            ))}
            {authEnabled && (
              <>
                <DropdownMenuSeparator />
                <form method="post" action="/auth/logout">
                  <DropdownMenuItem asChild>
                    <button type="submit" className="w-full">
                      <LogOut />
                      Logout
                    </button>
                  </DropdownMenuItem>
                </form>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <ApiTokensDialog
        open={dialog === "tokens"}
        onOpenChange={() => setDialog(undefined)}
      />
      <WebhooksDialog
        open={dialog === "webhooks"}
        onOpenChange={() => setDialog(undefined)}
      />
      <PasswordDialog
        open={dialog === "password"}
        onOpenChange={() => setDialog(undefined)}
      />
      <ToolsDialog
        open={dialog === "tools"}
        onOpenChange={() => setDialog(undefined)}
      />
    </header>
  )
}

/**
 * As tall as the list it stands for: rows of the table, cards on small screens,
 * then the pagination. A shorter one makes the page grow when the links arrive.
 */
function ListSkeleton({ rows }: { rows: number }) {
  return (
    <div aria-busy="true" className="animate-pulse space-y-4">
      <output className="sr-only">Loading…</output>
      <div
        aria-hidden
        className="flex flex-col max-lg:gap-3 lg:border-t-40 lg:border-transparent"
      >
        {Array.from({ length: rows }, (_, row) => (
          <div
            // biome-ignore lint/suspicious/noArrayIndexKey: identical placeholders
            key={row}
            className="flex items-center max-lg:h-37 max-lg:rounded-lg max-lg:border max-lg:px-3 lg:h-12.25 lg:border-b"
          >
            <div className="h-4 w-full rounded-md bg-muted" />
          </div>
        ))}
      </div>
      {/* Stacked below 48rem, one line above. */}
      <div aria-hidden className="h-27 md:h-9" />
    </div>
  )
}

function ShortLinks({
  writeUrls: canWrite,
  openBio,
  create,
}: DashboardProps & {
  openBio?: (url: UrlRecord) => void
  create: (link?: NewLink) => void
}) {
  const [desktop, setDesktop] = useState(false)
  useEffect(() => {
    const media = window.matchMedia("(min-width: 64rem)")
    const update = () => setDesktop(media.matches)
    update()
    media.addEventListener("change", update)
    return () => media.removeEventListener("change", update)
  }, [])
  const domain = useDomain()
  const [searchInput, setSearchInput] = useState("")
  const [debouncedSearch] = useDebounce(searchInput, 300)
  const [qp, setQueryParams] = useState<UrlsQueryParams>({
    page: 1,
    limit: 10,
    sortBy: "created_at",
    sortOrder: "desc",
  })

  // A pasted "https://links.example.com/code" should find the link with that code.
  const typed = debouncedSearch.trim()
  const ownLink = typed.replace(/^https?:\/\//i, "")
  const prefix = `${domain}/`
  const search = ownLink.toLowerCase().startsWith(prefix.toLowerCase())
    ? ownLink.slice(prefix.length)
    : typed

  const { urls, pagination, loading, updating, error, refetch } = useUrls(
    { ...qp, search: search || undefined },
    { keepPrevious: true }
  )
  const { tags: allTags } = useAllTags()
  const client = useQueryClient()
  const refresh = () => refreshLinks(client)

  // Deleting the last row of the last page leaves it empty: step back.
  const lastPage = Math.max(1, pagination?.totalPages ?? 1)
  useEffect(() => {
    if (!pagination || updating) return
    setQueryParams((prev) =>
      (prev.page ?? 1) > lastPage ? { ...prev, page: lastPage } : prev
    )
  }, [pagination, updating, lastPage])

  const [dialog, setDialog] = useState<
    "import" | "missing" | "files" | "direct-qr"
  >()
  const closeDialog = () => setDialog(undefined)
  const [history, setHistory] = useState<{ shortCode?: string }>()
  /** The links chosen for one change, also from other pages of the list. */
  const [chosen, setChosen] = useState<Map<number, string>>()
  const [editing, setEditing] = useState<UrlRecord>()
  const [deleting, setDeleting] = useState<UrlRecord>()
  const [analyticsDialog, setAnalyticsDialog] = useState<{
    open: boolean
    url?: UrlRecord
  }>({ open: false })
  const [qrDialog, setQrDialog] = useState<{
    open: boolean
    url?: UrlRecord
    aliasCode?: string
  }>({ open: false })

  const handleStarredToggle = () => {
    setQueryParams((prev) => ({
      ...prev,
      customOnly: !prev.customOnly,
      page: 1,
    }))
  }

  const handleTagFilter = (tag: string) => {
    setQueryParams((prev) => ({
      ...prev,
      tag: tag === "__all__" ? undefined : tag,
      page: 1,
    }))
  }

  const handleSortChange = (value: string) => {
    const [sortBy, sortOrder] = value.split("-") as [
      UrlsQueryParams["sortBy"],
      UrlsQueryParams["sortOrder"],
    ]
    setQueryParams((prev) => ({
      ...prev,
      sortBy,
      sortOrder,
      page: 1,
    }))
  }

  const handlePageChange = (page: number) => {
    setQueryParams((prev) => ({ ...prev, page }))
  }
  const handleLimitChange = (limit: number) => {
    setQueryParams((prev) => ({ ...prev, limit, page: 1 }))
  }

  const handleToggleStar = async (url: UrlRecord) => {
    try {
      await request(`urls/${encodeURIComponent(url.short_code)}`, "PATCH", {
        is_starred: !url.is_starred,
      })
      refresh()
    } catch {
      toast.error("Failed to update star")
    }
  }

  const archive = async (url: UrlRecord, archived = !url.archived_at) => {
    try {
      await request(`urls/${encodeURIComponent(url.short_code)}`, "PATCH", {
        archived,
      })
      refresh()
      toast.success(
        archived
          ? "Archived. The link keeps working."
          : "Back in the list of links",
        { action: { label: "Undo", onClick: () => archive(url, !archived) } }
      )
    } catch (error) {
      failure(error)
    }
  }

  const clearFilters = () => {
    setQueryParams((prev) => ({
      ...prev,
      tag: undefined,
      customOnly: false,
      brokenOnly: false,
      bio: undefined,
      project: undefined,
      archived: undefined,
      page: 1,
    }))
  }

  const currentSort = `${qp.sortBy}-${qp.sortOrder}`
  const activeTag = qp.tag
  const activeFilters = [
    activeTag,
    qp.customOnly,
    qp.brokenOnly,
    qp.bio,
    qp.project,
    qp.archived,
  ].filter(Boolean).length
  const filtered = Boolean(search || activeFilters)
  const rowProps = {
    canWrite,
    search,
    chosen: chosen && {
      has: (id: number) => chosen.has(id),
      toggle: (url: UrlRecord) => {
        const next = new Map(chosen)
        if (!next.delete(url.id)) next.set(url.id, url.short_code)
        setChosen(next)
      },
    },
    onDelete: setDeleting,
    onHistory: (url: UrlRecord) => setHistory({ shortCode: url.short_code }),
    onArchive: archive,
    onProject: (project: string) =>
      setQueryParams((prev) => ({ ...prev, project, page: 1 })),
    onEdit: setEditing,
    onQrCode: (url: UrlRecord) => setQrDialog({ open: true, url }),
    onToggleStar: handleToggleStar,
    onBio: openBio,
    onAnalytics: (url: UrlRecord) => setAnalyticsDialog({ open: true, url }),
    onTag: handleTagFilter,
  }

  // In a row on large screens, in the panel on the others. Every control has
  // room for its longest option, so choosing one never moves the others.
  const mainFilters = (
    <>
      <Select value={currentSort} onValueChange={handleSortChange}>
        <SelectTrigger
          aria-label="Sort links"
          className="w-full max-xl:col-span-2 xl:w-44"
        >
          <SelectValue placeholder="Sort by" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="created_at-desc">Newest First</SelectItem>
          <SelectItem value="created_at-asc">Oldest First</SelectItem>
          <SelectItem value="updated_at-desc">Recently Updated</SelectItem>
          <SelectItem value="click_count-desc">Most Clicks</SelectItem>
          <SelectItem value="click_count-asc">Least Clicks</SelectItem>
          <SelectItem value="short_code-asc">Short Code A-Z</SelectItem>
          <SelectItem value="short_code-desc">Short Code Z-A</SelectItem>
        </SelectContent>
      </Select>
      <ProjectFilter
        value={qp.project}
        onChange={(project) =>
          setQueryParams((prev) => ({ ...prev, project, page: 1 }))
        }
        className="min-w-0 xl:w-40"
      />
      <div className="relative min-w-0 xl:w-44">
        <Select
          value={activeTag ?? "__all__"}
          onValueChange={handleTagFilter}
          disabled={!allTags.length && !activeTag}
        >
          <SelectTrigger
            aria-label="Filter by tag"
            className={cn(
              "w-full",
              // The clear button takes the place of the arrow.
              activeTag && "[&>svg:last-child]:invisible"
            )}
          >
            <Tag className="size-4" />
            <SelectValue placeholder="All tags" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="__all__">All tags</SelectItem>
            {allTags.map((tag) => (
              <SelectItem key={tag} value={tag}>
                <span
                  className="mr-2 inline-block size-2 rounded-full"
                  style={{ backgroundColor: getTagColor(tag).border }}
                />
                {tag}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {activeTag && (
          <button
            type="button"
            className="absolute top-1/2 right-2 grid size-6 -translate-y-1/2 place-items-center rounded-sm text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
            onClick={() => handleTagFilter("__all__")}
            aria-label="Clear tag filter"
          >
            <X className="size-4" />
          </button>
        )}
      </div>
    </>
  )
  const moreFilters = (
    <>
      <Select
        value={qp.bio ?? "all"}
        onValueChange={(value) =>
          setQueryParams((prev) => ({
            ...prev,
            page: 1,
            bio:
              value === "all" ? undefined : (value as UrlsQueryParams["bio"]),
          }))
        }
      >
        <SelectTrigger aria-label="Filter by Bio usage" className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">All links</SelectItem>
          <SelectItem value="visible">On your bio</SelectItem>
          <SelectItem value="hidden">Hidden in bio</SelectItem>
          <SelectItem value="excluded">Not in bio</SelectItem>
        </SelectContent>
      </Select>
      <Select
        value={qp.archived ?? "active"}
        onValueChange={(value) =>
          setQueryParams((prev) => ({
            ...prev,
            page: 1,
            archived:
              value === "active"
                ? undefined
                : (value as UrlsQueryParams["archived"]),
          }))
        }
      >
        <SelectTrigger aria-label="Archived links" className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="active">Not archived</SelectItem>
          <SelectItem value="only">Archived only</SelectItem>
          <SelectItem value="included">With archived</SelectItem>
        </SelectContent>
      </Select>
      <Toggle
        pressed={qp.customOnly ?? false}
        onPressedChange={handleStarredToggle}
        variant="outline"
        className="data-[state=on]:*:[svg]:fill-yellow-300 data-[state=on]:*:[svg]:stroke-yellow-300"
      >
        <Star className="size-4" />
        Starred only
      </Toggle>
      <Toggle
        pressed={qp.brokenOnly ?? false}
        onPressedChange={(brokenOnly) =>
          setQueryParams((prev) => ({ ...prev, brokenOnly, page: 1 }))
        }
        variant="outline"
      >
        <Unlink className="size-4" />
        Broken only
      </Toggle>
    </>
  )

  return (
    <>
      <Card className="max-sm:gap-3 max-sm:py-3">
        <CardHeader className="max-sm:grid-rows-1 max-sm:items-center max-sm:px-3">
          <CardTitle>Your links</CardTitle>
          <CardDescription className="max-sm:hidden">
            Each link has one primary address and any number of aliases that
            open the same destination
          </CardDescription>
          <CardAction className="max-sm:row-span-1 sm:-mt-2.5">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <IconButton
                  size="icon"
                  className="text-muted-foreground"
                  label="More about your links"
                >
                  <Ellipsis />
                </IconButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                {canWrite && (
                  <DropdownMenuItem
                    onSelect={() => setChosen(chosen ?? new Map())}
                  >
                    <ListChecks />
                    Choose several links
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem onSelect={() => setHistory({})}>
                  <History />
                  History and deleted links
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setDialog("missing")}>
                  <SearchX />
                  Addresses that lead nowhere
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => setDialog("direct-qr")}>
                  <QrCode />
                  QR code without a link
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setDialog("files")}>
                  <FileText />
                  PDF files
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                {canWrite && (
                  <DropdownMenuItem onSelect={() => setDialog("import")}>
                    <Upload />
                    Import links from CSV
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem asChild>
                  <a href="/api/export/links" download>
                    <Download />
                    Export links as CSV
                  </a>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <a href="/api/export/analytics" download>
                    <Download />
                    Export statistics as CSV
                  </a>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </CardAction>
        </CardHeader>
        <CardContent className="space-y-4 max-sm:px-3">
          {/* Filters */}
          <div className="flex items-center gap-2">
            <div className="relative min-w-0 flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                type="search"
                aria-label="Search links"
                placeholder="Search links…"
                value={searchInput}
                onChange={(e) => {
                  setSearchInput(e.target.value)
                  setQueryParams((prev) => ({ ...prev, page: 1 }))
                }}
                className="pl-9"
              />
            </div>
            <div className="flex gap-2 max-xl:hidden">{mainFilters}</div>
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  variant="outline"
                  aria-label={
                    activeFilters
                      ? `Sort and filter (${activeFilters} active)`
                      : "Sort and filter"
                  }
                  className="relative max-sm:size-9 max-sm:p-0"
                >
                  <SlidersHorizontal />
                  <span className="max-sm:hidden">Filters</span>
                  {activeFilters > 0 && (
                    <span className="absolute -top-1.5 -right-1.5 grid size-4 place-items-center rounded-full bg-primary text-[10px] text-primary-foreground tabular-nums">
                      {activeFilters}
                    </span>
                  )}
                </Button>
              </PopoverTrigger>
              <PopoverContent
                align="end"
                aria-label="Sort and filter"
                className="grid w-88 max-w-[calc(100vw-1.5rem)] grid-cols-2 gap-2"
              >
                <div className="contents xl:hidden">{mainFilters}</div>
                {moreFilters}
                <Button
                  variant="ghost"
                  className="col-span-2 text-muted-foreground"
                  disabled={!activeFilters}
                  onClick={clearFilters}
                >
                  Clear filters
                </Button>
              </PopoverContent>
            </Popover>
          </div>

          {/* Table */}
          {loading ? (
            <ListSkeleton rows={qp.limit ?? 10} />
          ) : error && urls.length === 0 ? (
            <div className="flex flex-col items-center gap-3 py-6 text-muted-foreground">
              Your links could not be loaded.
              <Button variant="outline" onClick={() => refetch()}>
                Try again
              </Button>
            </div>
          ) : urls.length === 0 ? (
            <div className="flex flex-col items-center gap-3 py-6 text-muted-foreground">
              {filtered ? (
                <>
                  No links match these filters.
                  <Button
                    variant="outline"
                    onClick={() => {
                      setSearchInput("")
                      clearFilters()
                    }}
                  >
                    Clear filters
                  </Button>
                </>
              ) : (
                "No links yet. Create your first one to get started."
              )}
            </div>
          ) : (
            <>
              <div
                aria-busy={updating}
                className={cn("transition-opacity", updating && "opacity-60")}
              >
                {!desktop ? (
                  <div className="flex flex-col gap-3">
                    {urls.map((url) => (
                      <MobileRow key={url.id} url={url} {...rowProps} />
                    ))}
                  </div>
                ) : (
                  <Table className="table-fixed">
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-12">
                          {chosen ? (
                            <span className="grid size-8 place-items-center">
                              <Checkbox
                                aria-label="Choose every link on this page"
                                checked={urls.every(({ id }) => chosen.has(id))}
                                onCheckedChange={(checked) => {
                                  const next = new Map(chosen)
                                  for (const { id, short_code } of urls)
                                    if (checked === true)
                                      next.set(id, short_code)
                                    else next.delete(id)
                                  setChosen(next)
                                }}
                              />
                            </span>
                          ) : (
                            <span className="sr-only">Starred</span>
                          )}
                        </TableHead>
                        <TableHead className="w-[28%]">Short link</TableHead>
                        <TableHead className="w-[13%]">Tags</TableHead>
                        <TableHead>Destination</TableHead>
                        <TableHead className="w-28">Created</TableHead>
                        <TableHead className="w-20 text-right">
                          Clicks
                        </TableHead>
                        <TableHead className="w-40 text-right">
                          Actions
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {urls.map((url) => (
                        <UrlRecordRow key={url.id} url={url} {...rowProps} />
                      ))}
                    </TableBody>
                  </Table>
                )}
              </div>{" "}
              {/* Pagination */}
              {pagination && (
                <PaginationControls
                  {...pagination}
                  onPageChange={handlePageChange}
                  onLimitChange={handleLimitChange}
                />
              )}
            </>
          )}
          {chosen && (
            <BulkBar
              codes={[...chosen.values()]}
              archived={qp.archived === "only"}
              onDone={() => setChosen(undefined)}
            />
          )}
        </CardContent>
      </Card>

      <ImportLinksDialog
        open={dialog === "import"}
        onOpenChange={closeDialog}
        onImported={refresh}
      />
      <MissingCodesDialog
        open={dialog === "missing"}
        canWrite={canWrite}
        onOpenChange={closeDialog}
        onCreate={(link) => {
          closeDialog()
          create(link)
        }}
      />
      <FilesDialog
        open={dialog === "files"}
        canWrite={canWrite}
        onOpenChange={closeDialog}
        onCreate={(link) => {
          closeDialog()
          create(link)
        }}
      />
      {dialog === "direct-qr" && (
        <DirectQrDialog open onOpenChange={closeDialog} />
      )}
      <HistoryDialog
        open={!!history}
        shortCode={history?.shortCode}
        canWrite={canWrite}
        onClose={() => setHistory(undefined)}
      />

      <EditUrlDialog
        url={editing}
        onClose={() => setEditing(undefined)}
        onSuccess={() => {
          refresh()
          setEditing(undefined)
        }}
      />

      <DeleteUrlDialog
        url={deleting}
        onClose={() => setDeleting(undefined)}
        onDeleted={() => {
          refresh()
          setDeleting(undefined)
        }}
      />

      <AnalyticsDialog
        open={analyticsDialog.open}
        shortCode={analyticsDialog.url?.short_code}
        onClose={() => setAnalyticsDialog((prev) => ({ ...prev, open: false }))}
        onQrCode={(aliasCode) => {
          setAnalyticsDialog({ open: false })
          setQrDialog({ open: true, url: analyticsDialog.url, aliasCode })
        }}
        onEdit={
          canWrite
            ? () => {
                setAnalyticsDialog({ open: false })
                setEditing(analyticsDialog.url)
              }
            : undefined
        }
      />

      {qrDialog.url && (
        <QrCodeDialog
          open={qrDialog.open}
          url={qrDialog.url}
          aliasCode={qrDialog.aliasCode}
          canWrite={canWrite}
          onOpenChange={(open) =>
            setQrDialog((prev) => ({
              ...prev,
              open,
              aliasCode: open ? prev.aliasCode : undefined,
            }))
          }
        />
      )}
    </>
  )
}
