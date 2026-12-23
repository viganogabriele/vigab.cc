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

/** `/` and `/links` are the way back up; everything else goes deeper. */
export function moveDirection(path: string): "forward" | "back" {
  return path.startsWith("/p/") ? "forward" : "back"
}
