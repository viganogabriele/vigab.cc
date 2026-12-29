import { useQueryClient } from "@tanstack/react-query"
import {
  ArrowLeft,
  Briefcase,
  CalendarClock,
  CalendarDays,
  ChartNoAxesColumn,
  CirclePlay,
  Clock,
  Copy,
  Cpu,
  Eraser,
  FileText,
  Grid3x3,
  Heading,
  ImageIcon,
  Images,
  Link2,
  ListOrdered,
  Loader2,
  MapPin,
  MessageCircleQuestion,
  MoveHorizontal,
  Package,
  QrCode,
  Rotate3d,
  Rss,
  Search,
  SquareSplitHorizontal,
  SquareTerminal,
  Timer,
  Type,
} from "lucide-react"
import { useState } from "react"
import { useDebounce } from "use-debounce"
import { useDomain } from "@/components/domain-provider"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { useUrls } from "@/hooks/urls"
import { useAction } from "@/hooks/use-action"
import { parseEmbed } from "@/lib/bio-embeds"
import { displayCode } from "@/lib/utils"
import { isSafeHref } from "@/lib/validations"
import { MAX_FILE_MB, uploadFile } from "./api"
import { BlockGlyph, Choice, Field } from "./fields"
import {
  type Block,
  describeLink,
  emptyItem,
  looksLikeLink,
  newBlock,
  normalizeDestination,
  type Service,
  serviceHref,
  services,
} from "./model"

export type Placement = "link" | "social"

const otherBlocks = [
  ["section", "Heading", "Split the page into parts", Heading],
  ["text", "Text", "A short note", Type],
  ["contributions", "GitHub activity", "Your last year on GitHub", Grid3x3],
  ["location", "Location", "Your city on a globe, with its time", MapPin],
  ["stats", "Numbers", "Stars, clicks or your own numbers", ChartNoAxesColumn],
  ["now", "Now", "What you are up to, with its date", Clock],
  ["tech", "Technologies", "A row of logos", Cpu],
  ["activity", "Releases", "The latest of a GitHub repository", Package],
  ["terminal", "Terminal", "Visitors type a command", SquareTerminal],
  ["experience", "Experience", "A job, a role or your studies", Briefcase],
  ["image", "Image", "With or without a link", ImageIcon],
  ["copy", "Copy text", "A handle or a code to copy", Copy],
  ["gallery", "Gallery", "Pictures to swipe through", Images],
  ["carousel", "3D carousel", "Pictures on a ring to spin", Rotate3d],
  [
    "compare",
    "Before and after",
    "Two pictures, with a line to drag",
    SquareSplitHorizontal,
  ],
  ["scratch", "Scratch card", "A surprise under silver foil", Eraser],
  ["marquee", "Running text", "Phrases that never stop", MoveHorizontal],
  ["faq", "Questions", "Answers that open when pressed", MessageCircleQuestion],
  ["list", "List", "Prices, a menu or a program", ListOrdered],
  ["event", "Event", "With date, place and “Add to calendar”", CalendarDays],
  ["qr", "QR code", "Opens this page or a link, to scan", QrCode],
  ["countdown", "Countdown", "To a launch or an event", Timer],
  [
    "embed",
    "Video or music",
    "YouTube, Vimeo, Spotify, SoundCloud…",
    CirclePlay,
  ],
  ["embed", "Map", "Google Maps or OpenStreetMap", MapPin],
  ["embed", "Booking", "Cal.com or Calendly", CalendarClock],
  ["feed", "Latest posts", "From YouTube, GitHub or a blog", Rss],
] as const

const tile =
  "flex min-w-0 items-center gap-3 rounded-lg border bg-input/10 p-2 text-left text-sm outline-none transition-colors hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50"
const glyph = "grid size-9 shrink-0 place-items-center rounded-md bg-muted"

type Props = {
  placement: Placement
  readUrls: boolean
  /** `open` goes straight to the new block's own fields. */
  add: (block: Block, open: boolean) => void
}

/** One field for everything: paste a link, or type to find what to add. */
export function AddDialog({
  open,
  close,
  ...props
}: Props & { open: boolean; close: () => void }) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <DialogContent className="flex max-h-[min(44rem,calc(100dvh-2rem))] flex-col gap-4 sm:max-w-xl">
        <AddContent {...props} />
      </DialogContent>
    </Dialog>
  )
}

function AddContent({ placement, readUrls, add }: Props) {
  const client = useQueryClient()
  const [text, setText] = useState("")
  const [service, setService] = useState<Service | null>(null)
  const [showAll, setShowAll] = useState(false)
  const iconsOnly = placement === "social"
  const domain = useDomain()
  const [uploading, run] = useAction()
  const addFile = (file: File | undefined) =>
    file &&
    run(async () => {
      const { url } = await uploadFile(file)
      void client.invalidateQueries({ queryKey: ["files"] })
      add(
        newBlock({
          direct_url: new URL(url, `https://${domain}`).href,
          title: file.name.replace(/\.pdf$/i, "").slice(0, 80),
          subtitle: "PDF",
          icon_key: "download",
        }),
        true
      )
    })

  if (service)
    return (
      <ServiceForm
        service={service}
        placement={placement}
        back={() => setService(null)}
        add={add}
      />
    )

  const query = text.trim().toLowerCase()
  const href = looksLikeLink(text) ? normalizeDestination(text) : null
  const matches = (...words: string[]) =>
    words.some((word) => word.toLowerCase().includes(query))
  const foundServices = services.filter(({ label }) => matches(label))
  // The most common ones come first; the rest would only be in the way.
  const shortened = !query && !showAll && !iconsOnly
  const foundBlocks = iconsOnly
    ? []
    : otherBlocks.filter(([, label, hint]) => matches(label, hint))

  const addLink = (block_type: Placement) => {
    if (href && isSafeHref(href))
      add(
        newBlock({ block_type, direct_url: href, ...describeLink(href) }),
        false
      )
  }
  const addOther = (block_type: (typeof otherBlocks)[number][0]) =>
    add(
      newBlock({
        block_type,
        title: block_type === "section" ? "New section" : "",
        content:
          block_type === "location"
            ? Intl.DateTimeFormat().resolvedOptions().timeZone
            : null,
        bento_size:
          block_type === "image"
            ? "2x2"
            : [
                  "experience",
                  "faq",
                  "gallery",
                  "list",
                  "carousel",
                  "compare",
                  "marquee",
                ].includes(block_type)
              ? "4x1"
              : "2x1",
        icon_key: block_type === "experience" ? "briefcase" : null,
        extra:
          block_type === "faq" || block_type === "list"
            ? { items: [{ ...emptyItem }] }
            : null,
      }),
      true
    )

  return (
    <>
      <DialogHeader>
        <DialogTitle>
          {iconsOnly ? "Add an icon under your name" : "Add to your page"}
        </DialogTitle>
        <DialogDescription className="sr-only">
          Paste a link, or search for what to add.
        </DialogDescription>
      </DialogHeader>
      <form
        className="relative"
        onSubmit={(e) => {
          e.preventDefault()
          if (href) addLink(placement)
          else if (!query) return
          else if (foundBlocks[0]) addOther(foundBlocks[0][0])
          else if (foundServices[0]) setService(foundServices[0])
        }}
      >
        <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="search"
          autoFocus
          aria-label="Paste a link, or search"
          placeholder="Paste a link, or search"
          autoComplete="off"
          className="h-10 pl-10"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </form>

      <div className="relative -mr-4 -ml-2 min-h-0 flex-1 space-y-5 overflow-y-auto pt-1 pr-1.5 pb-1 pl-2 [scrollbar-gutter:stable]">
        {href ? (
          <FoundLink
            href={href}
            placement={placement}
            add={addLink}
            addPlayer={
              !iconsOnly && parseEmbed(href)
                ? () =>
                    add(
                      newBlock({
                        block_type: "embed",
                        direct_url: href,
                        ...describeLink(href),
                        // Its guess would be the id of the video.
                        subtitle: null,
                      }),
                      false
                    )
                : null
            }
          />
        ) : (
          <>
            {foundBlocks.length > 0 && (
              <div className="grid gap-2 sm:grid-cols-2">
                {foundBlocks.map(([type, label, hint, Icon]) => (
                  <button
                    key={label}
                    type="button"
                    className={tile}
                    onClick={() => addOther(type)}
                  >
                    <span className={glyph}>
                      <Icon className="size-4" />
                    </span>
                    <span className="min-w-0">
                      <span className="block font-medium">{label}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {hint}
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            )}
            {!iconsOnly && matches("PDF file", "document, menu, flyer") && (
              <label
                className={`${tile} focus-within:ring-[3px] focus-within:ring-ring/50`}
              >
                <span className={glyph}>
                  {uploading ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <FileText className="size-4" />
                  )}
                </span>
                <span className="min-w-0">
                  <span className="block font-medium">PDF file</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    A menu, a flyer or a CV, up to {MAX_FILE_MB} MB
                  </span>
                </span>
                <input
                  type="file"
                  accept="application/pdf,.pdf"
                  className="sr-only"
                  disabled={uploading}
                  onChange={(e) => {
                    void addFile(e.target.files?.[0])
                    e.target.value = ""
                  }}
                />
              </label>
            )}
            {foundServices.length > 0 && (
              <section className="space-y-2">
                <h3 className="text-xs font-medium text-muted-foreground">
                  Contacts and social
                </h3>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {foundServices
                    .slice(0, shortened ? 9 : undefined)
                    .map((item) => (
                      <button
                        key={item.label}
                        type="button"
                        className={tile}
                        onClick={() => setService(item)}
                      >
                        <span className={glyph}>
                          <BlockGlyph name={item.icon} />
                        </span>
                        <span className="truncate font-medium">
                          {item.label}
                        </span>
                      </button>
                    ))}
                </div>
                {shortened && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setShowAll(true)}
                  >
                    Show all {services.length}
                  </Button>
                )}
              </section>
            )}
            {readUrls && (
              <ShortLinks
                search={text.trim()}
                pick={(url) =>
                  add(
                    newBlock({
                      block_type: placement,
                      url_id: url.id,
                      short_code: url.short_code,
                      ...describeLink(url.original_url),
                    }),
                    false
                  )
                }
              />
            )}
            {!readUrls && !foundBlocks.length && !foundServices.length && (
              <p className="py-6 text-center text-sm text-muted-foreground">
                Nothing found. To add a link, paste its whole address.
              </p>
            )}
          </>
        )}
      </div>
    </>
  )
}

function FoundLink({
  href,
  placement,
  add,
  addPlayer,
}: {
  href: string
  placement: Placement
  add: (placement: Placement) => void
  /** Set when the link can open inside the page. */
  addPlayer: (() => void) | null
}) {
  if (!isSafeHref(href))
    return (
      <p role="alert" className="text-sm text-destructive">
        This address does not work. Use a web, email or phone link.
      </p>
    )
  const { title, subtitle, icon_key } = describeLink(href)
  const choices: [Placement, string][] = [
    ["link", "Add as a card"],
    ["social", "Add as an icon"],
  ]
  return (
    <div className="space-y-3 rounded-lg border p-3">
      <div className="flex items-center gap-3">
        <span className={glyph}>
          <BlockGlyph name={icon_key} />
        </span>
        <span className="min-w-0 text-sm">
          <span className="block truncate font-medium">{title}</span>
          <span className="block truncate text-xs text-muted-foreground">
            {subtitle ?? href}
          </span>
        </span>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        {choices.map(([value, label]) => (
          <Button
            key={value}
            type="button"
            variant={value === placement ? "default" : "outline"}
            onClick={() => add(value)}
          >
            {label}
          </Button>
        ))}
        {addPlayer && (
          <Button
            type="button"
            variant="outline"
            className="sm:col-span-2"
            onClick={addPlayer}
          >
            Open it inside the page
          </Button>
        )}
      </div>
    </div>
  )
}

function ServiceForm({
  service,
  placement: initial,
  back,
  add,
}: {
  service: Service
  placement: Placement
  back: () => void
  add: Props["add"]
}) {
  const [typed, setTyped] = useState("")
  const [placement, setPlacement] = useState(initial)
  const href = serviceHref(service, typed)
  const prefix = service.base.replace(/^https:\/\/|^(mailto|tel|sms):/, "")
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault()
        if (!href) return
        add(
          newBlock({
            block_type: placement,
            direct_url: href,
            ...describeLink(href),
            title: service.label,
            icon_key: service.icon,
          }),
          false
        )
      }}
    >
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Back"
            onClick={back}
          >
            <ArrowLeft />
          </Button>
          <BlockGlyph name={service.icon} /> {service.label}
        </DialogTitle>
        <DialogDescription className="sr-only">
          Type your {service.label} details.
        </DialogDescription>
      </DialogHeader>
      <Field label={prefix ? `Your ${service.label}` : service.label}>
        {(id) => (
          <div className="flex h-9 items-center rounded-md border bg-transparent pl-3 focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50 dark:bg-input/30">
            {prefix && (
              <span className="shrink-0 text-sm text-muted-foreground">
                {prefix}
              </span>
            )}
            <input
              id={id}
              // biome-ignore lint/a11y/noAutofocus: the only field of a step the user just chose
              autoFocus
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              className="h-full min-w-0 flex-1 bg-transparent pr-3 text-base outline-none placeholder:text-muted-foreground/60 md:text-sm"
              placeholder={service.placeholder}
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
            />
          </div>
        )}
      </Field>
      <Choice
        label="Show as"
        value={placement}
        options={[
          { value: "link", label: "Card" },
          { value: "social", label: "Icon under your name" },
        ]}
        onChange={setPlacement}
      />
      <Button type="submit" className="w-full" disabled={!href}>
        Add {service.label}
      </Button>
    </form>
  )
}

function ShortLinks({
  search,
  pick,
}: {
  search: string
  pick: (url: { id: number; short_code: string; original_url: string }) => void
}) {
  const [debounced] = useDebounce(search, 250)
  const { urls, loading } = useUrls({
    search: debounced || undefined,
    page: 1,
    limit: 6,
  })
  return (
    <section className="space-y-2">
      <h3 className="text-xs font-medium text-muted-foreground">
        Your short links, with clicks counted
      </h3>
      <div className="grid gap-2 sm:grid-cols-2">
        {urls.map((url) => (
          <button
            key={url.id}
            type="button"
            className={tile}
            onClick={() => pick(url)}
          >
            <span className={glyph}>
              <Link2 className="size-4" />
            </span>
            <span className="min-w-0">
              <span className="block truncate font-medium">
                {displayCode(url.short_code)}
                {url.bio.length > 0 && (
                  <span className="ml-2 text-xs font-normal text-muted-foreground">
                    Already in your bio
                  </span>
                )}
              </span>
              <span className="block truncate text-xs text-muted-foreground">
                {url.original_url}
              </span>
            </span>
          </button>
        ))}
      </div>
      {!urls.length && (
        <p className="text-sm text-muted-foreground">
          {loading ? "Loading…" : "No short links found."}
        </p>
      )}
    </section>
  )
}
