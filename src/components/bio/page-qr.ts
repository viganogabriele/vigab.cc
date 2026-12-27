import { darkEnough } from "@/lib/colors"
import { DEFAULT_QR_STYLE, QR_LOOKS, type QrStyle } from "@/lib/qr-config"
import type { BioBlock } from "@/lib/schemas"
import type { SiteUrl } from "@/lib/site-url"
import { makeAliasUrl } from "@/lib/utils"
import {
  type BioBlockExtra,
  type BioStyle,
  fitsBioQr,
  isLookupableShortCode,
  isSafeHref,
} from "@/lib/validations"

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

/**
 * The code of a card, in one of the looks of QR studio. It stays on white, and
 * keeps its frame. The words of a ready-made look are in one language, so only
 * those somebody wrote are shown.
 */
export function cardQrStyle(
  look: BioBlockExtra["qr_style"],
  page: QrStyle
): QrStyle {
  const ready = Object.entries(QR_LOOKS).find(
    ([name]) => name.toLowerCase() === look
  )?.[1]
  const style =
    typeof look === "object"
      ? look
      : ready
        ? { ...DEFAULT_QR_STYLE, ...ready }
        : page
  return {
    ...style,
    background: "#ffffff",
    logo: null,
    logo_shape: "circle",
    caption: typeof look === "object" ? style.caption : "",
  }
}

/**
 * What the code of a card opens: its link, or else the page it is on. Scans of
 * our own addresses are marked, so the statistics count them. Null when there
 * is nothing to open.
 */
export function cardQrAddress(
  block: Pick<BioBlock, "url_id" | "direct_url" | "short_code">,
  { site, slug }: { site?: SiteUrl; slug?: string | null }
): string | null {
  if (!site) return null
  if (block.url_id != null)
    return block.short_code && isLookupableShortCode(block.short_code)
      ? `${makeAliasUrl(site, block.short_code)}?src=qr`
      : null
  if (block.direct_url)
    return isSafeHref(block.direct_url) && fitsBioQr(block.direct_url)
      ? block.direct_url
      : null
  // Shorter than /p/<slug>, so the squares of the code are larger.
  return `${site}/${slug ?? ""}?src=qr`
}
