import { z } from "zod"
import { contrast, isDarker } from "./colors"

export const QR_DOTS = [
  "square",
  "rounded",
  "fluid",
  "classy",
  "dots",
  "diamond",
  "bars",
  "lines",
] as const
export const QR_EYES = [
  "square",
  "rounded",
  "circle",
  "leaf",
  "cushion",
] as const
export const QR_PUPILS = ["square", "rounded", "circle", "diamond"] as const
export const QR_GRADIENTS = ["diagonal", "down", "radial"] as const
export const QR_FRAMES = [
  "none",
  "label",
  "pill",
  "bubble",
  "ticket",
  "phone",
  "corners",
] as const

const hex = z.string().regex(/^#[\da-f]{6}$/i, "Use a #rrggbb color")

/** Look of a QR code. Missing options fall back, so old styles keep working. */
export const qrStyleSchema = z.object({
  dots: z.enum(QR_DOTS).default("rounded"),
  eyes: z.enum(QR_EYES).default("rounded"),
  pupil: z.enum(QR_PUPILS).default("rounded"),
  color: hex.default("#111318"),
  /** Second color of the gradient; null for a single one. */
  color_2: hex.nullable().default(null),
  gradient: z.enum(QR_GRADIENTS).default("diagonal"),
  /** Color of the three corners; null uses the one of the dots. */
  eye_color: hex.nullable().default(null),
  /** Null is transparent. */
  background: hex.nullable().default("#ffffff"),
  /** "site" is the logo of this site; else the path of an upload. */
  logo: z
    .string()
    .regex(/^(?:site|\/bio-assets\/[\w-]+\.(?:png|jpg|webp))$/)
    .nullable()
    .default(null),
  logo_shape: z.enum(["square", "circle"]).default("square"),
  frame: z.enum(QR_FRAMES).default("none"),
  caption: z.string().max(30).default(""),
  /** Color of the frame; null uses the one of the dots. */
  frame_color: hex.nullable().default(null),
})
export type QrStyle = z.infer<typeof qrStyleSchema>

export const DEFAULT_QR_STYLE: QrStyle = qrStyleSchema.parse({})

/** Ready-made looks, each checked by a test to be easy to scan. */
export const QR_LOOKS: Record<string, Partial<QrStyle>> = {
  Classic: {
    dots: "square",
    eyes: "square",
    pupil: "square",
    color: "#000000",
  },
  Soft: {},
  Ink: {
    dots: "fluid",
    eyes: "circle",
    pupil: "circle",
    color: "#1e1b4b",
    color_2: "#6d28d9",
  },
  Sunset: {
    dots: "dots",
    eyes: "circle",
    pupil: "circle",
    color: "#9f1239",
    color_2: "#c2410c",
    background: "#fff7ed",
  },
  Forest: {
    dots: "classy",
    eyes: "leaf",
    pupil: "rounded",
    color: "#14532d",
    color_2: "#0f766e",
    gradient: "down",
  },
  Ocean: {
    dots: "bars",
    eyes: "cushion",
    pupil: "rounded",
    color: "#1e3a8a",
    color_2: "#0369a1",
    gradient: "down",
  },
  Gem: {
    dots: "diamond",
    eyes: "square",
    pupil: "diamond",
    color: "#111827",
    eye_color: "#be123c",
  },
  Scan: {
    dots: "lines",
    eyes: "rounded",
    pupil: "rounded",
    color: "#111827",
    eye_color: "#1d4ed8",
    frame: "corners",
    caption: "Scan me",
  },
}

/** Names of the ready-made looks, as they are stored. */
export const QR_LOOK_NAMES = Object.keys(QR_LOOKS).map((name) =>
  name.toLowerCase()
)

/** Many scanners need clearly darker modules on a lighter background. */
export function isScannable(style: QrStyle): boolean {
  const light = style.background ?? "#ffffff"
  return [style.color, style.color_2, style.eye_color].every(
    (color) => !color || (isDarker(color, light) && contrast(color, light) >= 4)
  )
}
