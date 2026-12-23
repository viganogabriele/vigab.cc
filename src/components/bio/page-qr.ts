import { darkEnough } from "@/lib/colors"
import type { QrStyle } from "@/lib/qr-config"
import type { BioStyle } from "@/lib/validations"

/** Shapes that go with the corners of the cards. */
const SHAPES = {
  sharp: { dots: "square", eyes: "square", pupil: "square" },
  soft: { dots: "rounded", eyes: "rounded", pupil: "rounded" },
  round: { dots: "fluid", eyes: "cushion", pupil: "rounded" },
  extra: { dots: "dots", eyes: "circle", pupil: "circle" },
} as const satisfies Record<string, Partial<QrStyle>>

/** The accent of a look, whichever side of the page is drawn. */
export function accentOf(vars: object): string {
  const accent = Object.entries(vars).find(
    ([name]) => /-accent$/.test(name) && !name.includes("on-accent")
  )?.[1]
  return typeof accent === "string" ? accent : "#111318"
}

/** The QR code of a page, in the color and with the shapes of the page. */
export function pageQrStyle({
  accent,
  corners,
  dots,
  name,
}: {
  accent: string
  corners: string
  dots: BioStyle["qr"]
  name: string
}): QrStyle {
  const shapes = SHAPES[corners as keyof typeof SHAPES] ?? SHAPES.soft
  return {
    ...shapes,
    ...(dots !== "auto" && { dots }),
    // Any accent can be scanned: pale ones get darker, never lighter.
    color: darkEnough(accent, 9),
    color_2: darkEnough(accent, 5),
    gradient: "diagonal",
    eye_color: null,
    background: "#ffffff",
    logo: null,
    logo_shape: "circle",
    frame: "none",
    caption: name.slice(0, 30),
    frame_color: null,
  }
}
