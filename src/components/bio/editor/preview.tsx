import {
  Monitor,
  Moon,
  MoveDiagonal2,
  Smartphone,
  Sun,
  Tablet,
} from "lucide-react"
import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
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
import {
  BIO_BENTO_SIZES,
  BIO_QR_SIZES,
  type BioItem,
  type BioStyle,
} from "@/lib/validations"
import { BioPageView } from "../bio-page-view"
import { type BioScreen, ownScheme } from "../bio-presentation"
import { blockNames } from "./block-panel"
import { sizeNames } from "./card-look"
import { type BioLinks, linkWindow } from "./links"
import {
  type Block,
  type Doc,
  emptyItem,
  normalizeDestination,
  sizeOn,
} from "./model"
import { useArrange, visibleNode } from "./use-arrange"

const devices = [
  {
    value: "phone",
    width: 390,
    height: 800,
    label: "Phone",
    Icon: Smartphone,
  },
  {
    value: "tablet",
    width: 820,
    height: 1180,
    label: "Tablet",
    Icon: Tablet,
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

/** The sizes a card can be pulled to; the first one is what it has now. */
function sizesOn(
  b: Block,
  screen: BioScreen,
  layout: Doc["page"]["layout_mode"]
): Block["bento_size"][] {
  if (b.block_type === "section" || b.block_type === "social") return []
  const now = sizeOn(b, screen)
  const thin = now.endsWith("x0")
  const isQr = b.block_type === "qr"
  // A list has one width, so only the height can change.
  if (layout === "list") return isQr ? [now] : [now, thin ? "2x1" : "2x0"]
  const all: readonly Block["bento_size"][] = isQr
    ? BIO_QR_SIZES
    : BIO_BENTO_SIZES
  return [
    now,
    ...all.filter(
      (size) =>
        size !== now &&
        // The two thin ones are the same on a phone.
        !(screen === "phone" && size.endsWith("x0") && (thin || size === "4x0"))
    ),
  ]
}

export function Preview({
  doc,
  links,
  selected,
  select,
  device: shownOn,
  setDevice,
  arrange,
  setScheme,
  children,
}: {
  /** Shown at the end of the toolbar. */
  children?: ReactNode
  doc: Doc
  links?: BioLinks
  /** A block key, or "profile". */
  selected: string | null
  /** Null when the profile was clicked; missing when only to look at. */
  select?: (key: string | null) => void
  device: BioScreen
  setDevice: (device: BioScreen) => void
  /** Changes the order or the size of the blocks; missing when read-only. */
  arrange?: (update: (blocks: Block[]) => Block[]) => void
  setScheme?: (scheme: BioStyle["scheme"]) => void
}) {
  const domain = useDomain()
  // Two previews can be open at once, with the same ids inside.
  const previewId = useId()
  const device = devices.find((d) => d.value === shownOn) ?? devices[0]
  const isDesktop = device.value === "desktop"
  const [canvas, setCanvas] = useState({ width: 390, height: 700 })
  const canvasRef = useRef<HTMLDivElement>(null)
  const frameRef = useRef<HTMLDivElement>(null)
  const [translated, setTranslated] = useState(false)
  const { style } = doc.page
  const both = style.scheme === "auto"
  // The side that visitors get when the page does not follow their device.
  const own =
    style.scheme === "light" || style.scheme === "dark"
      ? style.scheme
      : ownScheme(doc.page.theme_preset, style.base_color)
  // Another choice in the design starts from that side again.
  const design = `${style.scheme} ${doc.page.theme_preset} ${own}`
  const [chosen, setChosen] = useState<{
    side: "light" | "dark"
    design: string
  }>({ side: own, design })
  const side = chosen.design === design ? chosen.side : own
  const [via, setVia] = useState(EVERYONE)
  const contexts = [
    ...new Set(doc.blocks.flatMap(({ extra }) => extra?.contexts ?? [])),
  ]
  // A card made for one version is not on the others: show it while it is open.
  const versions = doc.blocks
    .find((block) => block.key === selected)
    ?.extra?.contexts?.join()
  useEffect(() => {
    const names = versions?.split(",")
    if (names) setVia((now) => (names.includes(now) ? now : names[0]))
  }, [versions])
  const [hovered, setHovered] = useState<string | null>(null)
  /** Fingers do not hover: the card that was held keeps its corner. */
  const [touched, setTouched] = useState<string | null>(null)
  const cornerRef = useRef<HTMLDivElement>(null)
  // Stable pure numeric ID per block key without mutating state during render.
  const idOf = (key: string) => {
    let hash = 2166136261
    for (let i = 0; i < key.length; i++) {
      hash ^= key.charCodeAt(i)
      hash = Math.imul(hash, 16777619)
    }
    // Keep strictly positive within 31-bit signed int range for DOM/block IDs.
    return String(hash & 0x7fffffff || 1)
  }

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

  const selectedId = doc.blocks.some((block) => block.key === selected)
    ? idOf(selected ?? "")
    : selected
  // biome-ignore lint/correctness/useExhaustiveDependencies: another screen can put the selected card somewhere else
  useEffect(() => {
    const frame = frameRef.current
    const target = selectedId && visibleNode(frame, selectedId)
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

  // A phone always shows whole; a desktop page fills the width. A whole tablet
  // would be too small to read, so it can be a bit shorter than a real one.
  const scale = isDesktop
    ? Math.min(1, canvas.width / device.width)
    : Math.min(
        1,
        (canvas.width - FRAME) / device.width,
        Math.max(
          device.value === "phone" ? 0.5 : 0.62,
          (canvas.height - FRAME) / device.height
        )
      )
  const height =
    device.value === "phone"
      ? device.height * scale
      : Math.min(
          canvas.height - (isDesktop ? BAR + 2 : FRAME),
          device.height * scale
        )
  const arranging = useArrange({
    frameRef,
    blocks: doc.blocks,
    scale,
    screen: device.value,
    idOf,
    sizesOf: (block) => sizesOn(block, device.value, doc.page.layout_mode),
    change: arrange,
  })
  const { moving, resizing, outline: pulled } = arranging
  const { translation, lang } = doc.page
  const shown = localizeBio(
    { page: doc.page, blocks: arranging.blocks },
    translation && translated ? translation.lang : lang
  )
  const visible = selectVisibleBlocks(
    shown.blocks.map((block, position) => ({
      ...previewBlock(block, position),
      id: Number(idOf(block.key)),
      link_window: linkWindow(block, links),
    })),
    new Date()
  )
  const blocks = selectForVisitor(visible, {
    via: contexts.includes(via) ? via : null,
    lang: translation && translated ? translation.lang : lang,
  })
  const scope = `[data-bio-preview="${previewId}"]`
  const outline = (id: string, color: string) =>
    `${scope} [data-block-id="${id}"]{outline:3px solid ${color};outline-offset:3px}`
  const blockOf = (id: string | null) =>
    doc.blocks.find((block) => idOf(block.key) === id)

  // The corner to pull is on the card under the pointer, or on the open one.
  const cornerOf = [
    resizing && blockOf(idOf(resizing.key)),
    blockOf(hovered),
    blockOf(touched),
    blockOf(selectedId),
  ].find(
    (block) =>
      !!block &&
      !!arrange &&
      sizesOn(block, device.value, doc.page.layout_mode).length > 1
  )
  const cornerId = !moving && cornerOf ? idOf(cornerOf.key) : null
  // Cards can still be on their way to a new place, so this follows them.
  const layoutSig = `${cornerId ?? ""}|${pulled?.width ?? ""}|${pulled?.height ?? ""}|${scale}|${shownOn}|${arranging.blocks.map((b) => `${b.key}:${b.bento_size}`).join(",")}`
  // biome-ignore lint/correctness/useExhaustiveDependencies: layoutSig tracks all geometry-affecting inputs
  useLayoutEffect(() => {
    const frame = frameRef.current
    const corner = cornerRef.current
    if (!cornerId) {
      if (corner) corner.hidden = true
      return
    }
    const started = performance.now()
    let request = 0
    const put = () => {
      const node = visibleNode(frame, cornerId)
      if (corner) corner.hidden = !node
      if (!frame || !corner || !node) return
      const outer = frame.getBoundingClientRect()
      const box = node.getBoundingClientRect()
      corner.style.left = `${box.left - outer.left}px`
      corner.style.top = `${box.top - outer.top + frame.scrollTop}px`
      corner.style.width = `${pulled?.width ?? box.width}px`
      corner.style.height = `${pulled?.height ?? box.height}px`
      if (performance.now() - started < 400)
        request = requestAnimationFrame(put)
    }
    put()
    return () => cancelAnimationFrame(request)
  }, [layoutSig])

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Segmented
          label="Preview size"
          // The switches that only some pages have need the room.
          iconOnly={!!doc.page.translation || contexts.length > 0}
          value={device.value}
          options={devices.map(({ value, label, Icon }) => ({
            value,
            label,
            // Upright it would look like the phone.
            icon: <Icon className={value === "tablet" ? "rotate-90" : ""} />,
          }))}
          onChange={setDevice}
        />
        {(both || setScheme) && (
          <Segmented
            iconOnly
            label="Preview light or dark"
            value={side}
            options={[
              { value: "light", label: "Light", icon: <Sun /> },
              { value: "dark", label: "Dark", icon: <Moon /> },
            ]}
            onChange={(value) => setChosen({ side: value, design })}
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
            isDesktop
              ? "rounded-xl border bg-muted"
              : "border-[11px] border-neutral-900 bg-neutral-900 shadow-2xl ring-1 ring-white/20",
            device.value === "phone" && "rounded-[3rem]",
            device.value === "tablet" && "rounded-[2rem]"
          )}
        >
          {isDesktop && (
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
            data-bio-preview={previewId}
            className={cn(
              "relative overflow-x-hidden overflow-y-auto select-none [-webkit-touch-callout:none]",
              select && "cursor-pointer",
              moving && "cursor-grabbing",
              !isDesktop && "[scrollbar-width:none]",
              device.value === "phone" && "rounded-[2.3rem]",
              device.value === "tablet" && "rounded-[1.3rem]"
            )}
            style={{ width: device.width * scale, height }}
            onPointerDown={(e) => {
              setTouched(null)
              arranging.frame.onPointerDown(e, blockAt(e.clientX, e.clientY))
            }}
            onPointerMove={(e) => {
              arranging.frame.onPointerMove(e)
              if (select && !moving && e.pointerType === "mouse")
                setHovered(blockAt(e.clientX, e.clientY))
            }}
            onPointerUp={(e) => {
              if (moving && e.pointerType !== "mouse") setTouched(idOf(moving))
              arranging.frame.onPointerUp()
            }}
            onPointerCancel={arranging.frame.onPointerCancel}
            onPointerLeave={() => setHovered(null)}
            // Holding a card with a finger would open the menu of the browser.
            onContextMenu={(e) => moving && e.preventDefault()}
            onClick={(e) => {
              if (!select || arranging.wasDragged()) return
              const id = blockAt(e.clientX, e.clientY)
              const block = blockOf(id)
              if (block) select(block.key)
              else if (id) select(null)
            }}
          >
            <style>
              {hovered && !moving && outline(hovered, "#7aa2ff80")}
              {selectedId && !moving && outline(selectedId, "#7aa2ff")}
              {moving &&
                `${outline(idOf(moving), "#7aa2ff")}
                ${scope} [data-block-id="${idOf(moving)}"]{z-index:3;filter:drop-shadow(0 18px 24px rgb(0 0 0/.35))}
                ${scope} :is([data-section],li):has([data-block-id="${idOf(moving)}"]){position:relative;z-index:3}`}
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
                page={
                  both
                    ? shown.page
                    : { ...shown.page, style: { ...style, scheme: side } }
                }
                domain={domain}
                blocks={blocks}
                side={side}
              />
            </div>
            <div
              ref={cornerRef}
              hidden
              className={cn(
                "pointer-events-none absolute z-10 rounded-lg",
                resizing && "border-2 border-dashed border-[#7aa2ff]"
              )}
            >
              {resizing && (
                <span className="absolute top-1.5 left-1.5 rounded-md bg-neutral-950/85 px-2 py-0.5 text-xs font-medium text-white">
                  {doc.page.layout_mode === "bento"
                    ? sizeNames[resizing.size]
                    : resizing.size.endsWith("x0")
                      ? "Thin"
                      : "Regular"}
                </span>
              )}
              {/* A shortcut for the sizes in the panel of the card. */}
              <div
                aria-hidden="true"
                title="Pull to resize"
                className="pointer-events-auto absolute right-0.5 bottom-0.5 grid size-6 cursor-nwse-resize touch-none place-items-center rounded-full border border-white/70 bg-[#3b66e0] text-white shadow-md before:absolute before:-inset-1.5 pointer-coarse:size-8 pointer-coarse:before:-inset-2"
                onPointerDown={(e) =>
                  cornerOf && arranging.corner.onPointerDown(e, cornerOf)
                }
                onPointerMove={arranging.corner.onPointerMove}
                onPointerUp={arranging.corner.onPointerUp}
                onPointerCancel={arranging.corner.onPointerCancel}
              >
                <MoveDiagonal2 className="size-3.5" />
              </div>
            </div>
          </div>
        </div>
      </div>
      <p className="min-h-5 text-center text-xs text-muted-foreground">
        {side !== own && !both ? (
          <>
            Only you see this: for visitors the page is always {own}.{" "}
            {setScheme && (
              <button
                type="button"
                className="rounded-sm font-medium text-foreground underline underline-offset-2 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
                onClick={() => {
                  setScheme("auto")
                  setChosen({
                    side,
                    design: `auto ${doc.page.theme_preset} ${ownScheme(doc.page.theme_preset, style.base_color)}`,
                  })
                }}
              >
                Follow their device
              </button>
            )}
          </>
        ) : !select ? null : !arrange ? (
          "Click anything on the page to look at it"
        ) : (
          <>
            <span className="pointer-coarse:hidden">
              Drag to move, pull a corner to resize
              {!isDesktop && ` on ${device.label.toLowerCase()}s only`}, click
              to edit
            </span>
            <span className="hidden pointer-coarse:inline">
              Hold a card to move it, then pull its corner to resize it
            </span>
          </>
        )}
      </p>
    </div>
  )
}
