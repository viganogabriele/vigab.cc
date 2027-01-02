import { useQueryClient } from "@tanstack/react-query"
import {
  ImagePlus,
  LayoutList,
  Palette,
  RotateCcw,
  Shuffle,
  Sparkles,
  SquareStack,
  SwatchBook,
  Type,
  Wallpaper,
  X,
} from "lucide-react"
import { useEffect, useId, useState } from "react"
import { IconButton } from "@/components/icon-button"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Segmented } from "@/components/ui/segmented"
import { usePresets } from "@/hooks/platform"
import { useAction } from "@/hooks/use-action"
import type { BioPagePutInput } from "@/lib/bio-contract"
import { cn } from "@/lib/utils"
import {
  BIO_THEMES,
  type BioSavedLook,
  type BioStyle,
  bioLookSchema,
  bioStyleSchema,
} from "@/lib/validations"
import {
  BIO_LOOK_KEYS,
  BIO_THEME_DETAILS,
  type BioLookKey,
  ownScheme,
  resolveBioTheme,
  THEME_GROUPS,
  type ThemeGroup,
} from "../bio-presentation"
import { request } from "./api"
import {
  Choice,
  ColorField,
  choiceTile,
  More,
  SectionTabs,
  SwitchField,
} from "./fields"
import { MiniPage } from "./mini-page"
import { type Block, hasOwnStyle } from "./model"

export const lookOptions = {
  header: [
    ["classic", "Classic"],
    ["hero", "Big photo"],
    ["portrait", "Portrait"],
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
    ["tunnel", "Tunnel"],
    ["orbit", "Orbit"],
    ["stars", "Starfield"],
    ["meteors", "Meteors"],
    ["lava", "Lava lamp"],
    ["crystals", "Crystals"],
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
    ["clear", "Clear"],
    ["liquid", "Liquid"],
    ["slab", "3D slab"],
    ["ticket", "Ticket"],
    ["neon", "Neon"],
    ["pop", "Pop"],
    ["holo", "Holo"],
    ["beam", "Beam"],
    ["keycap", "Keycap"],
    ["aurora", "Aurora"],
    ["metal", "Metal"],
    ["window", "Window"],
    ["pixel", "Pixel"],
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

const sections = [
  { value: "theme", label: "Theme", icon: <SwatchBook /> },
  { value: "colors", label: "Colors", icon: <Palette /> },
  { value: "layout", label: "Layout", icon: <LayoutList /> },
  { value: "background", label: "Backdrop", icon: <Wallpaper /> },
  { value: "cards", label: "Cards", icon: <SquareStack /> },
  { value: "motion", label: "Motion", icon: <Sparkles /> },
  { value: "font", label: "Font", icon: <Type /> },
] as const
export type DesignSection = (typeof sections)[number]["value"]

const entranceOptions = [
  { value: "rise", label: "Rise" },
  { value: "zoom", label: "Zoom" },
  { value: "flip", label: "Flip in 3D" },
  { value: "deal", label: "Deal" },
  { value: "slide", label: "Slide" },
  { value: "unfold", label: "Unfold" },
  { value: "drop", label: "Drop" },
  { value: "door", label: "Door" },
  { value: "scroll", label: "On scroll" },
  { value: "none", label: "None" },
] as const

const transitionOptions = [
  { value: "auto", label: "Automatic" },
  { value: "slide", label: "Slide" },
  { value: "sheet", label: "Sheet" },
  { value: "cube", label: "3D cube" },
  { value: "flip", label: "Flip over" },
  { value: "iris", label: "Circle" },
  { value: "dive", label: "Dive in" },
  { value: "fade", label: "Fade" },
  { value: "none", label: "None" },
] as const

const cornerSizes = { sharp: 0, soft: 6, round: 12, extra: 20 }

/** The curve of a corner, close up. */
export function CornerArt({ value }: { value: keyof typeof cornerSizes }) {
  return (
    <span
      aria-hidden="true"
      className="mt-1 h-6 w-10 border-t-2 border-l-2 border-foreground/70"
      style={{ borderTopLeftRadius: cornerSizes[value] }}
    />
  )
}

function random<T>(items: readonly T[]) {
  return items[Math.floor(Math.random() * items.length)]
}

export function DesignPanel({
  page,
  blocks,
  disabled,
  section,
  setSection,
  update,
  addPhoto,
  sameCards,
}: {
  page: BioPagePutInput
  blocks: Block[]
  disabled: boolean
  update: (change: Partial<BioPagePutInput>, tag?: string) => void
  section: DesignSection
  setSection: (section: DesignSection) => void
  addPhoto: () => void
  /** Takes away the style that single cards have of their own. */
  sameCards: () => void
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
    (["hero", "portrait"].includes(current("header")) ||
      current("background") === "photo") && (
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

  const own = ownScheme(page.theme_preset, style.base_color)
  const different = blocks.filter(hasOwnStyle).length

  return (
    <fieldset disabled={disabled} className="min-w-0 space-y-5">
      {needsPhoto}
      <SectionTabs
        label="What to design"
        value={section}
        options={sections}
        onChange={setSection}
      >
        {section === "theme" && (
          <>
            <Themes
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
                  update({
                    accent_color: null,
                    style: { ...style, ...themeLook },
                  })
                }
              >
                <RotateCcw /> Reset to theme
              </Button>
            </div>
            <SavedLooks
              page={page}
              blocks={blocks}
              apply={({ style: saved, ...look }) =>
                update({
                  ...look,
                  // What the page offers is not part of how it looks.
                  style: {
                    ...saved,
                    share: style.share,
                    share_button: style.share_button,
                    share_photo: style.share_photo,
                    share_apps: style.share_apps,
                    search: style.search,
                    menu: style.menu,
                    contact_button: style.contact_button,
                    home_link: style.home_link,
                  },
                })
              }
            />
          </>
        )}
        {section === "colors" && (
          <>
            <Choice
              label="Light or dark"
              value={style.scheme === "theme" ? own : style.scheme}
              options={[
                { value: "light", label: "Always light" },
                { value: "dark", label: "Always dark" },
                { value: "auto", label: "Like the device" },
              ]}
              onChange={(scheme) => setStyle({ scheme })}
            />
            <ColorField
              label="Accent color"
              value={page.accent_color}
              fallback={resolveBioTheme(page.theme_preset, null).accent}
              resetLabel="Use the theme accent"
              onChange={(accent_color) =>
                update({ accent_color }, "accent_color")
              }
            />
            <ColorField
              label="Background color"
              hint="Text and cards adapt so they stay readable."
              value={style.base_color}
              fallback={theme.background}
              resetLabel="Use the theme background"
              onChange={(base_color) =>
                setStyle(
                  {
                    base_color,
                    // A page fixed on the other side would never show it.
                    ...(base_color &&
                      style.scheme !== "auto" && {
                        scheme: ownScheme(page.theme_preset, base_color),
                      }),
                  },
                  "base_color"
                )
              }
            />
          </>
        )}
        {section === "layout" && (
          <>
            <Choice
              label="Cards"
              value={page.layout_mode}
              options={(["bento", "list"] as const).map((value) => ({
                value,
                label: value === "bento" ? "Grid" : "List",
                art: (
                  <MiniPage
                    page={{ ...page, layout_mode: value }}
                    blocks={blocks}
                    only="cards"
                    height={90}
                  />
                ),
              }))}
              onChange={(layout_mode) => update({ layout_mode })}
            />
            <Choice
              label="Space"
              value={style.spacing}
              options={[
                { value: "roomy", label: "Roomy" },
                { value: "compact", label: "Fit on one screen" },
              ]}
              onChange={(spacing) => setStyle({ spacing })}
            />
            {look("header", "Header", 3, (value) =>
              ["hero", "portrait"].includes(value) && !page.avatar_url ? (
                <span className="grid h-[110px] w-full place-content-center justify-items-center gap-1 rounded-md bg-muted text-muted-foreground">
                  <ImagePlus className="size-5" /> Needs a photo
                </span>
              ) : (
                mini("header", value, "header", 110)
              )
            )}
            {page.avatar_url && page.avatar_cutout_url && (
              <Choice
                label="Photo"
                value={style.photo}
                options={[
                  { value: "full", label: "With background" },
                  { value: "cutout", label: "Without background" },
                ]}
                onChange={(photo) => setStyle({ photo })}
              />
            )}
            {page.avatar_url && current("header") === "portrait" && (
              <>
                <Choice
                  label="Portrait size"
                  value={style.portrait_size}
                  options={[
                    { value: "small", label: "Small" },
                    { value: "medium", label: "Medium" },
                    { value: "large", label: "Half the page" },
                  ]}
                  onChange={(portrait_size) => setStyle({ portrait_size })}
                />
                {style.photo === "cutout" && page.avatar_cutout_url && (
                  <>
                    <Choice
                      label="Behind the portrait"
                      value={style.portrait_back}
                      options={[
                        { value: "disc", label: "Disc" },
                        { value: "ring", label: "Ring" },
                        { value: "arch", label: "Arch" },
                        { value: "glow", label: "Glow" },
                        { value: "none", label: "Nothing" },
                      ]}
                      onChange={(portrait_back) => setStyle({ portrait_back })}
                    />
                    <fieldset
                      disabled={style.portrait_back === "none"}
                      className="min-w-0 disabled:opacity-50"
                    >
                      <ColorField
                        label="Color behind the portrait"
                        value={style.portrait_color}
                        fallback={
                          resolveBioTheme(page.theme_preset, page.accent_color)
                            .accent
                        }
                        resetLabel="Use the accent color"
                        onChange={(portrait_color) =>
                          setStyle({ portrait_color }, "portrait_color")
                        }
                      />
                    </fieldset>
                  </>
                )}
              </>
            )}
            {page.avatar_url &&
              !(style.photo === "cutout" && page.avatar_cutout_url) &&
              !["hero", "portrait", "frame"].includes(current("header")) && (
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
          </>
        )}
        {section === "background" &&
          look("background", "Behind the page", 5, (value) =>
            mini("background", value, "header", 48)
          )}
        {section === "motion" && (
          <>
            <SwitchField
              label="Animations"
              hint="Always off for visitors who prefer less motion."
              checked={style.motion}
              onChange={(motion) => setStyle({ motion })}
            />
            <Choice
              label="How the cards come in"
              value={style.entrance}
              columns={4}
              options={entranceOptions}
              onChange={(entrance) => setStyle({ entrance })}
            />
            <Choice
              label="When it opens from another of your pages"
              value={style.transition}
              columns={3}
              options={transitionOptions}
              onChange={(transition) => setStyle({ transition })}
            />
            {look("depth", "When the pointer is over a card", 2, () => null)}
            <p className="text-xs text-muted-foreground">
              Back plays the same change in reverse. To make one card float,
              swing or turn, click it in the preview and open Style.
            </p>
          </>
        )}
        {section === "cards" && (
          <>
            <div className="flex min-h-9 items-center justify-between gap-3">
              <p className="text-xs text-muted-foreground">
                {different
                  ? `${different} ${different === 1 ? "card has its" : "cards have their"} own style.`
                  : "For all cards. Click one in the preview to give it its own style."}
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!different}
                onClick={sameCards}
              >
                Make all the same
              </Button>
            </div>
            {look("cards", "Style", 6, (value) =>
              mini("cards", value, "cards", 46)
            )}
            {look("corners", "Corners", 4, (value) => (
              <CornerArt value={value as keyof typeof cornerSizes} />
            ))}
          </>
        )}
        {section === "font" &&
          look("font", "Font", 3, (value) => (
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
      </SectionTabs>
    </fieldset>
  )
}

/** Looks kept with a name, to use on every page. */
function SavedLooks({
  page,
  blocks,
  apply,
}: {
  page: BioPagePutInput
  blocks: Block[]
  apply: (look: BioSavedLook) => void
}) {
  const client = useQueryClient()
  const { data: presets = [] } = usePresets()
  const [name, setName] = useState("")
  const [busy, run] = useAction()
  const saved = presets.flatMap(({ kind, name, data }) => {
    if (kind !== "look") return []
    const look = bioLookSchema.safeParse(data)
    return look.success ? [{ name, look: look.data }] : []
  })
  const send = (method: "PUT" | "DELETE", name: string, body?: BioSavedLook) =>
    run(
      async () => {
        await request(`presets/look/${encodeURIComponent(name)}`, method, body)
        await client.invalidateQueries({ queryKey: ["presets"] })
      },
      body ? "Look saved" : "Look deleted"
    )
  return (
    <More title="Your looks" summary={saved.length || "None yet"}>
      {saved.length > 0 && (
        <div className="grid grid-cols-4 gap-2">
          {saved.map(({ name, look }) => (
            <div key={name} className="relative">
              <button
                type="button"
                className={cn(choiceTile, "w-full")}
                onClick={() => apply(look)}
              >
                <MiniPage
                  page={{ ...page, ...look }}
                  blocks={blocks}
                  height={112}
                />
                <span className="w-full truncate">{name}</span>
              </button>
              <IconButton
                label={`Delete ${name}`}
                className="absolute top-0.5 right-0.5 size-6 bg-background/80"
                disabled={busy}
                onClick={() => send("DELETE", name)}
              >
                <X />
              </IconButton>
            </div>
          ))}
        </div>
      )}
      <form
        className="flex gap-2"
        onSubmit={async (event) => {
          event.preventDefault()
          const { theme_preset, accent_color, layout_mode, style } = page
          if (
            name.trim() &&
            (await send("PUT", name.trim(), {
              theme_preset,
              accent_color,
              layout_mode,
              style,
            }))
          )
            setName("")
        }}
      >
        <Input
          aria-label="Name of this look"
          placeholder="Name of this look"
          maxLength={50}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <Button type="submit" variant="outline" disabled={busy || !name.trim()}>
          Save this look
        </Button>
      </form>
    </More>
  )
}

const newestFirst = [...BIO_THEMES].reverse()

/** The themes of one kind, drawn with this very page. */
function Themes({
  page,
  blocks,
  pick,
}: {
  page: BioPagePutInput
  blocks: Block[]
  pick: (theme: BioPagePutInput["theme_preset"]) => void
}) {
  const name = useId()
  const { theme_preset } = page
  const own = BIO_THEME_DETAILS[theme_preset].group
  const [group, setGroup] = useState<ThemeGroup>(own)
  // Undo and "Surprise me" can land on a theme of another kind.
  useEffect(() => setGroup(own), [own])

  return (
    <fieldset className="min-w-0 space-y-2">
      <legend className="mb-1.5 text-sm text-muted-foreground">
        Theme: {BIO_THEME_DETAILS[theme_preset].label}
      </legend>
      <Segmented
        label="Kind of theme"
        className="w-full"
        value={group}
        options={(Object.keys(THEME_GROUPS) as ThemeGroup[]).map((value) => ({
          value,
          label: THEME_GROUPS[value],
        }))}
        onChange={setGroup}
      />
      <div className="grid grid-cols-4 gap-2">
        {newestFirst
          .filter((theme) => BIO_THEME_DETAILS[theme].group === group)
          .map((theme) => (
            <label key={theme} className={choiceTile}>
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
                height={112}
              />
              {BIO_THEME_DETAILS[theme].label}
            </label>
          ))}
      </div>
    </fieldset>
  )
}
