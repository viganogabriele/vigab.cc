import type { BioStyle } from "@/lib/validations"

/** Paths of the public bio pages: the main one, its copy and the others. */
const BIO_PATH = /^\/(?:links|p\/[\w-]+)?$/

/** Addresses of other pages worth having ready before anyone asks for them. */
export const MAX_READY_PAGES = 6

/** Parameters of an address that name where a visit came from. */
export const VIEW_MARKS = ["src", "utm_source", "via"] as const

/** The bio page a link opens in this same site, or `null` for any other. */
export function bioTarget(href: string, here: string): URL | null {
  let url: URL
  let from: URL
  try {
    from = new URL(here)
    url = new URL(href, from)
  } catch {
    return null
  }
  if (url.origin !== from.origin || !BIO_PATH.test(url.pathname)) return null
  // Links to a point of a page, and to this very page, stay to the browser.
  if (url.hash || url.pathname + url.search === from.pathname + from.search)
    return null
  return url
}

/**
 * Whether opening `path` is a way back: to the page the visitor came from, also
 * through a link, or up to the main page. `trail` ends with the page on screen.
 */
export function goesBack(trail: readonly string[], path: string): boolean {
  return trail.at(-2) === path || path === "/" || path === "/links"
}

/** The trail once `path` is on screen. */
export function followTrail(trail: readonly string[], path: string): string[] {
  if (trail.at(-1) === path) return [...trail]
  return trail.at(-2) === path ? trail.slice(0, -1) : [...trail, path]
}

/** When each of the cards in sight comes in, in milliseconds. */
export function entranceDelays(count: number, start: number): number[] {
  // Many cards come in closer together, so the last one is never late.
  const step = Math.min(45, 320 / Math.max(1, count))
  return Array.from({ length: count }, (_, index) =>
    Math.round(start + index * step)
  )
}

/** What the stylesheet has to play, as `data-bio-move`. */
export function moveKind({
  still,
  chosen,
  same,
  card,
}: {
  /** Less motion, asked for by the visitor or by one of the pages. */
  still: boolean
  chosen: BioStyle["transition"]
  /** Both pages have the same colors and background. */
  same: boolean
  /** There is a card the page can open from or close into. */
  card: boolean
}) {
  if (still) return "fade"
  if (chosen !== "auto") return chosen
  if (same) return "same"
  return card ? "open" : "drift"
}
