import * as Tabs from "@radix-ui/react-tabs"
import { ArrowLeft, ImagePlus, Loader2, RotateCcw, Trash2 } from "lucide-react"
import Image from "next/image"
import { type ReactNode, useId, useState } from "react"
import { Button } from "@/components/ui/button"
import { ColorPicker } from "@/components/ui/color-picker"
import { Disclosure } from "@/components/ui/disclosure"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import { BIO_ICON_KEYS, type BioIconKey } from "@/lib/bio-icon-keys"
import { BIO_ICONS } from "@/lib/bio-icons"
import { cn } from "@/lib/utils"
import { isAllowedImageUrl } from "@/lib/validations"
import { uploadImage } from "./api"

/** Top of a panel: back on the left, title in the middle, actions right. */
export function PanelHeader({
  title,
  close,
  children,
}: {
  title: string
  close: () => void
  children?: ReactNode
}) {
  return (
    <div className="grid h-9 grid-cols-[1fr_auto_1fr] items-center gap-2">
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="justify-self-start"
        onClick={close}
      >
        <ArrowLeft /> Back
      </Button>
      <h2 className="truncate text-sm font-semibold">{title}</h2>
      <div className="flex gap-1 justify-self-end">{children}</div>
    </div>
  )
}

export function Group({
  title,
  children,
}: {
  title: string
  children: ReactNode
}) {
  return (
    <section className="space-y-4 border-t pt-5 first-of-type:border-0 first-of-type:pt-0">
      <h3 className="text-sm font-semibold">{title}</h3>
      {children}
    </section>
  )
}

/** Sections of a panel, all in sight: an icon over a word. */
export function SectionTabs<T extends string>({
  children,
  label,
  value,
  options,
  onChange,
}: {
  children: ReactNode
  label: string
  value: T
  options: readonly { value: T; label: string; icon: ReactNode }[]
  onChange: (value: T) => void
}) {
  return (
    <Tabs.Root
      value={value}
      onValueChange={(next) => {
        const option = options.find((item) => item.value === next)
        if (option) onChange(option.value)
      }}
      className="space-y-5"
    >
      <Tabs.List
        aria-label={label}
        className="grid gap-1 rounded-lg bg-muted/50 p-1"
        style={{
          gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))`,
        }}
      >
        {options.map((option) => (
          <Tabs.Trigger
            key={option.value}
            value={option.value}
            className="flex cursor-pointer flex-col items-center gap-1 rounded-md py-1.5 text-[11px] leading-tight font-medium text-muted-foreground transition-colors hover:text-foreground data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow-sm focus-visible:ring-[3px] focus-visible:ring-ring/50 [&_svg]:size-4"
          >
            {option.icon}
            {option.label}
          </Tabs.Trigger>
        ))}
      </Tabs.List>
      {options.map((option) => (
        <Tabs.Content
          key={option.value}
          value={option.value}
          className="space-y-5"
        >
          {option.value === value && children}
        </Tabs.Content>
      ))}
    </Tabs.Root>
  )
}

/** A `Disclosure` that continues the list of groups. */
export function More(
  props: Omit<React.ComponentProps<typeof Disclosure>, "className">
) {
  return (
    <div className="border-t pt-2">
      <Disclosure className="space-y-4 pt-3" {...props} />
    </div>
  )
}

export function Field({
  label,
  hint,
  count,
  children,
}: {
  label: string
  hint?: string
  count?: [used: number, max: number]
  children: (id: string) => ReactNode
}) {
  const id = useId()
  return (
    <div className="min-w-0 space-y-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="text-sm text-muted-foreground">
          {label}
        </label>
        {count && count[0] > count[1] * 0.8 && (
          <span className="text-xs tabular-nums text-muted-foreground">
            {count[0]}/{count[1]}
          </span>
        )}
      </div>
      {children(id)}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  )
}

export function SwitchField({
  label,
  hint,
  checked,
  disabled,
  onChange,
}: {
  label: string
  hint?: string
  checked: boolean
  disabled?: boolean
  onChange: (checked: boolean) => void
}) {
  const id = useId()
  return (
    <div className="flex min-h-9 items-center justify-between gap-4">
      <label htmlFor={id} className="min-w-0 text-sm">
        {label}
        {hint && (
          <span className="block text-xs text-muted-foreground">{hint}</span>
        )}
      </label>
      <Switch
        id={id}
        checked={checked}
        disabled={disabled}
        onCheckedChange={onChange}
      />
    </div>
  )
}

/** One option that can be chosen, with its radio hidden inside. */
export const choiceTile =
  "flex min-h-9 min-w-0 cursor-pointer flex-col items-center justify-center gap-1.5 rounded-md border bg-input/10 p-1.5 text-center text-xs font-medium transition-colors hover:bg-accent has-checked:border-primary has-checked:bg-primary/20 has-focus-visible:ring-[3px] has-focus-visible:ring-ring/50 has-disabled:cursor-not-allowed"

/** One choice out of a few, always visible. Native radios keep arrow keys. */
export function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
  columns = options.length,
}: {
  label: string
  value: T
  options: readonly { value: T; label: string; art?: ReactNode }[]
  onChange: (value: T) => void
  columns?: number
}) {
  const name = useId()
  return (
    <fieldset className="min-w-0 space-y-1.5">
      <legend className="text-sm text-muted-foreground">{label}</legend>
      <div
        className="grid gap-2"
        style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
      >
        {options.map((option) => (
          <label key={option.value} className={choiceTile}>
            <input
              type="radio"
              className="sr-only"
              name={name}
              value={option.value}
              checked={value === option.value}
              onChange={() => onChange(option.value)}
            />
            {option.art}
            {option.label}
          </label>
        ))}
      </div>
    </fieldset>
  )
}

const swatches = [
  "#ff6b4a",
  "#f2b134",
  "#5fc27e",
  "#2f9e9a",
  "#2f5bea",
  "#8b5cf6",
  "#ec5f9d",
  "#15171c",
  "#ffffff",
]

export function ColorField({
  label,
  hint,
  value,
  fallback,
  resetLabel,
  onChange,
}: {
  label: string
  hint?: string
  value: string | null
  /** Shown in the picker while no color is set. */
  fallback: string
  resetLabel: string
  onChange: (value: string | null) => void
}) {
  // Text being typed; the color itself only changes once it is complete.
  const [typed, setTyped] = useState<string | null>(null)
  return (
    <Field label={label} hint={hint}>
      {(id) => (
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <ColorPicker
              label={label}
              value={value ?? fallback}
              onChange={onChange}
            />
            <Input
              id={id}
              className="font-mono"
              placeholder={fallback}
              maxLength={7}
              value={typed ?? value ?? ""}
              onChange={(e) => {
                const text = e.target.value.trim()
                const hex = text.startsWith("#") || !text ? text : `#${text}`
                setTyped(hex)
                if (!hex) onChange(null)
                else if (/^#[\da-f]{6}$/i.test(hex)) onChange(hex)
              }}
              onBlur={() => setTyped(null)}
            />
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label={resetLabel}
              title={resetLabel}
              disabled={value === null}
              onClick={() => onChange(null)}
            >
              <RotateCcw />
            </Button>
          </div>
          <div className="flex justify-between px-0.5">
            {swatches.map((color) => (
              <button
                key={color}
                type="button"
                aria-label={`Use ${color}`}
                aria-pressed={value?.toLowerCase() === color}
                className="size-6 rounded-full border outline-offset-2 outline-primary transition-transform hover:scale-110 focus-visible:outline-2 aria-pressed:outline-2"
                style={{ background: color }}
                onClick={() => onChange(color)}
              />
            ))}
          </div>
        </div>
      )}
    </Field>
  )
}

export function ImageField({
  label,
  value,
  maxSize,
  round,
  transparent,
  onChange,
}: {
  label: string
  value: string | null
  /** Longest side in pixels after shrinking. */
  maxSize: number
  round?: boolean
  transparent?: boolean
  onChange: (value: string | null) => void
}) {
  const [busy, setBusy] = useState(false)
  const [over, setOver] = useState(false)
  const [error, setError] = useState("")
  const id = useId()

  const upload = (file: File | undefined) => {
    if (!file || busy) return
    setBusy(true)
    setError("")
    uploadImage(file, maxSize, "image/webp", transparent)
      .then(onChange, (e) =>
        setError(e instanceof Error ? e.message : "Upload failed.")
      )
      .finally(() => setBusy(false))
  }

  return (
    <div className="space-y-1.5">
      <span className="block text-sm text-muted-foreground">{label}</span>
      <div className="relative">
        <label
          htmlFor={id}
          onDragOver={(e) => {
            e.preventDefault()
            setOver(true)
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault()
            setOver(false)
            upload(e.dataTransfer.files[0])
          }}
          className={cn(
            "flex min-w-0 cursor-pointer items-center gap-3 rounded-lg border border-dashed p-3 transition-colors hover:bg-accent has-focus-visible:ring-[3px] has-focus-visible:ring-ring/50",
            over && "border-primary bg-primary/15"
          )}
        >
          <span
            className={cn(
              "relative grid size-14 shrink-0 place-items-center overflow-hidden bg-muted",
              round ? "rounded-full" : "rounded-md"
            )}
          >
            {value && isAllowedImageUrl(value) && !busy ? (
              <Image
                src={value}
                alt=""
                fill
                sizes="56px"
                className="object-cover"
              />
            ) : busy ? (
              <Loader2 className="size-5 animate-spin" />
            ) : (
              <ImagePlus className="size-5 text-muted-foreground" />
            )}
          </span>
          <span className="min-w-0 text-sm">
            {busy ? "Uploading…" : value ? "Replace image" : "Choose an image"}
            <span className="block text-xs text-muted-foreground">
              or drop it here
            </span>
          </span>
          <input
            id={id}
            type="file"
            accept="image/*"
            className="sr-only"
            disabled={busy}
            onChange={(e) => {
              upload(e.target.files?.[0])
              e.target.value = ""
            }}
          />
        </label>
        {value && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="absolute top-1/2 right-3 -translate-y-1/2"
            aria-label={`Remove ${label.toLowerCase()}`}
            onClick={() => onChange(null)}
          >
            <Trash2 />
          </Button>
        )}
      </div>
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}

export function BlockGlyph({ name }: { name: string | null }) {
  if (!name || !Object.hasOwn(BIO_ICONS, name)) return null
  const Icon = BIO_ICONS[name as BioIconKey]
  return <Icon aria-hidden="true" size={16} color="currentColor" />
}

export function IconField({
  value,
  onChange,
}: {
  value: string | null
  onChange: (value: BioIconKey | null) => void
}) {
  const name = useId()
  return (
    <fieldset className="min-w-0">
      <legend className="sr-only">Icon</legend>
      <div className="grid grid-cols-8 gap-1">
        {[null, ...BIO_ICON_KEYS].map((key) => (
          <label
            key={key ?? "none"}
            title={key ?? "No icon"}
            className="grid aspect-square cursor-pointer place-items-center rounded-md border border-transparent text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground has-checked:border-primary has-checked:bg-primary/15 has-checked:text-foreground has-focus-visible:ring-[3px] has-focus-visible:ring-ring/50"
          >
            <input
              type="radio"
              className="sr-only"
              name={name}
              aria-label={key ?? "No icon"}
              checked={value === key}
              onChange={() => onChange(key)}
            />
            {key ? <BlockGlyph name={key} /> : "—"}
          </label>
        ))}
      </div>
    </fieldset>
  )
}
