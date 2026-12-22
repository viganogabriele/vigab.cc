"use client"

import { SiGithub as Github } from "@icons-pack/react-simple-icons"
import { type QueryClient, useQueryClient } from "@tanstack/react-query"
import {
  Download,
  Ellipsis,
  FileCodeCorner,
  KeyRound,
  LogOut,
  Menu,
  Plus,
  Search,
  SlidersHorizontal,
  Star,
  Tag,
  Unlink,
  Upload,
  X,
} from "lucide-react"
import dynamic from "next/dynamic"
import Image from "next/image"
import { useEffect, useState } from "react"
import { toast } from "sonner"
import { useDebounce } from "use-debounce"
import logo from "@/assets/logo.png"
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
import { useAllTags, useUrls } from "@/hooks/urls"
import type { Role } from "@/lib/auth"
import type { UrlRecord, UrlsQueryParams } from "@/lib/schemas"
import { cn, getTagColor } from "@/lib/utils"
import { AnalyticsDialog } from "./analytics-dialog"
import { ApiTokensDialog } from "./api-tokens-dialog"
import type { BioTarget } from "./bio/editor"
import { bioQuery } from "./bio/editor/query"
import { BioEditorSkeleton } from "./bio/editor/skeleton"
import { CreateUrlDialog } from "./create-url-dialog"
import { DeleteUrlDialog } from "./delete-url-dialog"
import { useDomain } from "./domain-provider"
import { EditUrlDialog } from "./edit-url-dialog"
import { IconButton } from "./icon-button"
import { ImportLinksDialog } from "./import-links-dialog"
import { LINK_QUERIES } from "./link-status"
import { PaginationControls } from "./pagination"
import { Badge } from "./ui/badge"
import { Toggle } from "./ui/toggle"
import { MobileRow, UrlRecordRow } from "./url-record-row"

// A tab left open during a deploy asks for files that no longer exist.
function ReloadNotice() {
  useEffect(() => {
    toast.error("This part of the dashboard could not be loaded.", {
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
const QrCodeDialog = dynamic(
  () =>
    import("./qr-code-dialog").then(
      (dialog) => dialog.QrCodeDialog,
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
}

export function Dashboard(props: DashboardProps) {
  const [bio, setBio] = useState(!props.readUrls)
  const [bioOpened, setBioOpened] = useState(!props.readUrls)
  const [bioTarget, setBioTarget] = useState<BioTarget>()
  const [creating, setCreating] = useState(false)
  const client = useQueryClient()
  useEffect(() => {
    if (props.readBio) void client.prefetchQuery(bioQuery(props.readUrls))
  }, [client, props.readBio, props.readUrls])
  const show = (next: boolean) => {
    if (next) setBioOpened(true)
    // The links stay mounted, so nothing else refreshes old data.
    else if (bio)
      for (const key of ["urls", "tags"])
        void client.refetchQueries(
          { queryKey: [key], type: "active", stale: true },
          { cancelRefetch: false }
        )
    setBio(next)
  }
  // Both sections stay mounted, so filters and drafts survive the switch.
  return (
    <div
      data-dashboard
      className="container mx-auto flex flex-col gap-3 p-3 sm:gap-6 sm:p-6"
    >
      <DashboardHeader
        {...props}
        bio={bio}
        show={show}
        create={() => setCreating(true)}
      />
      {props.readUrls && (
        <div hidden={bio}>
          <ShortLinks
            {...props}
            openBio={
              props.readBio
                ? (url) => {
                    setBioTarget({ urlId: url.id, page: url.bio[0].page })
                    show(true)
                  }
                : undefined
            }
          />
        </div>
      )}
      {props.readBio && bioOpened && (
        <div hidden={!bio}>
          <BioEditor
            {...props}
            target={bioTarget}
            targetDone={() => setBioTarget(undefined)}
          />
        </div>
      )}
      <CreateUrlDialog
        open={creating}
        onOpenChange={setCreating}
        onSuccess={() => refreshLinks(client)}
      />
    </div>
  )
}

function refreshLinks(client: QueryClient) {
  for (const key of LINK_QUERIES)
    void client.invalidateQueries({ queryKey: [key] })
}

/** The same in every section, so nothing at the top moves between them. */
function DashboardHeader({
  bio,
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
}: DashboardProps & {
  bio: boolean
  show: (bio: boolean) => void
  create: () => void
}) {
  const domain = useDomain()
  const [tokensOpen, setTokensOpen] = useState(false)
  const sections = [
    ...(readUrls ? [{ value: "links", label: "Short Links" }] : []),
    ...(readBio ? [{ value: "bio", label: "Bio" }] : []),
  ]
  const readOnly = !writeUrls && !writeBio
  const account = user && `${user.email || user.name} · ${userRole}`
  // Icons side by side on large screens, one menu on small ones.
  const links = [
    {
      label: "Source code on GitHub",
      href: "https://github.com/viganogabriele/vigab.cc",
      icon: <Github />,
    },
    { label: "API docs", href: "/api", icon: <FileCodeCorner /> },
  ]
  return (
    <header className="flex h-9 items-center gap-3">
      <div className="flex items-center gap-2.5">
        {/* The file has a wide white margin around the mark. */}
        <span className="size-8 shrink-0 overflow-hidden rounded-md bg-white">
          <Image src={logo} alt="" className="size-full scale-140" />
        </span>
        <h1 className="text-lg font-semibold tracking-tight max-sm:sr-only">
          {domain}
        </h1>
      </div>
      <span aria-hidden="true" className="h-5 w-px bg-border max-sm:hidden" />
      <nav aria-label="Dashboard" className="flex items-center gap-1">
        {sections.map(({ value, label }) => {
          const current = (value === "bio") === bio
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
              onClick={() => show(value === "bio")}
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
            {userRole} · Read-only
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
          {manageTokens && (
            <IconButton
              size="icon"
              label="API tokens"
              onClick={() => setTokensOpen(true)}
            >
              <KeyRound />
            </IconButton>
          )}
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
          <IconButton
            asChild
            size="icon"
            className="text-muted-foreground max-md:hidden"
            label={account ? `Logout (${account})` : "Logout"}
          >
            <a href="/auth/logout">
              <LogOut />
            </a>
          </IconButton>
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
                  {readOnly && " · Read-only"}
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
              </>
            )}
            {manageTokens && (
              <DropdownMenuItem onSelect={() => setTokensOpen(true)}>
                <KeyRound />
                API tokens
              </DropdownMenuItem>
            )}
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
                <DropdownMenuItem asChild>
                  <a href="/auth/logout">
                    <LogOut />
                    Logout
                  </a>
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <ApiTokensDialog open={tokensOpen} onOpenChange={setTokensOpen} />
    </header>
  )
}

function ShortLinks({
  writeUrls: canWrite,
  openBio,
}: DashboardProps & { openBio?: (url: UrlRecord) => void }) {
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

  // A pasted "https://vigab.cc/code" should find the link with that code.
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

  const [importOpen, setImportOpen] = useState(false)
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
      const response = await fetch(`/api/urls/${url.short_code}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_starred: !url.is_starred }),
      })
      if (!response.ok) throw new Error("Request failed")
      refresh()
    } catch {
      toast.error("Failed to update star")
    }
  }

  const clearFilters = () => {
    setQueryParams((prev) => ({
      ...prev,
      tag: undefined,
      customOnly: false,
      brokenOnly: false,
      bio: undefined,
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
  ].filter(Boolean).length
  const filtered = Boolean(search || activeFilters)
  const rowProps = {
    canWrite,
    search,
    onDelete: setDeleting,
    onEdit: setEditing,
    onQrCode: (url: UrlRecord) => setQrDialog({ open: true, url }),
    onToggleStar: handleToggleStar,
    onBio: openBio,
    onAnalytics: (url: UrlRecord) => setAnalyticsDialog({ open: true, url }),
    onTag: handleTagFilter,
  }

  // In a row on large screens, behind a button on the others. Every control has
  // room for its longest option, so choosing one never moves the others.
  const filters = (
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
        <SelectTrigger
          aria-label="Filter by Bio usage"
          className="w-full xl:w-38"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">All links</SelectItem>
          <SelectItem value="visible">On your bio</SelectItem>
          <SelectItem value="hidden">Hidden in bio</SelectItem>
          <SelectItem value="excluded">Not in bio</SelectItem>
        </SelectContent>
      </Select>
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
                  label="Import and export"
                >
                  <Ellipsis />
                </IconButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                {canWrite && (
                  <>
                    <DropdownMenuItem onSelect={() => setImportOpen(true)}>
                      <Upload />
                      Import links from CSV
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                  </>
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
            <div className="flex gap-2 max-xl:hidden">{filters}</div>
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  variant="outline"
                  aria-label={
                    activeFilters
                      ? `Sort and filter (${activeFilters} active)`
                      : "Sort and filter"
                  }
                  className="relative max-sm:size-9 max-sm:p-0 xl:hidden"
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
                className="grid w-88 max-w-[calc(100vw-1.5rem)] grid-cols-2 gap-2 xl:hidden"
              >
                {filters}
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
            <div aria-busy="true" className="animate-pulse divide-y">
              <output className="sr-only">Loading…</output>
              {Array.from({ length: qp.limit ?? 10 }, (_, row) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: identical placeholders
                <div key={row} aria-hidden className="flex h-12 items-center">
                  <div className="h-4 w-full rounded-md bg-muted" />
                </div>
              ))}
            </div>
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
                          <span className="sr-only">Starred</span>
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
        </CardContent>
      </Card>

      <ImportLinksDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        onImported={refresh}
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
