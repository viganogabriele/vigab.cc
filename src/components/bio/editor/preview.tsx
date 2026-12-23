import { Monitor, Moon, Smartphone, Sun } from "lucide-react"
import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react"
import { useDomain } from "@/components/domain-provider"
import { Segmented } from "@/components/ui/segmented"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { parseEmbed } from "@/lib/bio-embeds"
import { localizeBio } from "@/lib/bio-language"
import { selectForVisitor, selectVisibleBlocks } from "@/lib/bio-visibility"
import { cn } from "@/lib/utils"
import type { BioItem } from "@/lib/validations"
import { BioPageView } from "../bio-page-view"
import type { BioScreen } from "../bio-presentation"
import { blockNames } from "./block-panel"
import { type BioLinks, linkWindow } from "./links"
import { type Block, type Doc, emptyItem, normalizeDestination } from "./model"

const devices = [
  {
    value: "phone",
    width: 390,
    height: 800,
    label: "Phone",
    Icon: Smartphone,
  },
  {
    value: "desktop",
    width: 1280,
    height: 800,
    label: "Desktop",
    Icon: Monitor,
  },
] as const
/** The version without `?via=`; no context can have this name. */
const EVERYONE = "*"
/** Room for the phone's edge or the browser's address bar. */
const FRAME = 24
const BAR = 36

/** Stand-ins for what a new block still misses. */
const samples: Partial<Record<Block["block_type"], string>> = {
  link: "https://example.invalid",
  social: "https://example.invalid",
  feed: "https://example.invalid",
  embed: "https://youtu.be/00000000000",
}
/** Private short links have no address to show here. */
const PRIVATE_LINK = "https://example.invalid"
const isFilled = (item: BioItem) => Object.values(item).some(Boolean)
const itemSamples: Partial<Record<Block["block_type"], BioItem[]>> = {
  faq: [{ ...emptyItem, title: "Your question?" }],
  gallery: [{ ...emptyItem, title: "Your pictures" }],
  list: [{ ...emptyItem, title: "Your first row", detail: "€ 12" }],
}
const tomorrow = new Date(Date.now() + 86_400_000)

/** Fill in what is still missing, so a block shows up while it is written. */
export function previewBlock(b: Block, position: number) {
  const direct_url = b.opaque
    ? b.block_type === "qr"
      ? PRIVATE_LINK
      : null
    : normalizeDestination(b.direct_url ?? "")
  const sample = samples[b.block_type]
  const needsTarget =
    !!sample &&
    !b.url_id &&
    (!direct_url || (b.block_type === "embed" && !parseEmbed(direct_url)))
  return {
    ...b,
    id: position + 1,
    position,
    content: b.block_type === "copy" ? b.content || "…" : b.content,
    title:
      b.title ||
      (needsTarget ||
      (b.block_type === "copy" && !b.content) ||
      (b.block_type === "experience" && !b.subtitle)
        ? b.subtitle || blockNames[b.block_type]
        : ""),
    direct_url: needsTarget ? sample : direct_url,
    event_at:
      b.block_type === "countdown" || b.block_type === "event"
        ? (b.event_at ?? tomorrow)
        : null,
    extra:
      itemSamples[b.block_type] && !b.extra?.items?.some(isFilled)
        ? { ...b.extra, items: itemSamples[b.block_type] }
        : b.extra && {
            ...b.extra,
            items: b.extra.items?.map((item) => ({
              ...item,
              url: normalizeDestination(item.url ?? ""),
            })),
          },
  }
}

export function Preview({
  doc,
  links,
  selected,
  select,
  device: shownOn,
  setDevice,
  children,
}: {
  /** Shown at the end of the toolbar. */
  children?: ReactNode
  doc: Doc
  links?: BioLinks
  /** A block key, or "profile". */
  selected: string | null
  /** Null when the profile was clicked. */
  select: (key: string | null) => void
  device: BioScreen
  setDevice: (device: BioScreen) => void
}) {
  const domain = useDomain()
  const device = devices.find((d) => d.value === shownOn) ?? devices[0]
  const isPhone = device.value === "phone"
  const [canvas, setCanvas] = useState({ width: 390, height: 700 })
  const canvasRef = useRef<HTMLDivElement>(null)
  const frameRef = useRef<HTMLDivElement>(null)
  const [translated, setTranslated] = useState(false)
  const [dark, setDark] = useState(true)
  const [via, setVia] = useState(EVERYONE)
  const contexts = [
    ...new Set(doc.blocks.flatMap(({ extra }) => extra?.contexts ?? [])),
  ]
  const [hovered, setHovered] = useState<string | null>(null)

  useEffect(() => {
    if (!canvasRef.current) return
    const observer = new ResizeObserver(([{ contentRect }]) => {
      // Hidden tabs measure 0; keep the last real size.
      if (contentRect.width)
        setCanvas({ width: contentRect.width, height: contentRect.height })
    })
    observer.observe(canvasRef.current)
    return () => observer.disconnect()
  }, [])

  const index = doc.blocks.findIndex((block) => block.key === selected)
  const selectedId = index < 0 ? selected : String(index + 1)
  // biome-ignore lint/correctness/useExhaustiveDependencies: another screen can put the selected card somewhere else
  useEffect(() => {
    const frame = frameRef.current
    // A card can be drawn twice, one of which this screen does not show.
    const target =
      selectedId &&
      [
        ...(frame?.querySelectorAll(`[data-block-id="${selectedId}"]`) ?? []),
      ].find((node) => node.getBoundingClientRect().height)
    if (!frame || !target) return
    const outer = frame.getBoundingClientRect()
    const inner = target.getBoundingClientRect()
    if (inner.top < outer.top || inner.bottom > outer.bottom)
      frame.scrollBy({
        top: inner.top - outer.top - outer.height / 3,
        behavior: "smooth",
      })
  }, [selectedId, shownOn])

  // The page is inert, so events land on the frame; find the block by place.
  const blockAt = (x: number, y: number) =>
    // Profile links sit inside the profile, so the last match is the closest.
    [...(frameRef.current?.querySelectorAll("[data-block-id]") ?? [])]
      .findLast((node) => {
        const box = node.getBoundingClientRect()
        return (
          x >= box.left && x <= box.right && y >= box.top && y <= box.bottom
        )
      })
      ?.getAttribute("data-block-id") ?? null

  // A phone always shows whole; a desktop page fills the width.
  const scale = isPhone
    ? Math.min(
        1,
        (canvas.width - FRAME) / device.width,
        Math.max(0.5, (canvas.height - FRAME) / device.height)
      )
    : Math.min(1, canvas.width / device.width)
  const height = isPhone
    ? device.height * scale
    : Math.min(canvas.height - BAR - 2, device.height * scale)
  const { translation, lang } = doc.page
  const shown = localizeBio(
    { page: doc.page, blocks: doc.blocks },
    translation && translated ? translation.lang : lang
  )
  const visible = selectVisibleBlocks(
    shown.blocks.map((block, position) => ({
      ...previewBlock(block, position),
      link_window: linkWindow(block, links),
    })),
    new Date()
  )
  const blocks = selectForVisitor(visible, {
    via: contexts.includes(via) ? via : null,
    lang: translation && translated ? translation.lang : lang,
  })
  const outline = (id: string, color: string) =>
    `[data-bio-preview] [data-block-id="${id}"]{outline:3px solid ${color};outline-offset:3px}`

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Segmented
          label="Preview size"
          value={device.value}
          options={devices.map(({ value, label, Icon }) => ({
            value,
            label,
            icon: <Icon />,
          }))}
          onChange={setDevice}
        />
        {doc.page.style.scheme === "auto" && (
          <Segmented
            label="Preview light or dark"
            value={dark ? "dark" : "light"}
            options={[
              { value: "light", label: "Light", icon: <Sun /> },
              { value: "dark", label: "Dark", icon: <Moon /> },
            ]}
            onChange={(value) => setDark(value === "dark")}
          />
        )}
        {translation && (
          <Segmented
            label="Preview language"
            value={translated ? "second" : "first"}
            options={[
              { value: "first", label: lang.toUpperCase() },
              { value: "second", label: translation.lang.toUpperCase() },
            ]}
            onChange={(value) => setTranslated(value === "second")}
          />
        )}
        {contexts.length > 0 && (
          <Select
            value={contexts.includes(via) ? via : EVERYONE}
            onValueChange={setVia}
          >
            <SelectTrigger aria-label="Version to preview" className="w-32">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={EVERYONE}>Everyone</SelectItem>
              {contexts.map((name) => (
                <SelectItem key={name} value={name}>
                  ?via={name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        <div className="ml-auto">{children}</div>
      </div>
      <div
        ref={canvasRef}
        className="grid min-h-0 flex-1 content-start justify-center"
      >
        <div
          className={cn(
            "overflow-hidden",
            isPhone
              ? "rounded-[3rem] border-[11px] border-neutral-900 bg-neutral-900 shadow-2xl ring-1 ring-white/20"
              : "rounded-xl border bg-muted"
          )}
        >
          {!isPhone && (
            <div
              aria-hidden="true"
              className="flex h-9 items-center gap-1.5 px-3 text-xs text-muted-foreground"
            >
              <span className="size-2.5 rounded-full bg-foreground/20" />
              <span className="size-2.5 rounded-full bg-foreground/20" />
              <span className="size-2.5 rounded-full bg-foreground/20" />
              <span className="mx-auto rounded-full bg-background px-6 py-0.5">
                {domain}
              </span>
            </div>
          )}
          {/* biome-ignore lint/a11y/noStaticElementInteractions: shortcut for the block list, which has the same buttons */}
          {/* biome-ignore lint/a11y/useKeyWithClickEvents: shortcut for the block list, which has the same buttons */}
          <div
            ref={frameRef}
            data-bio-preview
            className={cn(
              "cursor-pointer overflow-x-hidden overflow-y-auto",
              isPhone && "rounded-[2.3rem] [scrollbar-width:none]"
            )}
            style={{ width: device.width * scale, height }}
            onPointerMove={(e) => setHovered(blockAt(e.clientX, e.clientY))}
            onPointerLeave={() => setHovered(null)}
            onClick={(e) => {
              const id = blockAt(e.clientX, e.clientY)
              const block = doc.blocks[Number(id) - 1]
              if (block) select(block.key)
              else if (id) select(null)
            }}
          >
            <style>
              {hovered && outline(hovered, "#7aa2ff80")}
              {selectedId && outline(selectedId, "#7aa2ff")}
            </style>
            <div
              inert
              className="grid"
              style={
                {
                  width: device.width,
                  zoom: scale,
                  minHeight: height / scale,
                  "--bio-viewport": `${height / scale}px`,
                } as CSSProperties
              }
            >
              <BioPageView
                page={shown.page}
                domain={domain}
                blocks={blocks}
                side={dark ? "dark" : "light"}
              />
            </div>
          </div>
        </div>
      </div>
      <p className="text-center text-xs text-muted-foreground">
        Click anything on the page to edit it
      </p>
    </div>
  )
}
