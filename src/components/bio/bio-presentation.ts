import type { CSSProperties } from "react"
import type { BioIconKey } from "@/lib/bio-icon-keys"
import { splitCode } from "@/lib/codes"
import type { BioBlock, BioPage } from "@/lib/schemas"
import { type BioStyle, isSafeHref, isStoredShortCode } from "@/lib/validations"

type ThemeName = BioPage["theme_preset"]
export const BIO_LOOK_KEYS = [
  "header",
  "background",
  "cards",
  "corners",
  "font",
  "depth",
] as const
export type BioLookKey = (typeof BIO_LOOK_KEYS)[number]
type Palette = {
  accent: string
  background: string
  surface: string
  border: string
  text: string
  muted: string
}
/** How the editor sorts the themes. */
export const THEME_GROUPS = {
  calm: "Calm",
  bold: "Bold",
  depth: "Glass and 3D",
} as const
export type ThemeGroup = keyof typeof THEME_GROUPS
type Theme = Palette & {
  label: string
  group: ThemeGroup
  /** What each "auto" style option means in this theme. */
  look: { [K in BioLookKey]: Exclude<BioStyle[K], "auto"> }
}

export const BIO_THEME_DETAILS: Record<ThemeName, Theme> = {
  chrome: {
    label: "Chrome",
    group: "depth",
    accent: "#a9c7ff",
    background: "#0b0c0f",
    surface: "#23262c",
    border: "#4b5059",
    text: "#f4f6fa",
    muted: "#c2c7d1",
    look: {
      header: "poster",
      background: "crystals",
      cards: "metal",
      corners: "round",
      font: "wide",
      depth: "tilt",
    },
  },
  arcade: {
    label: "Arcade",
    group: "bold",
    accent: "#ffe14d",
    background: "#120a2e",
    surface: "#22144d",
    border: "#6a45d6",
    text: "#fdf7ff",
    muted: "#cdbdf2",
    look: {
      header: "classic",
      background: "meteors",
      cards: "pixel",
      corners: "sharp",
      font: "mono",
      depth: "flat",
    },
  },
  lava: {
    label: "Lava lamp",
    group: "depth",
    accent: "#ff7a45",
    background: "#1d0620",
    surface: "#34102f",
    border: "#743052",
    text: "#fff2ea",
    muted: "#eabccb",
    look: {
      header: "hero",
      background: "lava",
      cards: "aurora",
      corners: "extra",
      font: "rounded",
      depth: "tilt",
    },
  },
  desktop: {
    label: "Desktop",
    group: "bold",
    accent: "#2456d6",
    background: "#8fd0d6",
    surface: "#fbfaf5",
    border: "#1c2b33",
    text: "#13212a",
    muted: "#33474f",
    look: {
      header: "classic",
      background: "dots",
      cards: "window",
      corners: "soft",
      font: "grotesk",
      depth: "flat",
    },
  },
  spectrum: {
    accent: "#baff36",
    background: "#091412",
    surface: "#16271d",
    border: "#49644d",
    text: "#efffea",
    muted: "#c0d9c0",
    label: "Spectrum",
    group: "depth",
    look: {
      header: "poster",
      background: "equalizer",
      cards: "outline",
      corners: "soft",
      font: "technical",
      depth: "tilt",
    },
  },
  eclipse: {
    accent: "#ffb259",
    background: "#100e14",
    surface: "#211c24",
    border: "#5b4339",
    text: "#fff4de",
    muted: "#dec7b6",
    label: "Eclipse",
    group: "depth",
    look: {
      header: "hero",
      background: "corona",
      cards: "hairline",
      corners: "round",
      font: "serif",
      depth: "tilt",
    },
  },
  tide: {
    accent: "#007b83",
    background: "#e6faf4",
    surface: "#f4fffb",
    border: "#94cac4",
    text: "#06383d",
    muted: "#355f60",
    label: "Tide",
    group: "depth",
    look: {
      header: "classic",
      background: "waves",
      cards: "liquid",
      corners: "extra",
      font: "elegant",
      depth: "flat",
    },
  },
  helix: {
    accent: "#e4a0ff",
    background: "#170823",
    surface: "#2b1139",
    border: "#81439a",
    text: "#fff6ff",
    muted: "#e3bfea",
    label: "Helix",
    group: "depth",
    look: {
      header: "frame",
      background: "coil",
      cards: "neon",
      corners: "round",
      font: "wide",
      depth: "tilt",
    },
  },
  vinyl: {
    accent: "#ec481b",
    background: "#fff0cd",
    surface: "#fff9e7",
    border: "#281911",
    text: "#221813",
    muted: "#674737",
    label: "Vinyl",
    group: "depth",
    look: {
      header: "poster",
      background: "records",
      cards: "slab",
      corners: "sharp",
      font: "condensed",
      depth: "tilt",
    },
  },
  prism: {
    accent: "#79eaff",
    background: "#090e26",
    surface: "#182040",
    border: "#334275",
    text: "#f3faff",
    muted: "#beccef",
    label: "Prism",
    group: "depth",
    look: {
      header: "hero",
      background: "cubes",
      cards: "glass",
      corners: "extra",
      font: "grotesk",
      depth: "tilt",
    },
  },
  "minimal-dark": {
    label: "Midnight",
    group: "calm",
    accent: "#b8e3d3",
    background: "#101113",
    surface: "#1b1c20",
    border: "#33353a",
    text: "#f0f3f1",
    muted: "#b6bfb8",
    look: {
      header: "classic",
      background: "glow",
      cards: "solid",
      corners: "round",
      font: "system",
      depth: "flat",
    },
  },
  "clean-light": {
    label: "Daylight",
    group: "calm",
    accent: "#2f5bea",
    background: "#f6f7f9",
    surface: "#ffffff",
    border: "#e1e4ea",
    text: "#14171c",
    muted: "#59616e",
    look: {
      header: "classic",
      background: "plain",
      cards: "solid",
      corners: "round",
      font: "grotesk",
      depth: "flat",
    },
  },
  "warm-editorial": {
    label: "Editorial",
    group: "calm",
    accent: "#176b5d",
    background: "#f5f1e8",
    surface: "#fffaf0",
    border: "#dfd3bf",
    text: "#2e261e",
    muted: "#5f5346",
    look: {
      header: "classic",
      background: "glow",
      cards: "solid",
      corners: "soft",
      font: "serif",
      depth: "flat",
    },
  },
  "frosted-glass": {
    label: "Frosted",
    group: "depth",
    accent: "#9dbcff",
    background: "#0d1530",
    surface: "#39436b",
    border: "#5a668f",
    text: "#f4f6ff",
    muted: "#ccd4ee",
    look: {
      header: "classic",
      background: "aurora",
      cards: "glass",
      corners: "extra",
      font: "system",
      depth: "flat",
    },
  },
  "neo-brutal": {
    label: "Brutal",
    group: "bold",
    accent: "#ff6b4a",
    background: "#fff1cf",
    surface: "#ffffff",
    border: "#111111",
    text: "#111111",
    muted: "#474747",
    look: {
      header: "classic",
      background: "dots",
      cards: "pop",
      corners: "soft",
      font: "display",
      depth: "flat",
    },
  },
  terminal: {
    label: "Terminal",
    group: "bold",
    accent: "#5dff8f",
    background: "#080c09",
    surface: "#0f1611",
    border: "#28482f",
    text: "#cdf7d3",
    muted: "#86b98d",
    look: {
      header: "classic",
      background: "plain",
      cards: "outline",
      corners: "sharp",
      font: "mono",
      depth: "flat",
    },
  },
  synthwave: {
    label: "Synthwave",
    group: "bold",
    accent: "#ff6fb1",
    background: "#150a2c",
    surface: "#241447",
    border: "#4b2f82",
    text: "#fbeeff",
    muted: "#c9b2e6",
    look: {
      header: "classic",
      background: "grid",
      cards: "solid",
      corners: "soft",
      font: "grotesk",
      depth: "flat",
    },
  },
  forest: {
    label: "Forest",
    group: "calm",
    accent: "#e5bd5b",
    background: "#0f1f19",
    surface: "#183027",
    border: "#2f4d40",
    text: "#f1f3e8",
    muted: "#b3c4b6",
    look: {
      header: "classic",
      background: "glow",
      cards: "flat",
      corners: "round",
      font: "serif",
      depth: "flat",
    },
  },
  ember: {
    label: "Ember",
    group: "bold",
    accent: "#ff3b5c",
    background: "#4a0412",
    surface: "#64091c",
    border: "#8d1a30",
    text: "#fff1ee",
    muted: "#f2bdbf",
    look: {
      header: "hero",
      background: "plain",
      cards: "fill",
      corners: "extra",
      font: "wide",
      depth: "flat",
    },
  },
  liquid: {
    label: "Liquid",
    group: "depth",
    accent: "#8b7bff",
    background: "#0b0a1f",
    surface: "#262350",
    border: "#4a4588",
    text: "#f7f5ff",
    muted: "#d3cef2",
    look: {
      header: "poster",
      background: "mesh",
      cards: "glass",
      corners: "extra",
      font: "grotesk",
      depth: "flat",
    },
  },
  horizon: {
    label: "Horizon",
    group: "bold",
    accent: "#ff8a4c",
    background: "#12071f",
    surface: "#1f0f33",
    border: "#4c2a66",
    text: "#fff3ea",
    muted: "#d9bfd8",
    look: {
      header: "classic",
      background: "horizon",
      cards: "neon",
      corners: "round",
      font: "wide",
      depth: "flat",
    },
  },
  headline: {
    label: "Headline",
    group: "bold",
    accent: "#ff4a1c",
    background: "#f1eee6",
    surface: "#fbf9f4",
    border: "#1a1917",
    text: "#141311",
    muted: "#57534b",
    look: {
      header: "poster",
      background: "plain",
      cards: "outline",
      corners: "sharp",
      font: "condensed",
      depth: "flat",
    },
  },
  pearl: {
    label: "Pearl",
    group: "depth",
    accent: "#e2569b",
    background: "#fbf4f8",
    surface: "#ffffff",
    border: "#ecdbe6",
    text: "#2b1b2b",
    muted: "#6b5669",
    look: {
      header: "hero",
      background: "mesh",
      cards: "glass",
      corners: "round",
      font: "elegant",
      depth: "flat",
    },
  },
  ambient: {
    label: "Ambient",
    group: "calm",
    accent: "#f0e6d8",
    background: "#0f0f12",
    surface: "#26262b",
    border: "#46464e",
    text: "#faf8f5",
    muted: "#cfcac4",
    look: {
      header: "hero",
      background: "photo",
      cards: "glass",
      corners: "round",
      font: "elegant",
      depth: "flat",
    },
  },
  polinetwork: {
    label: "PoliNetwork",
    group: "depth",
    accent: "#51a2ff",
    background: "#f1f5f9",
    surface: "#f8fafc",
    border: "#cad5e2",
    text: "#020618",
    muted: "#314158",
    look: {
      header: "classic",
      background: "orbs",
      cards: "clear",
      corners: "round",
      font: "network",
      depth: "flat",
    },
  },
  bento: {
    label: "Bento",
    group: "calm",
    accent: "#18181b",
    background: "#ffffff",
    surface: "#ffffff",
    border: "#e6e6ea",
    text: "#141416",
    muted: "#5f5f68",
    look: {
      header: "classic",
      background: "plain",
      cards: "tile",
      corners: "extra",
      font: "rounded",
      depth: "flat",
    },
  },
  "liquid-glass": {
    label: "Liquid glass",
    group: "depth",
    accent: "#5eead4",
    background: "#05090f",
    surface: "#141c26",
    border: "#33404e",
    text: "#f5fbfd",
    muted: "#dbe6ec",
    look: {
      header: "classic",
      background: "spheres",
      cards: "liquid",
      corners: "extra",
      font: "system",
      depth: "flat",
    },
  },
  spatial: {
    label: "3D",
    group: "depth",
    accent: "#241009",
    background: "#ff7a3d",
    surface: "#fff3ea",
    border: "#e2b79c",
    text: "#1d0c05",
    muted: "#4c2413",
    look: {
      header: "classic",
      background: "ring",
      cards: "slab",
      corners: "round",
      font: "display",
      depth: "tilt",
    },
  },
  ticket: {
    label: "Ticket",
    group: "bold",
    accent: "#d02a1c",
    background: "#ffcb1f",
    surface: "#fffaec",
    border: "#d9c48b",
    text: "#1b1408",
    muted: "#54430f",
    look: {
      header: "poster",
      background: "plain",
      cards: "ticket",
      corners: "soft",
      font: "condensed",
      depth: "flat",
    },
  },
  gabriele: {
    label: "Gabriele",
    group: "bold",
    accent: "#78a9ff",
    background: "#080b16",
    surface: "#101427",
    border: "#252c42",
    text: "#edf1ff",
    muted: "#a8b0c8",
    look: {
      header: "frame",
      background: "blueprint",
      cards: "hairline",
      corners: "sharp",
      font: "technical",
      depth: "flat",
    },
  },
  hologram: {
    label: "Hologram",
    group: "depth",
    accent: "#7df9ff",
    background: "#0b0720",
    surface: "#1b1440",
    border: "#3f337a",
    text: "#f5f3ff",
    muted: "#c9c2ee",
    look: {
      header: "classic",
      background: "tunnel",
      cards: "holo",
      corners: "round",
      font: "wide",
      depth: "tilt",
    },
  },
  cosmos: {
    label: "Cosmos",
    group: "depth",
    accent: "#b9a7ff",
    background: "#05060f",
    surface: "#14162b",
    border: "#2e3258",
    text: "#f3f2ff",
    muted: "#bdbfe0",
    look: {
      header: "classic",
      background: "stars",
      cards: "glass",
      corners: "extra",
      font: "grotesk",
      depth: "tilt",
    },
  },
  orbit: {
    label: "Orbit",
    group: "depth",
    accent: "#ffd166",
    background: "#0a0a0c",
    surface: "#17161a",
    border: "#34313a",
    text: "#fbf7ee",
    muted: "#c4beb0",
    look: {
      header: "classic",
      background: "orbit",
      cards: "beam",
      corners: "round",
      font: "technical",
      depth: "tilt",
    },
  },
  keycap: {
    label: "Keyboard",
    group: "bold",
    accent: "#e8490f",
    background: "#e7e5e0",
    surface: "#f8f7f4",
    border: "#c9c6bd",
    text: "#1d1b17",
    muted: "#4f4b43",
    look: {
      header: "classic",
      background: "dots",
      cards: "keycap",
      corners: "soft",
      font: "rounded",
      depth: "flat",
    },
  },
}

/** Each theme again, dark if it is light and light if it is dark. */
export const BIO_OTHER_PALETTES: Record<ThemeName, Palette> = {
  chrome: {
    accent: "#2c5bd4",
    background: "#e6e8ec",
    surface: "#f7f8fa",
    border: "#b3b8c2",
    text: "#15181d",
    muted: "#4d535e",
  },
  arcade: {
    accent: "#b3126b",
    background: "#e9f3ff",
    surface: "#ffffff",
    border: "#1b1440",
    text: "#1b1440",
    muted: "#4d4577",
  },
  lava: {
    accent: "#c22f0f",
    background: "#ffe9d6",
    surface: "#fff8f0",
    border: "#eebf9d",
    text: "#3a1210",
    muted: "#7a4234",
  },
  desktop: {
    accent: "#8fb4ff",
    background: "#0d2a33",
    surface: "#173b45",
    border: "#4c7a84",
    text: "#eefafb",
    muted: "#b7d3d7",
  },
  spectrum: {
    accent: "#406f00",
    background: "#f3ffda",
    surface: "#fbfff3",
    border: "#b1d37d",
    text: "#152717",
    muted: "#405733",
  },
  eclipse: {
    accent: "#ac4907",
    background: "#fff2dc",
    surface: "#fff9ed",
    border: "#e6c291",
    text: "#301910",
    muted: "#734733",
  },
  tide: {
    accent: "#64f4d2",
    background: "#052830",
    surface: "#103f45",
    border: "#427578",
    text: "#ebfffa",
    muted: "#bbe3de",
  },
  helix: {
    accent: "#8325aa",
    background: "#f9eaff",
    surface: "#fffaff",
    border: "#d7afe9",
    text: "#300c44",
    muted: "#66417b",
  },
  vinyl: {
    accent: "#ff8651",
    background: "#201714",
    surface: "#34241f",
    border: "#996047",
    text: "#fff0cd",
    muted: "#e6c1a6",
  },
  prism: {
    accent: "#1259cc",
    background: "#e6f6ff",
    surface: "#f6fcff",
    border: "#aec9ec",
    text: "#101e40",
    muted: "#415678",
  },
  "minimal-dark": {
    accent: "#1f7a5c",
    background: "#f4f7f5",
    surface: "#ffffff",
    border: "#dde4df",
    text: "#141816",
    muted: "#566059",
  },
  "clean-light": {
    accent: "#7d9bff",
    background: "#0f1218",
    surface: "#191d26",
    border: "#2c3240",
    text: "#f2f4f8",
    muted: "#aab2c0",
  },
  "warm-editorial": {
    accent: "#6cc5b3",
    background: "#1c1712",
    surface: "#28211a",
    border: "#43382c",
    text: "#f5ecdd",
    muted: "#c9baa4",
  },
  "frosted-glass": {
    accent: "#3a63d6",
    background: "#eaf0ff",
    surface: "#ffffff",
    border: "#c9d5f2",
    text: "#131a33",
    muted: "#4d5878",
  },
  "neo-brutal": {
    accent: "#ff6b4a",
    background: "#17130c",
    surface: "#262016",
    border: "#fff1cf",
    text: "#fff1cf",
    muted: "#d3c7a8",
  },
  terminal: {
    accent: "#167a3a",
    background: "#f2f8f2",
    surface: "#ffffff",
    border: "#b5d3b9",
    text: "#10311a",
    muted: "#3e6246",
  },
  synthwave: {
    accent: "#cb2a7d",
    background: "#fbf0fb",
    surface: "#ffffff",
    border: "#e6c9ea",
    text: "#2a1040",
    muted: "#6a4c80",
  },
  forest: {
    accent: "#9a7416",
    background: "#f3f4ea",
    surface: "#fdfdf6",
    border: "#d3dac6",
    text: "#16291f",
    muted: "#4f6355",
  },
  ember: {
    accent: "#d91f41",
    background: "#ffe9e6",
    surface: "#fff6f4",
    border: "#f3c3bf",
    text: "#43060f",
    muted: "#853843",
  },
  liquid: {
    accent: "#6a57f0",
    background: "#f0eeff",
    surface: "#ffffff",
    border: "#d3cdf7",
    text: "#17133a",
    muted: "#524c7c",
  },
  horizon: {
    accent: "#e2662a",
    background: "#fff3ea",
    surface: "#fffaf5",
    border: "#f0d0bd",
    text: "#2b1233",
    muted: "#6d4f70",
  },
  headline: {
    accent: "#ff5a30",
    background: "#151412",
    surface: "#201e1b",
    border: "#f1eee6",
    text: "#f6f3ea",
    muted: "#b9b4a8",
  },
  pearl: {
    accent: "#f07fb8",
    background: "#1d121c",
    surface: "#2c1c2a",
    border: "#4e3549",
    text: "#fbeff6",
    muted: "#d2b7c9",
  },
  ambient: {
    accent: "#7a6248",
    background: "#f6f3ee",
    surface: "#ffffff",
    border: "#ddd6cb",
    text: "#1d1b18",
    muted: "#5f5a52",
  },
  polinetwork: {
    accent: "#7cc4ff",
    background: "#17324c",
    surface: "#0b4468",
    border: "#3a6a90",
    text: "#f8fafc",
    muted: "#dae6f1",
  },
  bento: {
    accent: "#f4f4f5",
    background: "#0c0c0e",
    surface: "#18181b",
    border: "#2c2c31",
    text: "#f7f7f8",
    muted: "#b4b4bd",
  },
  "liquid-glass": {
    accent: "#0b7a6b",
    background: "#e9eef2",
    surface: "#ffffff",
    border: "#c9d3db",
    text: "#0b1620",
    muted: "#3d4c59",
  },
  spatial: {
    accent: "#ff8a4f",
    background: "#17110e",
    surface: "#2c211b",
    border: "#4b3a30",
    text: "#fff4ec",
    muted: "#d8c1b3",
  },
  ticket: {
    accent: "#ffcb1f",
    background: "#14110a",
    surface: "#2b2516",
    border: "#4d4228",
    text: "#fff5d6",
    muted: "#d3c49a",
  },
  gabriele: {
    accent: "#2f63d6",
    background: "#f3f5fc",
    surface: "#ffffff",
    border: "#d3daec",
    text: "#0b1022",
    muted: "#4a5470",
  },
  hologram: {
    accent: "#0a6f86",
    background: "#eef6ff",
    surface: "#ffffff",
    border: "#c6d3f0",
    text: "#14103a",
    muted: "#474078",
  },
  cosmos: {
    accent: "#5b42d6",
    background: "#f1f0ff",
    surface: "#ffffff",
    border: "#d2cff2",
    text: "#15132e",
    muted: "#4c4a74",
  },
  orbit: {
    accent: "#8f5f00",
    background: "#fbf6ea",
    surface: "#ffffff",
    border: "#e5dcc4",
    text: "#211c10",
    muted: "#5b533f",
  },
  keycap: {
    accent: "#ff7a45",
    background: "#151517",
    surface: "#232327",
    border: "#3b3b41",
    text: "#f4f2ee",
    muted: "#bdb9b1",
  },
}

/** Colors people know these places by, dark enough for a white icon. */
export const BRAND_COLORS: Partial<Record<BioIconKey, string>> = {
  "apple-podcasts": "#9933cc",
  behance: "#1769ff",
  bluesky: "#0a7aff",
  calendar: "#f04438",
  discord: "#5865f2",
  dribbble: "#ea4c89",
  graduation: "#7a5af8",
  instagram: "#e1306c",
  linkedin: "#0a66c2",
  mail: "#0b8fd0",
  mastodon: "#6364ff",
  phone: "#0e9f5e",
  project: "#dd7208",
  rss: "#dd6a12",
  spotify: "#17a047",
  substack: "#ee5a0c",
  telegram: "#2196d3",
  twitch: "#9146ff",
  whatsapp: "#199c4a",
  youtube: "#ff0033",
}

export function resolveBioTheme(preset: ThemeName, accent: string | null) {
  const name = Object.hasOwn(BIO_THEME_DETAILS, preset)
    ? preset
    : "minimal-dark"
  return {
    name,
    accent:
      accent && /^#[\da-f]{6}$/i.test(accent)
        ? accent
        : BIO_THEME_DETAILS[name].accent,
  }
}

const isDark = (background: string) =>
  getAccentTextColor(background) === "#ffffff"

/** The side a page is on before anybody chooses one. */
export const ownScheme = (theme: ThemeName, base: string | null) =>
  isDark(base ?? BIO_THEME_DETAILS[theme].background) ? "dark" : "light"

const paletteVars = (colors: Palette) => ({
  "--bio-accent": colors.accent,
  "--bio-on-accent": getAccentTextColor(colors.accent),
  "--bio-background": colors.background,
  "--bio-surface": colors.surface,
  "--bio-border": colors.border,
  "--bio-text": colors.text,
  "--bio-muted": colors.muted,
})

/** Colors and data attributes of a page, with every "auto" option settled. */
export function resolveBioLook(
  page: Pick<BioPage, "theme_preset" | "accent_color" | "style">,
  side?: "light" | "dark"
) {
  const { name, accent } = resolveBioTheme(page.theme_preset, page.accent_color)
  const { look, ...theme }: Theme = BIO_THEME_DETAILS[name]
  const { style } = page
  const base = style.base_color
  // A custom background brings its own readable text and matching surfaces.
  const text = base ? getAccentTextColor(base) : theme.text
  const mix = (amount: number) =>
    `color-mix(in srgb, ${text} ${amount}%, ${base})`

  const own = paletteVars({
    accent,
    text,
    background: base ?? theme.background,
    surface: base ? mix(7) : theme.surface,
    border: base ? mix(20) : theme.border,
    muted: base ? mix(82) : theme.muted,
  })
  const dark = isDark(base ?? theme.background)
  // A custom background can already be on the theme's other side.
  const other = paletteVars({
    ...(dark === isDark(theme.background) ? BIO_OTHER_PALETTES[name] : theme),
    ...(page.accent_color && { accent }),
  })
  // The stylesheet picks one of the two sides, unless the editor asks for one.
  const auto = style.scheme === "auto" && !side
  const wanted =
    style.scheme === "auto"
      ? side
      : style.scheme === "theme"
        ? undefined
        : style.scheme
  const flip = !!wanted && (wanted === "dark") !== dark
  const named = (prefix: string, colors: typeof own) =>
    Object.fromEntries(
      Object.entries(colors).map(([key, value]) => [
        key.replace("--bio-", prefix),
        value,
      ])
    )
  const vars = (
    auto
      ? {
          ...named(dark ? "--dark-" : "--light-", own),
          ...named(dark ? "--light-" : "--dark-", other),
        }
      : flip
        ? other
        : own
  ) as CSSProperties

  const pick = <K extends BioLookKey>(key: K) =>
    style[key] === "auto" ? look[key] : style[key]

  return {
    name,
    vars,
    attributes: {
      // Gradients made from the accent are tuned for one or the other.
      "data-scheme": auto ? "auto" : dark !== flip ? "dark" : "light",
      "data-header": pick("header"),
      "data-background": pick("background"),
      "data-cards": pick("cards"),
      "data-corners": pick("corners"),
      "data-font": pick("font"),
      "data-depth": pick("depth"),
      "data-avatar": style.avatar_shape,
      "data-socials": style.socials,
      "data-motion": style.motion,
      "data-entrance": style.entrance,
      "data-spacing": style.spacing,
    },
  }
}

/**
 * The profile photo of a page: without background only if its look asks for it.
 * Everything that crops the photo or fills a shape with it uses `avatar_url`.
 */
export function pagePhoto({
  avatar_url,
  avatar_cutout_url,
  style,
}: Pick<BioPage, "avatar_url" | "avatar_cutout_url" | "style">) {
  const cutout = style.photo === "cutout" && !!avatar_url && !!avatar_cutout_url
  return { url: cutout ? avatar_cutout_url : avatar_url, cutout }
}

/** The same for two pages with the same colors and background. */
export function sceneOf(
  page: Pick<
    BioPage,
    | "theme_preset"
    | "accent_color"
    | "style"
    | "avatar_url"
    | "avatar_cutout_url"
  >
) {
  const { vars, attributes } = resolveBioLook(page)
  const background = attributes["data-background"]
  return JSON.stringify([
    vars,
    attributes["data-scheme"],
    background,
    background === "photo" && page.avatar_url,
  ])
}

export function getAccentTextColor(hex: string) {
  const red = linearChannel(hex.slice(1, 3))
  const green = linearChannel(hex.slice(3, 5))
  const blue = linearChannel(hex.slice(5, 7))
  const luminance = 0.2126 * red + 0.7152 * green + 0.0722 * blue

  const whiteContrast = 1.05 / (luminance + 0.05)
  const blackContrast = (luminance + 0.05) / 0.05
  return blackContrast >= whiteContrast ? "#000000" : "#ffffff"
}

function linearChannel(hex: string) {
  const value = Number.parseInt(hex, 16) / 255
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
}

export function getBioHref(
  block: Pick<BioBlock, "url_id" | "direct_url" | "short_code">
) {
  if (block.url_id != null) {
    const code = block.short_code
    if (!code || !isStoredShortCode(code)) return null
    const { host, path } = splitCode(code)
    return host ? `https://${host}/${path}?src=bio` : `/${path}?src=bio`
  }

  return block.direct_url && isSafeHref(block.direct_url)
    ? block.direct_url
    : null
}

/** Widest first: phones are under 640px, tablets under 1024px. */
export const BIO_SCREENS = ["desktop", "tablet", "phone"] as const
export type BioScreen = (typeof BIO_SCREENS)[number]

/** One way a card is drawn, and the screens that get it: all when unset. */
export type CardVariant<T> = { screens?: readonly BioScreen[]; block: T }

/** Whether a card is on this kind of screen. */
export function showsOn(look: BioBlock["look"], screen: BioScreen): boolean {
  if (!look) return true
  const { show, tablet } = look
  if (screen === "phone") return show !== "desktop"
  if (screen === "desktop" || !tablet || tablet.show === "auto")
    return show !== "phone"
  return tablet.show === "on"
}

/** The card as one kind of screen shows it; the same object if nothing differs. */
function onScreen<T extends Pick<BioBlock, "bento_size" | "look">>(
  block: T,
  screen: BioScreen
): T {
  const { look } = block
  const own = screen === "desktop" ? null : look?.[screen]
  const image = screen === "phone" ? look?.phone_image : undefined
  if (!look || (!own && !image)) return block
  const size = own && own.size !== "auto" ? own.size : block.bento_size
  const cards = own && own.cards !== "auto" ? own.cards : look.cards
  const corners = own && own.corners !== "auto" ? own.corners : look.corners
  const object =
    !own || own.object === "auto"
      ? look.object
      : own.object === "none"
        ? "auto"
        : own.object
  if (
    !image &&
    size === block.bento_size &&
    cards === look.cards &&
    corners === look.corners &&
    object === look.object
  )
    return block
  return {
    ...block,
    ...(image ? { image_url: image } : {}),
    bento_size: size,
    look: { ...look, cards, corners, object },
  }
}

const drawn = ({ bento_size, look }: Pick<BioBlock, "bento_size" | "look">) =>
  [bento_size, look?.cards, look?.corners, look?.object].join()

/**
 * A card as each kind of screen shows it. It is drawn once for all the screens
 * where it is the same, and the stylesheet hides it on the others.
 */
export function cardVariants<T extends Pick<BioBlock, "bento_size" | "look">>(
  block: T
): CardVariant<T>[] {
  const variants: { screens: BioScreen[]; block: T }[] = []
  for (const screen of BIO_SCREENS) {
    if (!showsOn(block.look, screen)) continue
    const shown = onScreen(block, screen)
    const same = variants.find(
      (variant) =>
        drawn(variant.block) === drawn(shown) &&
        // Only phones can have another picture.
        !(screen === "phone" && block.look?.phone_image)
    )
    if (same) same.screens.push(screen)
    else variants.push({ screens: [screen], block: shown })
  }
  return variants[0]?.screens.length === BIO_SCREENS.length
    ? [{ block: variants[0].block }]
    : variants
}

/** Split cards at each heading, preserving the input order. */
export function splitBioSections<T extends Pick<BioBlock, "block_type">>(
  blocks: readonly T[]
) {
  const sections: { heading: T | null; cards: T[] }[] = []
  let current: (typeof sections)[number] = { heading: null, cards: [] }

  for (const block of blocks) {
    if (block.block_type === "section") {
      if (current.heading || current.cards.length) sections.push(current)
      current = { heading: block, cards: [] }
    } else {
      current.cards.push(block)
    }
  }

  if (current.heading || current.cards.length) sections.push(current)
  return sections
}

/**
 * How many rows of small cards the desktop grid of four columns needs. Cards
 * keep their order, so a wide one leaves a hole when it does not fit.
 */
export function bentoRows(
  cards: readonly Pick<BioBlock, "bento_size" | "look">[]
) {
  const taken = new Set<number>()
  let cursor = 0
  let rows = 0
  for (const card of cards) {
    // Large screens change nothing of a card: they can only leave it out.
    if (!showsOn(card.look, "desktop")) continue
    const [width, height] = card.bento_size.split("x").map(Number)
    const lines = Math.max(1, height)
    const cells = (start: number) =>
      Array.from({ length: width * lines }, (_, i) => {
        return start + (i % width) + Math.floor(i / width) * 4
      })
    while (
      (cursor % 4) + width > 4 ||
      cells(cursor).some((cell) => taken.has(cell))
    )
      cursor++
    for (const cell of cells(cursor)) taken.add(cell)
    rows = Math.max(rows, Math.floor(cursor / 4) + lines)
  }
  return rows
}
