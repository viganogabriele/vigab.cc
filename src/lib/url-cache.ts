import { revalidateTag, unstable_cache } from "next/cache"
import { bioService } from "./bio-service"
import { type ClickTarget, urlService } from "./url-service"

const missingRedirect = new Error("Missing redirect")

/** Global cache tag attached to every cached short-code resolution entry. */
export const URL_CACHE_TAG_ALL = "url-targets"

/** Safety-net TTL (seconds) in case the DB is edited outside the app. */
export const URL_CACHE_REVALIDATE_SECONDS = 3600

/** Granular cache tag for a single primary short_code or alias_code. */
export function urlCodeCacheTag(code: string): string {
  return `url-code:${code}`
}

interface CachedTarget {
  /** `null` when the code is the address of a bio page. */
  target: ClickTarget | null
  /** When the database was asked, in milliseconds. */
  readAt: number
}

async function readTarget(code: string): Promise<CachedTarget | null> {
  const readAt = Date.now()
  const target = await urlService.resolveClickTarget(code)
  // Bio pages open at `/<slug>` too (single segment, no domain prefix).
  // Remember that no link has this code, so their visits need no database.
  // Other unknown codes are never stored.
  if (
    !target &&
    (code.includes("/") ||
      code.includes(":") ||
      !(await bioService.hasPage(code)))
  )
    return null
  return { target, readAt }
}

/**
 * Cached hot-path lookup for `/<shortCode>` redirects. Answers `null` for
 * unknown codes and for the addresses of bio pages.
 *
 * Uses Next.js Data Cache (`unstable_cache`) tagged with both the global tag
 * and a per-code tag so mutations invalidate only the affected short codes and
 * aliases without flushing unrelated links.
 */
export async function resolveClickTargetCached(
  code: string
): Promise<ClickTarget | null> {
  let cached: CachedTarget
  // Avoid a persistent cache write for each random code requested by scanners.
  // Only successful callbacks are stored. Let database errors propagate.
  try {
    cached = await unstable_cache(
      async () => {
        const read = await readTarget(code)
        if (!read) throw missingRedirect
        return read
      },
      ["url-target-v6", code],
      {
        tags: [URL_CACHE_TAG_ALL, urlCodeCacheTag(code)],
        revalidate: URL_CACHE_REVALIDATE_SECONDS,
      }
    )()
  } catch (error) {
    if (error === missingRedirect) return null
    throw error
  }
  if (Date.now() - cached.readAt < URL_CACHE_REVALIDATE_SECONDS * 1000)
    return cached.target

  // Next answers with an expired entry while it refreshes it, and keeps it for
  // good when the refresh throws, as it does for a deleted link. So an expired
  // entry is only trusted while the database does not answer.
  let fresh: CachedTarget | null
  try {
    fresh = await readTarget(code)
  } catch (error) {
    console.error("Using an expired redirect, the database failed:", error)
    return cached.target
  }
  if (!fresh) revalidateTag(urlCodeCacheTag(code))
  return fresh?.target ?? null
}

/**
 * Invalidate cached redirect targets for one or more short codes / aliases.
 * Deduplicates codes and ignores nullish/empty entries.
 */
export function revalidateUrlCodes(
  codes: Iterable<string | null | undefined>
): void {
  const unique = new Set<string>()
  for (const code of codes) {
    if (code) unique.add(code)
  }
  for (const code of unique) {
    revalidateTag(urlCodeCacheTag(code))
  }
}

/** Invalidate all cached redirect targets at once. */
export function revalidateAllUrlTargets(): void {
  revalidateTag(URL_CACHE_TAG_ALL)
}
