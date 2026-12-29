/** What a new link begins with. */
export type NewLink = { url?: string; shortCode?: string; tags?: string[] }

const PENDING = "new-link"

/**
 * Reads the link to make from the address of the dashboard: `?new=` from the
 * bookmarklet and the browser extension, or what a phone shares, which often
 * puts the address inside the text.
 */
export function newLinkFrom(params: URLSearchParams): NewLink | null {
  const url = [params.get("new"), params.get("text"), params.get("title")]
    .map((text) => /https?:\/\/\S+/i.exec(text ?? "")?.[0])
    .find((found) => found && URL.canParse(found))
  if (!url && !params.has("new")) return null
  return {
    url,
    shortCode: params.get("code") ?? undefined,
    tags: params.get("tags")?.split(",").filter(Boolean),
  }
}

/** Signing in leaves this page, so remember what was asked for meanwhile. */
export function keepNewLink() {
  if (!newLinkFrom(new URLSearchParams(window.location.search))) return
  try {
    sessionStorage.setItem(PENDING, window.location.search)
  } catch {
    // Restricted storage contexts (e.g. private browsing / blocked storage).
  }
}

/** The link to make, once: going back or reloading must not ask again. */
export function takeNewLink(): NewLink | null {
  let saved = ""
  try {
    saved = sessionStorage.getItem(PENDING) ?? ""
  } catch {
    saved = ""
  }
  const link =
    newLinkFrom(new URLSearchParams(window.location.search)) ??
    newLinkFrom(new URLSearchParams(saved))
  if (!link) return null
  try {
    sessionStorage.removeItem(PENDING)
  } catch {
    // Ignore storage removal errors.
  }
  window.history.replaceState(null, "", window.location.pathname)
  return link
}
