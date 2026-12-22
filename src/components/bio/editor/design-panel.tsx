import { ImagePlus, RotateCcw, Shuffle } from "lucide-react"
import { useEffect, useId, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { Segmented } from "@/components/ui/segmented"
import type { BioPagePutInput } from "@/lib/bio-contract"
import { cn } from "@/lib/utils"
import { BIO_THEMES, type BioStyle, bioStyleSchema } from "@/lib/validations"
import {
  BIO_LOOK_KEYS,
  BIO_THEME_DETAILS,
  type BioLookKey,
  resolveBioTheme,
  THEME_GROUPS,
  type ThemeGroup,
} from "../bio-presentation"
import { Choice, ColorField, choiceTile, More, SwitchField } from "./fields"
import { MiniPage } from "./mini-page"
import type { Block } from "./model"

const lookOptions = {
  header: [
    ["classic", "Classic"],
    ["hero", "Big photo"],
    ["poster", "Big name"],
    ["frame", "Portfolio"],
  ],
  background: [
    ["plain", "Plain"],
    ["glow", "Glow"],
    ["aurora", "Aurora"],
    ["mesh", "Gradient"],
    ["photo", "Blurred photo"],
    ["horizon", "Horizon"],
    ["orbs", "Drifting light"],
    ["spheres", "Spheres"],
    ["ring", "3D ring"],
    ["cubes", "Glass cubes"],
    ["records", "Records"],
    ["coil", "3D coil"],
    ["waves", "Waves"],
    ["corona", "Solar halo"],
    ["equalizer", "Equalizer"],
    ["blueprint", "Blueprint"],
    ["dots", "Dots"],
    ["grid", "Grid"],
  ],
  cards: [
    ["solid", "Solid"],
    ["tile", "Tile"],
    ["fill", "Color"],
    ["flat", "Flat"],
    ["outline", "Outline"],
    ["hairline", "Hairline"],
    ["glass", "Glass"],
    ["clear", "Clear glass"],
    ["liquid", "Liquid glass"],
    ["slab", "3D slab"],
    ["ticket", "Ticket"],
    ["neon", "Neon"],
    ["pop", "Pop"],
  ],
  corners: [
    ["sharp", "Sharp"],
    ["soft", "Soft"],
    ["round", "Round"],
    ["extra", "Extra"],
  ],
  font: [
    ["system", "System"],
    ["grotesk", "Grotesk"],
    ["rounded", "Rounded"],
    ["display", "Display"],
    ["wide", "Wide"],
    ["condensed", "Condensed"],
    ["serif", "Serif"],
    ["elegant", "Elegant"],
    ["mono", "Mono"],
    ["network", "Network"],
    ["technical", "Technical"],
  ],
  depth: [
    ["flat", "Stay flat"],
    ["tilt", "Lean in 3D"],
  ],
} as const satisfies {
  [K in BioLookKey]: readonly (readonly [
    Exclude<BioStyle[K], "auto">,
    string,
  ])[]
}

/** Back to what the theme itself chooses. */
const themeLook = {
  base_color: null,
  header: "auto",
  background: "auto",
  cards: "auto",
  corners: "auto",
  font: "auto",
  depth: "auto",
} as const satisfies Partial<BioStyle>

const cornerSizes = { sharp: 0, soft: 6, round: 12, extra: 20 }

function random<T>(items: readonly T[]) {
  return items[Math.floor(Math.random() * items.length)]
}

export function DesignPanel({
  page,
  blocks,
  disabled,
  update,
  addPhoto,
}: {
  page: BioPagePutInput
  blocks: Block[]
  disabled: boolean
  update: (change: Partial<BioPagePutInput>, tag?: string) => void
  addPhoto: () => void
}) {
  const { style } = page
  const theme = BIO_THEME_DETAILS[page.theme_preset]

  const setStyle = (change: Partial<BioStyle>, tag?: string) =>
    update({ style: { ...style, ...change } }, tag)
  const current = (key: BioLookKey) =>
    style[key] === "auto" ? theme.look[key] : style[key]
  // Picking what the theme already does keeps following the theme.
  const withLook = (key: BioLookKey, value: string) =>
    bioStyleSchema.parse({
      ...style,
      [key]: value === theme.look[key] ? "auto" : value,
    })
  const customized =
    page.accent_color !== null ||
    Object.entries(themeLook).some(
      ([key, value]) => style[key as keyof typeof themeLook] !== value
    )

  const shuffle = () => {
    const theme_preset = random(
      BIO_THEMES.filter((name) => name !== page.theme_preset)
    )
    update({
      theme_preset,
      accent_color: null,
      style: bioStyleSchema.parse({
        ...style,
        ...themeLook,
        ...Object.fromEntries(
          BIO_LOOK_KEYS.map((key) => [
            key,
            random<readonly [string, string]>(lookOptions[key])[0],
          ])
        ),
      }),
    })
  }

  const look = (
    key: BioLookKey,
    label: string,
    columns: number,
    art: (value: string) => React.ReactNode
  ) => (
    <Choice<string>
      label={label}
      value={current(key)}
      columns={columns}
      options={lookOptions[key]
        .filter(
          ([value]) =>
            value !== "photo" || page.avatar_url || current(key) === value
        )
        .map(([value, name]) => ({ value, label: name, art: art(value) }))}
      onChange={(value) => update({ style: withLook(key, value) })}
    />
  )
  const mini = (
    key: BioLookKey,
    value: string,
    only?: "header" | "cards",
    height?: number
  ) => (
    <MiniPage
      page={{
        ...page,
        // A big photo would hide the background being chosen.
        style: {
          ...withLook(key, value),
          ...(key === "background" && { header: "classic" }),
        },
      }}
      blocks={blocks}
      only={only}
      height={height}
    />
  )
  const needsPhoto = !page.avatar_url &&
    (current("header") === "hero" || current("background") === "photo") && (
      <p className="rounded-lg bg-amber-500/15 px-3 py-2 text-sm text-amber-200">
        This look needs your photo. Until then the page shows your name in
        large.{" "}
        <button
          type="button"
          className="font-medium underline underline-offset-2"
          onClick={addPhoto}
        >
          Add a photo
        </button>
      </p>
    )

  const named = (key: BioLookKey) =>
    lookOptions[key].find(([value]) => value === current(key))?.[1]

  return (
    <fieldset disabled={disabled} className="min-w-0 space-y-5">
      {needsPhoto}
      <ThemeStrip
        page={page}
        blocks={blocks}
        pick={(theme_preset) =>
          update({
            theme_preset,
            accent_color: null,
            style: { ...style, ...themeLook },
          })
        }
      />
      <div className="grid grid-cols-2 gap-2">
        <Button type="button" variant="outline" onClick={shuffle}>
          <Shuffle /> Surprise me
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={!customized}
          onClick={() =>
            update({ accent_color: null, style: { ...style, ...themeLook } })
          }
        >
          <RotateCcw /> Reset to theme
        </Button>
      </div>
      <ColorField
        label="Accent color"
        value={page.accent_color}
        fallback={resolveBioTheme(page.theme_preset, null).accent}
        resetLabel="Use the theme accent"
        onChange={(accent_color) => update({ accent_color }, "accent_color")}
      />
      <SwitchField
        label="Light and dark version"
        hint="The page follows the device of each visitor."
        checked={style.scheme === "auto"}
        onChange={(on) => setStyle({ scheme: on ? "auto" : "theme" })}
      />
      <div>
        <Part title="Header" summary={named("header")}>
          {look("header", "Style", 2, (value) =>
            value === "hero" && !page.avatar_url ? (
              <span className="grid h-[170px] w-full place-content-center justify-items-center gap-2 rounded-md bg-muted text-muted-foreground">
                <ImagePlus className="size-6" /> Needs a photo
              </span>
            ) : (
              mini("header", value, "header", 170)
            )
          )}
          {page.avatar_url &&
            !["hero", "frame"].includes(current("header")) && (
              <Choice
                label="Photo shape"
                value={style.avatar_shape}
                options={[
                  { value: "squircle", label: "Rounded" },
                  { value: "circle", label: "Circle" },
                  { value: "square", label: "Square" },
                ]}
                onChange={(avatar_shape) => setStyle({ avatar_shape })}
              />
            )}
          <Choice
            label="Icons under your name"
            value={style.socials}
            options={[
              { value: "icons", label: "Icon only" },
              { value: "labels", label: "Icon and name" },
            ]}
            onChange={(socials) => setStyle({ socials })}
          />
          {page.layout_mode === "bento" &&
            !["poster", "frame"].includes(current("header")) && (
              <Choice
                label="On large screens"
                value={style.profile}
                options={[
                  { value: "side", label: "Next to the cards" },
                  { value: "top", label: "Above the cards" },
                ]}
                onChange={(profile) => setStyle({ profile })}
              />
            )}
        </Part>
        <Part title="Background" summary={named("background")}>
          {look("background", "Style", 3, (value) =>
            mini("background", value, "header", 130)
          )}
          <ColorField
            label="Color"
            hint="Text and cards adapt so they stay readable."
            value={style.base_color}
            fallback={theme.background}
            resetLabel="Use the theme background"
            onChange={(base_color) => setStyle({ base_color }, "base_color")}
          />
          <SwitchField
            label="Animations"
            hint="Always off for visitors who prefer less motion."
            checked={style.motion}
            onChange={(motion) => setStyle({ motion })}
          />
        </Part>
        <Part
          title="Cards"
          summary={`${page.layout_mode === "bento" ? "Grid" : "List"}, ${named("cards")}`}
        >
          <Choice
            label="Layout"
            value={page.layout_mode}
            options={(["bento", "list"] as const).map((value) => ({
              value,
              label: value === "bento" ? "Grid" : "List",
              art: (
                <MiniPage
                  page={{ ...page, layout_mode: value }}
                  blocks={blocks}
                  only="cards"
                  height={120}
                />
              ),
            }))}
            onChange={(layout_mode) => update({ layout_mode })}
          />
          {look("cards", "Style", 3, (value) =>
            mini("cards", value, "cards", 90)
          )}
          {look("depth", "When the pointer is over a card", 2, () => null)}
          {look("corners", "Corners", 4, (value) => (
            <span
              aria-hidden="true"
              className="mt-1 h-8 w-12 border-t-2 border-l-2 border-foreground/70"
              style={{
                borderTopLeftRadius:
                  cornerSizes[value as keyof typeof cornerSizes],
              }}
            />
          ))}
        </Part>
        <Part title="Font" summary={named("font")}>
          {look("font", "Font", 3, (value) => (
            <span
              aria-hidden="true"
              className="py-1 text-3xl leading-none"
              style={{
                fontFamily:
                  value === "system"
                    ? "system-ui, sans-serif"
                    : `var(--bio-font-${value})`,
              }}
            >
              Aa
            </span>
          ))}
        </Part>
      </div>
    </fieldset>
  )
}

/** A `More` whose previews are only drawn while it is open. */
function Part({
  children,
  ...props
}: Omit<React.ComponentProps<typeof More>, "onToggle">) {
  const [open, setOpen] = useState(false)
  return (
    <More {...props} onToggle={(e) => setOpen(e.currentTarget.open)}>
      {open && children}
    </More>
  )
}

const newestFirst = [...BIO_THEMES].reverse()

/** The themes of one kind in a row, drawn with this very page. */
function ThemeStrip({
  page,
  blocks,
  pick,
}: {
  page: BioPagePutInput
  blocks: Block[]
  pick: (theme: BioPagePutInput["theme_preset"]) => void
}) {
  const strip = useRef<HTMLDivElement>(null)
  const name = useId()
  const { theme_preset } = page
  const own = BIO_THEME_DETAILS[theme_preset].group
  const [group, setGroup] = useState<ThemeGroup>(own)
  // Undo and "Surprise me" can land on a theme of another kind.
  useEffect(() => setGroup(own), [own])
  // The chosen one can be off the edge.
  // biome-ignore lint/correctness/useExhaustiveDependencies: another group is another row
  useEffect(() => {
    const row = strip.current
    const tile = row?.querySelector<HTMLElement>(
      `[data-theme="${theme_preset}"]`
    )
    if (!row) return
    if (!tile) {
      row.scrollTo({ left: 0 })
      return
    }
    const left = tile.offsetLeft - row.offsetLeft
    if (
      left < row.scrollLeft ||
      left + tile.offsetWidth > row.scrollLeft + row.clientWidth
    )
      row.scrollTo({ left: left - (row.clientWidth - tile.offsetWidth) / 2 })
  }, [theme_preset, group])

  return (
    <fieldset className="min-w-0 space-y-2">
      <legend className="mb-1.5 text-sm text-muted-foreground">
        Theme: {BIO_THEME_DETAILS[theme_preset].label}
      </legend>
      <Segmented
        label="Kind of theme"
        value={group}
        options={(Object.keys(THEME_GROUPS) as ThemeGroup[]).map((value) => ({
          value,
          label: THEME_GROUPS[value],
        }))}
        onChange={setGroup}
      />
      <div
        ref={strip}
        className="relative -mx-1 flex min-w-0 gap-2 overflow-x-auto p-1 pb-3"
      >
        {newestFirst
          .filter((theme) => BIO_THEME_DETAILS[theme].group === group)
          .map((theme) => (
            <label
              key={theme}
              data-theme={theme}
              className={cn(choiceTile, "w-32 shrink-0")}
            >
              <input
                type="radio"
                className="sr-only"
                name={name}
                checked={theme === theme_preset}
                onChange={() => pick(theme)}
              />
              <MiniPage
                page={{
                  ...page,
                  theme_preset: theme,
                  accent_color: null,
                  style: { ...page.style, ...themeLook },
                }}
                blocks={blocks}
                height={200}
              />
              {BIO_THEME_DETAILS[theme].label}
            </label>
          ))}
      </div>
    </fieldset>
  )
}
