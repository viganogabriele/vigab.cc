import type { BioBlock, BioPage } from "@/lib/schemas"
import { isLookupableShortCode, isSafeHref } from "@/lib/validations"

const themes = {
  "minimal-dark": "#b8e3d3",
  "warm-editorial": "#176b5d",
}

export function resolveBioTheme(
  preset: BioPage["theme_preset"],
  accent: string | null
) {
  const name = preset === "warm-editorial" ? preset : "minimal-dark"
  return {
    name,
    accent: accent && /^#[\da-f]{6}$/i.test(accent) ? accent : themes[name],
  }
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
    return code && isLookupableShortCode(code) ? `/${code}?src=bio` : null
  }

  return block.direct_url && isSafeHref(block.direct_url)
    ? block.direct_url
    : null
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
