"use client"

import { useQueryClient } from "@tanstack/react-query"
import {
  Ban,
  Download,
  ImagePlus,
  Loader2,
  Printer,
  Save,
  TriangleAlert,
  X,
} from "lucide-react"
import { type ReactNode, useId, useState } from "react"
import { toast } from "sonner"
import { usePresets } from "@/hooks/platform"
import {
  DEFAULT_QR_STYLE,
  isScannable,
  QR_DOTS,
  QR_EYES,
  QR_FRAMES,
  QR_GRADIENTS,
  QR_LOOKS,
  QR_PUPILS,
  type QrStyle,
  qrStyleSchema,
} from "@/lib/qr-config"
import {
  composeQr,
  labelSheet,
  qrPdf,
  qrPng,
  type SheetLabel,
  saveFile,
  svgSource,
} from "@/lib/qr-files"
import { canEncodeQr, renderQr } from "@/lib/qr-render"
import { cn } from "@/lib/utils"
import { request, uploadImage } from "./bio/editor/api"
import { IconButton } from "./icon-button"
import { QrCode } from "./qr-code"
import { Button } from "./ui/button"
import { Checkbox } from "./ui/checkbox"
import { ColorPicker } from "./ui/color-picker"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu"
import { Input } from "./ui/input"
import { Label } from "./ui/label"
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover"
import { Segmented } from "./ui/segmented"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./ui/select"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./ui/tabs"

const LAST_STYLE = "qr-style"

/** The look used last, so every new code starts like the others. */
export function useQrStyle() {
  const [style, setStyle] = useState<QrStyle>(() => {
    if (typeof window === "undefined") return DEFAULT_QR_STYLE
    try {
      return qrStyleSchema.parse(
        JSON.parse(localStorage.getItem(LAST_STYLE) ?? "{}")
      )
    } catch {
      return DEFAULT_QR_STYLE
    }
  })
  const change = (next: QrStyle) => {
    setStyle(next)
    try {
      localStorage.setItem(LAST_STYLE, JSON.stringify(next))
    } catch {
      // Private windows can refuse to store it. Only the memory is lost.
    }
  }
  return [style, change] as const
}

const SAMPLE = "vigab"
/** Parts of the sample code worth a closer look: its middle and a corner. */
const MIDDLE = "115 115 100 100"
const CORNER = "32 32 88 88"

const thumbnailCache = new Map<string, string>()

function cachedSampleSvg(style: QrStyle, view?: string): string {
  const key = `${view ?? ""}|${JSON.stringify(style)}`
  let src = thumbnailCache.get(key)
  if (!src) {
    const { svg } = renderQr(SAMPLE, style)
    src = svgSource(
      view
        ? svg.replace(
            /viewBox="[^"]*" width="[^"]*" height="[^"]*"/,
            `viewBox="${view}" width="88" height="88"`
          )
        : svg
    )
    if (thumbnailCache.size > 200) thumbnailCache.clear()
    thumbnailCache.set(key, src)
  }
  return src
}

function Thumbnail({
  style,
  view,
  className,
}: {
  style: QrStyle
  /** Shows only this part of the drawing. */
  view?: string
  className?: string
}) {
  return (
    // biome-ignore lint/performance/noImgElement: drawn here, nothing to load
    <img
      alt=""
      src={cachedSampleSvg(style, view)}
      className={cn("rounded-sm object-contain", className)}
    />
  )
}

/** One of several looks, shown as a drawing. */
function Tile({
  label,
  selected,
  disabled,
  onClick,
  children,
}: {
  label: string
  selected: boolean
  disabled?: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "flex min-w-0 flex-col items-center gap-1.5 rounded-lg border p-2 text-xs capitalize outline-none transition-colors hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-40",
        selected
          ? "border-primary bg-accent text-foreground"
          : "text-muted-foreground"
      )}
    >
      {children}
      <span className="max-w-full truncate">{label}</span>
    </button>
  )
}

const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  <fieldset className="flex min-w-0 flex-col gap-2">
    <legend className="mb-2 text-sm font-medium">{label}</legend>
    {children}
  </fieldset>
)

type StyleProps = { style: QrStyle; onStyle: (style: QrStyle) => void }

function Looks({ style, onStyle }: StyleProps) {
  const client = useQueryClient()
  const { data: presets = [] } = usePresets()
  const [name, setName] = useState("")
  const [busy, setBusy] = useState(false)
  const saved = presets.filter((preset) => preset.kind === "qr")
  // The words of a frame belong to one code, so a look leaves them alone.
  const apply = (look: Partial<QrStyle>) =>
    onStyle({
      ...DEFAULT_QR_STYLE,
      ...look,
      logo: look.logo ?? style.logo,
      logo_shape: look.logo_shape ?? style.logo_shape,
      caption: style.caption || (look.caption ?? ""),
    })
  const isCurrent = (look: Partial<QrStyle>) =>
    Object.entries({ ...DEFAULT_QR_STYLE, ...look }).every(
      ([key, value]) =>
        ["logo", "logo_shape", "caption"].includes(key) ||
        style[key as keyof QrStyle] === value
    )
  const run = async (task: () => Promise<unknown>, done: string) => {
    setBusy(true)
    try {
      await task()
      toast.success(done)
      await client.invalidateQueries({ queryKey: ["presets"] })
      return true
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "It did not work")
      return false
    } finally {
      setBusy(false)
    }
  }
  const path = (preset: string) => `presets/qr/${encodeURIComponent(preset)}`
  return (
    <div className="flex flex-col gap-5">
      <Field label="Ready to use">
        <div className="grid grid-cols-4 gap-2">
          {Object.entries(QR_LOOKS).map(([label, look]) => (
            <Tile
              key={label}
              label={label}
              selected={isCurrent(look)}
              onClick={() => apply(look)}
            >
              <Thumbnail
                style={{ ...DEFAULT_QR_STYLE, ...look }}
                className="aspect-square w-full max-w-20"
              />
            </Tile>
          ))}
        </div>
      </Field>
      <Field label="Your looks">
        {saved.length > 0 && (
          <div className="grid grid-cols-4 gap-2">
            {saved.map((preset) => {
              const look = qrStyleSchema.parse(preset.data)
              return (
                <div key={preset.name} className="relative">
                  <Tile
                    label={preset.name}
                    selected={isCurrent(look)}
                    onClick={() => onStyle(look)}
                  >
                    <Thumbnail
                      style={look}
                      className="aspect-square w-full max-w-20"
                    />
                  </Tile>
                  <IconButton
                    label={`Delete ${preset.name}`}
                    className="absolute top-0.5 right-0.5 size-6 bg-background/80"
                    disabled={busy}
                    onClick={() =>
                      run(
                        () => request(path(preset.name), "DELETE"),
                        "Look deleted"
                      )
                    }
                  >
                    <X />
                  </IconButton>
                </div>
              )
            })}
          </div>
        )}
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            const wanted = name.trim()
            if (!wanted) return
            void run(
              () => request(path(wanted), "PUT", style),
              "Look saved"
            ).then((ok) => {
              if (ok) setName("")
            })
          }}
        >
          <Input
            aria-label="Name of the look"
            placeholder="Save this look as…"
            maxLength={40}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Button
            type="submit"
            variant="outline"
            disabled={busy || !name.trim()}
          >
            <Save />
            Save
          </Button>
        </form>
      </Field>
    </div>
  )
}

function Shapes({ style, onStyle }: StyleProps) {
  // Colors that fade make small drawings hard to tell apart.
  const plain: QrStyle = {
    ...style,
    color: "#111318",
    color_2: null,
    eye_color: null,
    background: "#ffffff",
    frame: "none",
  }
  return (
    <div className="flex flex-col gap-5">
      <Field label="Dots">
        <div className="grid grid-cols-4 gap-2">
          {QR_DOTS.map((dots) => (
            <Tile
              key={dots}
              label={dots}
              selected={style.dots === dots}
              onClick={() => onStyle({ ...style, dots })}
            >
              <Thumbnail
                style={{ ...plain, dots }}
                view={MIDDLE}
                className="size-12"
              />
            </Tile>
          ))}
        </div>
      </Field>
      <Field label="Corners">
        <div className="grid grid-cols-5 gap-2">
          {QR_EYES.map((eyes) => (
            <Tile
              key={eyes}
              label={eyes}
              selected={style.eyes === eyes}
              onClick={() => onStyle({ ...style, eyes })}
            >
              <Thumbnail
                style={{ ...plain, eyes }}
                view={CORNER}
                className="size-11"
              />
            </Tile>
          ))}
        </div>
      </Field>
      <Field label="Center of the corners">
        <div className="grid grid-cols-4 gap-2">
          {QR_PUPILS.map((pupil) => (
            <Tile
              key={pupil}
              label={pupil}
              // Phones miss a sharp center inside a round corner.
              disabled={pupil === "square" && style.eyes === "circle"}
              selected={style.pupil === pupil}
              onClick={() => onStyle({ ...style, pupil })}
            >
              <Thumbnail
                style={{ ...plain, pupil }}
                view={CORNER}
                className="size-11"
              />
            </Tile>
          ))}
        </div>
      </Field>
    </div>
  )
}

/** A color that can also be left out. */
function OptionalColor({
  label,
  off,
  value,
  fallback,
  onChange,
}: {
  label: string
  /** What happens without a color. */
  off: string
  value: string | null
  fallback: string
  onChange: (value: string | null) => void
}) {
  const id = useId()
  return (
    <div className="flex items-center gap-3">
      <Label htmlFor={id} className="w-28 shrink-0">
        {label}
      </Label>
      <ColorPicker
        id={id}
        label={label}
        value={value ?? fallback}
        onChange={onChange}
        className={cn(value === null && "opacity-40")}
      />
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className="text-muted-foreground"
        disabled={value === null}
        onClick={() => onChange(null)}
      >
        <Ban />
        {off}
      </Button>
    </div>
  )
}

function Colors({ style, onStyle }: StyleProps) {
  const set = (patch: Partial<QrStyle>) => onStyle({ ...style, ...patch })
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <Label htmlFor="qr-color" className="w-28 shrink-0">
          Dots
        </Label>
        <ColorPicker
          id="qr-color"
          label="Dots"
          value={style.color}
          onChange={(color) => set({ color })}
        />
      </div>
      <OptionalColor
        label="Fades into"
        off="One color"
        value={style.color_2}
        fallback={style.color}
        onChange={(color_2) => set({ color_2 })}
      />
      <div
        className={cn(
          "flex items-center gap-3",
          !style.color_2 && "pointer-events-none opacity-40"
        )}
        inert={!style.color_2}
      >
        <span className="w-28 shrink-0 text-sm font-medium">Direction</span>
        <Segmented
          label="Direction of the colors"
          value={style.gradient}
          options={QR_GRADIENTS.map((value) => ({
            value,
            label: {
              diagonal: "Diagonal",
              down: "Down",
              radial: "From center",
            }[value],
          }))}
          onChange={(gradient) => set({ gradient })}
        />
      </div>
      <OptionalColor
        label="Corners"
        off="Like the dots"
        value={style.eye_color}
        fallback={style.color}
        onChange={(eye_color) => set({ eye_color })}
      />
      <OptionalColor
        label="Background"
        off="Transparent"
        value={style.background}
        fallback="#ffffff"
        onChange={(background) => set({ background })}
      />
    </div>
  )
}

function Logo({ style, onStyle }: StyleProps) {
  const [uploading, setUploading] = useState(false)
  const upload = async (file: File | undefined) => {
    if (!file) return
    setUploading(true)
    try {
      onStyle({ ...style, logo: await uploadImage(file, 512, "image/png") })
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Upload failed")
    } finally {
      setUploading(false)
    }
  }
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          aria-pressed={!style.logo}
          className={cn(!style.logo && "border-primary bg-accent")}
          onClick={() => onStyle({ ...style, logo: null })}
        >
          <Ban />
          No logo
        </Button>
        <Button
          type="button"
          variant="outline"
          aria-pressed={style.logo === "site"}
          className={cn(style.logo === "site" && "border-primary bg-accent")}
          onClick={() => onStyle({ ...style, logo: "site" })}
        >
          Logo of this site
        </Button>
        <Button
          asChild
          variant="outline"
          className={cn(
            "focus-within:ring-[3px] focus-within:ring-ring/50",
            style.logo && style.logo !== "site" && "border-primary bg-accent"
          )}
        >
          <label>
            {uploading ? <Loader2 className="animate-spin" /> : <ImagePlus />}
            Your picture
            <input
              type="file"
              accept="image/*"
              className="sr-only"
              disabled={uploading}
              onChange={(e) => {
                void upload(e.target.files?.[0])
                e.target.value = ""
              }}
            />
          </label>
        </Button>
      </div>
      <Segmented
        label="Shape of the logo"
        value={style.logo_shape}
        options={[
          { value: "square", label: "Square" },
          { value: "circle", label: "Round" },
        ]}
        onChange={(logo_shape) => onStyle({ ...style, logo_shape })}
      />
      <p className="text-xs text-muted-foreground">
        With a logo the code repeats more of its content, so it stays readable
        with the middle covered.
      </p>
    </div>
  )
}

const FRAME_NAMES: Record<QrStyle["frame"], string> = {
  none: "None",
  label: "Label",
  pill: "Button",
  bubble: "Bubble",
  ticket: "Ticket",
  phone: "Phone",
  corners: "Viewfinder",
}

function Frame({ style, onStyle }: StyleProps) {
  const id = useId()
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-4 gap-2">
        {QR_FRAMES.map((frame) => (
          <Tile
            key={frame}
            label={FRAME_NAMES[frame]}
            selected={style.frame === frame}
            onClick={() =>
              onStyle({
                ...style,
                frame,
                caption: style.caption || (frame === "none" ? "" : "Scan me"),
              })
            }
          >
            <Thumbnail
              style={{ ...style, frame, caption: "Scan me", logo: null }}
              className="h-20 w-full"
            />
          </Tile>
        ))}
      </div>
      <div className="flex items-end gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <Label htmlFor={`${id}-caption`}>Words</Label>
          <Input
            id={`${id}-caption`}
            value={style.caption}
            maxLength={30}
            disabled={style.frame === "none"}
            placeholder="Scan me"
            onChange={(e) => onStyle({ ...style, caption: e.target.value })}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-color`}>Color</Label>
          <ColorPicker
            id={`${id}-color`}
            label="Color of the frame"
            value={style.frame_color ?? style.color}
            onChange={(frame_color) => onStyle({ ...style, frame_color })}
          />
        </div>
      </div>
    </div>
  )
}

const PAPER_SIZES = {
  "30": "3 cm, stickers",
  "50": "5 cm, flyers",
  "100": "10 cm, posters",
  "190": "19 cm, full page",
}
const SHEETS = {
  "2x3": "6 on a page",
  "3x4": "12 on a page",
  "4x6": "24 on a page",
  "5x8": "40 on a page",
}

export type QrBatch = {
  /** What the checkbox says, e.g. "One for each place". */
  label: string
  items: { data: string; text: string; style: QrStyle | null }[]
}

function Print({
  data,
  name,
  style,
  batch,
  disabled,
}: {
  data: string
  name: string
  style: QrStyle
  batch?: QrBatch
  disabled?: boolean
}) {
  const id = useId()
  const [size, setSize] = useState("50")
  const [grid, setGrid] = useState<keyof typeof SHEETS>("3x4")
  const [every, setEvery] = useState(false)
  const [names, setNames] = useState(false)
  const [cutLines, setCutLines] = useState(true)
  const [busy, setBusy] = useState(false)
  const run = async (task: () => Promise<void>) => {
    setBusy(true)
    try {
      await task()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "It did not work")
    } finally {
      setBusy(false)
    }
  }
  const useBatch = every && !!batch && batch.items.length >= 2
  const sheet = async () => {
    const [columns, rows] = grid.split("x").map(Number)
    const items = useBatch ? batch.items : [{ data, text: name, style: null }]
    const labels = await Promise.all(
      items.map(
        async (item): Promise<SheetLabel> => ({
          render: await composeQr(item.data, item.style ?? style),
          text: names ? item.text : undefined,
        })
      )
    )
    const full = Math.ceil(labels.length / (columns * rows)) * columns * rows
    saveFile(
      await labelSheet(
        // One code fills the page; many follow each other until it is full.
        Array.from({ length: full }, (_, i) => labels[i % labels.length]),
        { columns, rows, cutLines }
      ),
      `qr-${name}-labels.pdf`
    )
  }
  const options = [
    ...(batch
      ? [
          {
            key: "every",
            label: batch.label,
            checked: every,
            set: setEvery,
            disabled: batch.items.length < 2,
          },
        ]
      : []),
    {
      key: "names",
      label: "Write the name below",
      checked: names,
      set: setNames,
    },
    {
      key: "cut",
      label: "Lines to cut along",
      checked: cutLines,
      set: setCutLines,
    },
  ]
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" disabled={disabled}>
          <Printer />
          Print
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" aria-label="Print" className="w-80 space-y-4">
        <div className="flex flex-col gap-2">
          <span className="text-sm font-medium">One code</span>
          <div className="flex gap-2">
            <Select value={size} onValueChange={setSize}>
              <SelectTrigger aria-label="Width" className="min-w-0 flex-1">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(PAPER_SIZES)
                  .sort(([a], [b]) => Number(a) - Number(b))
                  .map(([value, label]) => (
                    <SelectItem key={value} value={value}>
                      {label}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() =>
                run(async () =>
                  saveFile(
                    await qrPdf(await composeQr(data, style), Number(size)),
                    `qr-${name}.pdf`
                  )
                )
              }
            >
              PDF
            </Button>
          </div>
        </div>
        <div className="flex flex-col gap-2 border-t pt-4">
          <span className="text-sm font-medium">Labels on A4</span>
          <div className="flex gap-2">
            <Select
              value={grid}
              onValueChange={(value) => setGrid(value as keyof typeof SHEETS)}
            >
              <SelectTrigger
                aria-label="Labels on a page"
                className="min-w-0 flex-1"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(SHEETS).map(([value, label]) => (
                  <SelectItem key={value} value={value}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => run(sheet)}
            >
              PDF
            </Button>
          </div>
          {options.map((option) => (
            <div key={option.key} className="flex items-center gap-2">
              <Checkbox
                id={`${id}-${option.key}`}
                checked={option.checked}
                disabled={option.disabled}
                onCheckedChange={(checked) => option.set(checked === true)}
              />
              <Label
                htmlFor={`${id}-${option.key}`}
                className="text-sm font-normal"
              >
                {option.label}
              </Label>
            </div>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  )
}

const TABS = [
  { value: "look", label: "Look", Panel: Looks },
  { value: "shape", label: "Shape", Panel: Shapes },
  { value: "color", label: "Color", Panel: Colors },
  { value: "logo", label: "Logo", Panel: Logo },
  { value: "frame", label: "Frame", Panel: Frame },
] as const

/** Everything about how a code looks, next to the code itself. */
export function QrStudio({
  data,
  name,
  style,
  onStyle,
  first,
  batch,
  children,
}: StyleProps & {
  /** Content of the code; null while something is missing. */
  data: string | null
  /** Used for the files, e.g. "promo". */
  name: string
  /** A tab before the ones about the look. */
  first?: { label: string; panel: ReactNode; start?: boolean }
  batch?: QrBatch
  /** Below the preview. */
  children?: ReactNode
}) {
  const [tab, setTab] = useState(first?.start ? "first" : "look")
  const save = async (kind: "svg" | "png") => {
    if (!data) return
    try {
      const render = await composeQr(data, style, name)
      saveFile(
        kind === "svg"
          ? new Blob([render.svg], { type: "image/svg+xml" })
          : await qrPng(render),
        `qr-${name}.${kind}`
      )
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "It did not work")
    }
  }
  const scannable = isScannable(style)
  const canRender = !!data && canEncodeQr(data, !!style.logo)
  return (
    <div className="grid min-w-0 gap-5 md:grid-cols-[19rem_minmax(0,1fr)]">
      <div className="flex flex-col gap-3">
        <div className="grid h-76 w-full place-items-center rounded-lg border bg-muted/40 p-4 max-md:h-60">
          {data ? (
            <QrCode
              url={data}
              style={style}
              label={`QR code: ${name}`}
              className="max-h-68 max-md:max-h-52"
            />
          ) : (
            <p className="text-center text-sm text-muted-foreground">
              Fill in the fields to see the code.
            </p>
          )}
        </div>
        {/* Always there, so nothing moves when the colors change. */}
        <p
          aria-live="polite"
          className={cn(
            "flex min-h-8 items-start gap-1.5 text-xs",
            scannable ? "text-muted-foreground" : "text-amber-500"
          )}
        >
          {scannable ? (
            "Try it with a phone before you print many."
          ) : (
            <>
              <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
              Many phones may not read these colors. Use a dark code on a light
              background.
            </>
          )}
        </p>
        <div className="flex gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button className="flex-1" disabled={!canRender}>
                <Download />
                Download
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem onSelect={() => save("png")}>
                PNG, for screens and chats
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => save("svg")}>
                SVG, for designers and any size
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Print
            data={data ?? ""}
            name={name}
            style={style}
            batch={batch}
            disabled={!canRender}
          />
        </div>
        {children}
      </div>
      <Tabs value={tab} onValueChange={setTab} className="min-w-0 gap-4">
        <div className="overflow-x-auto">
          <TabsList className="w-full min-w-fit">
            {first && <TabsTrigger value="first">{first.label}</TabsTrigger>}
            {TABS.map(({ value, label }) => (
              <TabsTrigger key={value} value={value}>
                {label}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
        {/* One height for every panel, so the dialog stays where it is. */}
        <div className="-m-1 p-1 md:h-118 md:overflow-y-auto">
          {first && <TabsContent value="first">{first.panel}</TabsContent>}
          {TABS.map(({ value, Panel }) => (
            <TabsContent key={value} value={value}>
              <Panel style={style} onStyle={onStyle} />
            </TabsContent>
          ))}
        </div>
      </Tabs>
    </div>
  )
}
