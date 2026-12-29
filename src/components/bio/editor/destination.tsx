import { useMutation, useQueryClient } from "@tanstack/react-query"
import {
  ChartNoAxesColumn,
  Link2,
  Loader2,
  Scissors,
  TriangleAlert,
  Unlink,
} from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import { useDebounce } from "use-debounce"
import { AnalyticsDialog } from "@/components/analytics-dialog"
import { LinkStatus } from "@/components/link-status"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { useUrls } from "@/hooks/urls"
import { URLRecord, type UrlRecord } from "@/lib/schemas"
import { displayCode, displayUrl } from "@/lib/utils"
import { request } from "./api"
import { Field } from "./fields"
import { type Block, normalizeDestination } from "./model"

type Target = Pick<Block, "url_id" | "short_code" | "direct_url" | "opaque">
type Props = {
  block: Block
  /** The short link in use, for those who can see it. */
  link?: UrlRecord
  problem?: string
  readUrls: boolean
  writeUrls: boolean
  optional?: boolean
  hint?: string
  onChange: (target: Partial<Target>, tag?: string) => void
}

function Picker({
  select,
}: {
  select: (url: { id: number; short_code: string }) => void
}) {
  const [search, setSearch] = useState("")
  const [debounced] = useDebounce(search, 250)
  const { urls, loading } = useUrls({
    search: debounced || undefined,
    page: 1,
    limit: 8,
  })
  return (
    <div className="space-y-2 rounded-lg border p-2">
      <Input
        type="search"
        aria-label="Search your short links"
        placeholder="Search your short links"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      <ul className="max-h-60 overflow-y-auto">
        {urls.map((url) => (
          <li key={url.id}>
            <button
              type="button"
              className="w-full min-w-0 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
              onClick={() => select(url)}
            >
              <span className="block font-medium">
                {displayCode(url.short_code)}
              </span>
              <span className="block truncate text-xs text-muted-foreground">
                {url.original_url}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {!urls.length && (
        <p className="px-2 pb-1 text-xs text-muted-foreground">
          {loading ? "Loading…" : "No short links found."}
        </p>
      )}
    </div>
  )
}

/** Where a short link leads, whether it works, and its statistics. */
function ShortLinkDetails({
  link,
  problem,
  writeUrls,
}: {
  link: UrlRecord
  problem?: string
  writeUrls: boolean
}) {
  const [open, setOpen] = useState(false)
  return (
    <div className="space-y-2">
      <p className="truncate text-xs text-muted-foreground">
        <span title={link.original_url}>
          Opens {displayUrl(link.original_url)}
        </span>
        {link.aliases.length > 0 &&
          `, also ${link.aliases.map((alias) => displayCode(alias)).join(", ")}`}
      </p>
      <div className="flex min-w-0 items-center justify-between gap-2">
        <LinkStatus
          url={link}
          canWrite={writeUrls}
          note={`Saved at once, everywhere ${displayCode(link.short_code)} is used. To hide only this card, use Visibility.`}
        />
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => setOpen(true)}
        >
          <ChartNoAxesColumn /> Statistics
        </Button>
      </div>
      {problem && (
        <p className="flex gap-2 rounded-md bg-amber-500/15 px-3 py-2 text-xs text-amber-200">
          <TriangleAlert className="size-3.5 shrink-0" /> {problem}
        </p>
      )}
      <AnalyticsDialog
        open={open}
        shortCode={link.short_code}
        onClose={() => setOpen(false)}
      />
    </div>
  )
}

export function Destination({
  block,
  link,
  problem,
  readUrls,
  writeUrls,
  optional,
  hint,
  onChange,
}: Props) {
  const client = useQueryClient()
  const [picking, setPicking] = useState(
    readUrls && !optional && !block.direct_url
  )
  const shorten = useMutation({
    mutationFn: async (url: string) =>
      URLRecord.parse(await request("urls", "POST", { url })),
    onSuccess: (url) => {
      onChange({
        url_id: url.id,
        short_code: url.short_code,
        direct_url: null,
        opaque: false,
      })
      void client.invalidateQueries({ queryKey: ["urls"] })
      void client.invalidateQueries({ queryKey: ["tags"] })
      toast.success(`Now going through ${displayCode(url.short_code)}`)
    },
    onError: (error) => toast.error(error.message),
  })

  if (block.opaque || block.url_id)
    return (
      <div className="space-y-1.5">
        <span className="text-sm text-muted-foreground">Destination</span>
        <div className="flex items-center h-9 gap-2 rounded-md border bg-input/10 pr-0.5 pl-3 text-sm">
          <Link2 className="size-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1 truncate">
            {block.opaque
              ? "Private short link"
              : (block.short_code ?? link?.short_code)
                ? displayCode((block.short_code ?? link?.short_code) as string)
                : "Short link"}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() =>
              onChange({
                url_id: null,
                short_code: null,
                direct_url: null,
                opaque: false,
              })
            }
          >
            <Unlink /> Change
          </Button>
        </div>
        {link && (
          <ShortLinkDetails
            link={link}
            problem={problem}
            writeUrls={writeUrls}
          />
        )}
      </div>
    )

  const href = normalizeDestination(block.direct_url ?? "")
  const canShorten = writeUrls && !!href && /^https?:\/\//i.test(href)
  return (
    <div className="space-y-2">
      <Field label={optional ? "Link (optional)" : "Destination"} hint={hint}>
        {(id) => (
          <Input
            id={id}
            inputMode="url"
            autoComplete="off"
            placeholder="example.com, name@example.com, +39…"
            value={block.direct_url ?? ""}
            onChange={(e) =>
              onChange({ direct_url: e.target.value || null }, "direct_url")
            }
            onBlur={() => {
              if (href !== block.direct_url)
                onChange({ direct_url: href }, "direct_url")
            }}
          />
        )}
      </Field>
      <div className="flex flex-wrap gap-2">
        {canShorten && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={shorten.isPending}
            onClick={() => shorten.mutate(href)}
          >
            {shorten.isPending ? (
              <Loader2 className="animate-spin" />
            ) : (
              <Scissors />
            )}
            Make it a short link
          </Button>
        )}
        {readUrls && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-expanded={picking}
            onClick={() => setPicking(!picking)}
          >
            <Link2 /> Use a short link
          </Button>
        )}
      </div>
      {canShorten && !picking && (
        <p className="text-xs text-muted-foreground">
          A short link can have a click limit, a password, an end date and
          detailed statistics.
        </p>
      )}
      {readUrls && picking && (
        <Picker
          select={(url) => {
            setPicking(false)
            onChange({
              url_id: url.id,
              short_code: url.short_code,
              direct_url: null,
              opaque: false,
            })
          }}
        />
      )}
    </div>
  )
}
