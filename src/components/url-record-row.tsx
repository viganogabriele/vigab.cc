import {
  Archive,
  ArchiveRestore,
  ChartColumn,
  Copy,
  CornerDownRight,
  Edit,
  Ellipsis,
  Eye,
  EyeOff,
  Folder,
  History,
  Pointer,
  QrCode,
  Shuffle,
  Split,
  Star,
  StickyNote,
  Trash2,
  Unlink,
} from "lucide-react"
import { copyToClipboard } from "@/lib/clipboard"
import { splitCode } from "@/lib/codes"
import { isBroken } from "@/lib/link-access"
import type { UrlRecord } from "@/lib/schemas"
import {
  displayCode,
  displayUrl,
  makeShortUrl,
  relativeTime,
} from "@/lib/utils"
import { useDomain } from "./domain-provider"
import { LinkStatus } from "./link-status"
import { TagChip } from "./tag-chip"
import { Badge } from "./ui/badge"
import { Button } from "./ui/button"
import { Checkbox } from "./ui/checkbox"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu"
import { TableCell, TableRow } from "./ui/table"

// Keep repeated row controls lightweight when switching pages.
function IconButton({
  label,
  ...props
}: React.ComponentProps<typeof Button> & { label: string }) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      title={label}
      aria-label={label}
      {...props}
    />
  )
}

/** Aliases named in a row; the others are summed up as "+N". */
const VISIBLE_ALIASES = 2

export type UrlRecordRowProps = {
  url: UrlRecord
  canWrite: boolean
  /** Current search, so a link found through an alias shows that alias. */
  search?: string
  /** While choosing links, a checkbox takes the place of the star. */
  chosen?: { has: (id: number) => boolean; toggle: (url: UrlRecord) => void }
  onDelete: (url: UrlRecord) => void
  onHistory: (url: UrlRecord) => void
  onArchive: (url: UrlRecord) => void
  onProject: (project: string) => void
  onEdit: (url: UrlRecord) => void
  onQrCode: (url: UrlRecord) => void
  onToggleStar: (url: UrlRecord) => void
  /** Opens the bio editor on the block that uses the link. */
  onBio?: (url: UrlRecord) => void
  onAnalytics: (url: UrlRecord) => void
  onTag: (tag: string) => void
}

/** Extra facts next to the status of a link. */
function AccessBadges({ url }: { url: UrlRecord }) {
  return (
    <>
      {url.targets.length > 0 && (
        <Badge
          variant="secondary"
          title="Rules that send some visitors elsewhere"
        >
          <Split className="h-3 w-3" />
          {url.targets.length}
        </Badge>
      )}
      {url.variants.length > 0 && (
        <Badge variant="secondary" title="Destinations that share the clicks">
          <Shuffle className="h-3 w-3" />
          {url.variants.length}
        </Badge>
      )}
      {url.notes && (
        <Badge variant="secondary" title={url.notes}>
          <StickyNote className="h-3 w-3" />
          <span className="sr-only">Notes</span>
        </Badge>
      )}
      {url.archived_at && (
        <Badge variant="outline" title="It still works">
          <Archive className="h-3 w-3" />
          Archived
        </Badge>
      )}
      {isBroken(url) && (
        <Badge
          variant="destructive"
          title={`Checked ${url.checked_at?.toLocaleString()}`}
        >
          <Unlink className="h-3 w-3" />
          {url.check_error}
          {url.check_status !== null && ` (${url.check_status})`}
        </Badge>
      )}
    </>
  )
}

function StarButton({
  url,
  canWrite,
  chosen,
  onToggleStar,
}: Pick<UrlRecordRowProps, "url" | "canWrite" | "chosen" | "onToggleStar">) {
  if (chosen)
    return (
      <span className="grid size-8 place-items-center">
        <Checkbox
          aria-label={`Choose ${displayCode(url.short_code)}`}
          checked={chosen.has(url.id)}
          onCheckedChange={() => chosen.toggle(url)}
        />
      </span>
    )
  return (
    <IconButton
      label={url.is_starred ? "Remove star" : "Add star"}
      aria-pressed={url.is_starred}
      disabled={!canWrite}
      onClick={() => onToggleStar(url)}
    >
      <Star
        className={
          url.is_starred
            ? "fill-yellow-400 stroke-yellow-500"
            : "text-muted-foreground"
        }
      />
    </IconButton>
  )
}

/** Read from the bio itself, unlike a tag, so it is always true. */
function BioBadge({ url, onBio }: Pick<UrlRecordRowProps, "url" | "onBio">) {
  if (!url.bio.length) return null
  const visible = url.bio.some((use) => use.visible)
  const content = (
    <>
      {visible ? <Eye /> : <EyeOff />}
      {visible ? "On your bio" : "Hidden in bio"}
    </>
  )
  if (!onBio) return <Badge variant="outline">{content}</Badge>
  return (
    <Badge
      asChild
      variant="outline"
      className={visible ? undefined : "text-muted-foreground"}
    >
      <button
        type="button"
        title="Open it in the bio editor"
        className="transition-colors hover:bg-accent"
        onClick={() => onBio(url)}
      >
        {content}
      </button>
    </Badge>
  )
}

function Tags({ url, onTag, onBio, onProject }: UrlRecordRowProps) {
  return (
    <div className="flex flex-wrap gap-1 empty:hidden [&>button]:max-w-full">
      <BioBadge url={url} onBio={onBio} />
      {url.project && (
        <Badge asChild variant="outline" className="max-w-40">
          <button
            type="button"
            title={`Show the project ${url.project}`}
            className="transition-colors hover:bg-accent"
            onClick={() => onProject(url.project as string)}
          >
            <Folder />
            <span className="truncate">{url.project}</span>
          </button>
        </Badge>
      )}
      {url.tags.map((tag) => (
        <TagChip key={tag} tag={tag} onClick={() => onTag(tag)} />
      ))}
    </div>
  )
}

function ShortLink({ url, canWrite, search, onAnalytics }: UrlRecordRowProps) {
  const domain = useDomain()
  const query = search?.toLowerCase()
  const matches = (alias: string) =>
    Number(Boolean(query) && alias.toLowerCase().includes(query as string))
  const aliases = url.aliases.toSorted((a, b) => matches(b) - matches(a))
  const hidden = aliases.length - VISIBLE_ALIASES
  const { host, path } = splitCode(url.short_code)
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <div className="flex min-w-0 items-center gap-1">
        <a
          href={makeShortUrl(domain, url)}
          target="_blank"
          rel="noopener noreferrer"
          title={makeShortUrl(domain, url)}
          className="truncate font-mono text-blue-400 hover:underline"
        >
          <span className="opacity-60">{host ?? domain}/</span>
          {path}
        </a>
        <IconButton
          label="Copy short link"
          onClick={() => copyToClipboard(makeShortUrl(domain, url))}
        >
          <Copy />
        </IconButton>
      </div>
      {aliases.length > 0 && (
        <button
          type="button"
          onClick={() => onAnalytics(url)}
          title="Clicks, copy and QR code of every alias"
          className="flex w-fit max-w-full items-center gap-1.5 rounded-sm text-xs text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2"
        >
          <CornerDownRight className="size-3 shrink-0" />
          <span className="shrink-0">
            {aliases.length === 1 ? "Alias" : "Aliases"}
          </span>
          <span className="truncate font-mono text-foreground/80">
            {aliases.slice(0, VISIBLE_ALIASES).map(displayCode).join(", ")}
          </span>
          {hidden > 0 && <span className="shrink-0">+{hidden} more</span>}
        </button>
      )}
      <div className="flex flex-wrap items-center gap-1">
        <LinkStatus url={url} canWrite={canWrite} />
        <AccessBadges url={url} />
      </div>
    </div>
  )
}

function Destination({ url }: Pick<UrlRecordRowProps, "url">) {
  return (
    <div className="flex min-w-0 items-center gap-1">
      <a
        href={url.original_url}
        title={url.original_url}
        target="_blank"
        rel="noopener noreferrer"
        className="truncate text-sm text-muted-foreground hover:text-foreground hover:underline"
      >
        {displayUrl(url.original_url)}
      </a>
      <IconButton
        label="Copy destination"
        onClick={() => copyToClipboard(url.original_url)}
      >
        <Copy />
      </IconButton>
    </div>
  )
}

function Actions({
  url,
  canWrite,
  onAnalytics,
  onQrCode,
  onEdit,
  onDelete,
  onHistory,
  onArchive,
}: UrlRecordRowProps) {
  return (
    <div className="flex items-center justify-end gap-1">
      <IconButton
        label="Clicks and statistics"
        onClick={() => onAnalytics(url)}
      >
        <ChartColumn />
      </IconButton>
      <IconButton label="QR code" onClick={() => onQrCode(url)}>
        <QrCode />
      </IconButton>
      {canWrite && (
        <IconButton label="Edit link and aliases" onClick={() => onEdit(url)}>
          <Edit />
        </IconButton>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <IconButton label="More">
            <Ellipsis />
          </IconButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => onHistory(url)}>
            <History />
            History
          </DropdownMenuItem>
          {canWrite && (
            <>
              <DropdownMenuItem onSelect={() => onArchive(url)}>
                {url.archived_at ? <ArchiveRestore /> : <Archive />}
                {url.archived_at ? "Restore from the archive" : "Archive"}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => onDelete(url)}>
                <Trash2 className="stroke-destructive" />
                Delete
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

export function MobileRow(props: UrlRecordRowProps) {
  const { url } = props
  return (
    <div className="flex min-w-0 flex-col gap-2 rounded-md border p-3">
      <div className="flex min-w-0 items-start gap-1">
        <div className="min-w-0 flex-1">
          <ShortLink {...props} />
        </div>
        <StarButton {...props} />
      </div>
      <Tags {...props} />
      <Destination url={url} />
      <div className="flex flex-wrap items-center justify-between gap-x-2 border-t pt-2">
        <span className="flex items-center gap-1 text-xs text-muted-foreground">
          <button
            type="button"
            className="flex items-center gap-1 rounded-sm underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-2"
            onClick={() => props.onAnalytics(url)}
          >
            <Pointer className="size-3" />
            {url.click_count} {url.click_count === 1 ? "click" : "clicks"}
          </button>
          · {url.created_at.toLocaleDateString()}
        </span>
        <Actions {...props} />
      </div>
    </div>
  )
}

export function UrlRecordRow(props: UrlRecordRowProps) {
  const { url } = props
  return (
    <TableRow>
      <TableCell>
        <StarButton {...props} />
      </TableCell>
      <TableCell>
        <ShortLink {...props} />
      </TableCell>
      <TableCell>
        <Tags {...props} />
      </TableCell>
      <TableCell>
        <Destination url={url} />
      </TableCell>
      <TableCell className="text-muted-foreground">
        <span title={url.created_at.toLocaleString()}>
          {url.created_at.toLocaleDateString()}
        </span>
      </TableCell>
      <TableCell className="text-right">
        <button
          type="button"
          className="rounded-sm font-medium tabular-nums underline-offset-4 hover:underline focus-visible:outline-2"
          title={`See the statistics. Last click: ${relativeTime(url.last_clicked_at)}`}
          onClick={() => props.onAnalytics(url)}
        >
          {url.click_count}
        </button>
      </TableCell>
      <TableCell>
        <Actions {...props} />
      </TableCell>
    </TableRow>
  )
}
