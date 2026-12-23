/** Where the time of the last automatic reload is kept, for this tab only. */
const RELOADED_KEY = "vgb_reloaded"
/** A page that fails again this soon will not be fixed by loading it again. */
const PAUSE_MS = 60_000

/**
 * What browsers, React and Next.js say when the data or the scripts of a page
 * stopped halfway. There is no error code to check instead.
 */
const INTERRUPTED =
  /^(?:connection closed|network ?error|failed to fetch|load failed|the network connection was lost|error in (?:input stream|body stream)|failed to load chunk|loading (?:css )?chunk|the connection to the page was unexpectedly closed)/i

/**
 * Whether the page is fine and only a part of it did not arrive. Next.js keeps
 * the broken copy of a page it fetched ahead, so drawing it again cannot help:
 * it has to be loaded again.
 */
export function isInterrupted(error: unknown): boolean {
  // Errors of the server have a digest: they come back with every load.
  if (!(error instanceof Error) || "digest" in error) return false
  return error.name === "ChunkLoadError" || INTERRUPTED.test(error.message)
}

/** Allows one automatic reload, and none when it could not be remembered. */
export function mayReload(
  storage: () => Pick<Storage, "getItem" | "setItem">,
  now = Date.now()
): boolean {
  try {
    const last = Number(storage().getItem(RELOADED_KEY))
    if (now - last < PAUSE_MS) return false
    storage().setItem(RELOADED_KEY, String(now))
    return true
  } catch {
    // Some browsers refuse any storage.
    return false
  }
}
