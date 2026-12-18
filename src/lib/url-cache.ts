import { revalidateTag, unstable_cache } from "next/cache"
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

/**
 * Cached hot-path lookup for `/<shortCode>` redirects.
 *
 * Uses Next.js Data Cache (`unstable_cache`) tagged with both the global tag
 * and a per-code tag so mutations invalidate only the affected short codes and
 * aliases without flushing unrelated links.
 */
export async function resolveClickTargetCached(
  code: string
): Promise<ClickTarget | null> {
  // Avoid a persistent cache write for each random code requested by scanners.
  // Only successful callbacks are stored. Let database errors propagate.
  try {
    return await unstable_cache(
      async () => {
        const target = await urlService.resolveClickTarget(code)
        if (!target) throw missingRedirect
        return target
      },
      ["url-target-v2", code],
      {
        tags: [URL_CACHE_TAG_ALL, urlCodeCacheTag(code)],
        revalidate: URL_CACHE_REVALIDATE_SECONDS,
      }
    )()
  } catch (error) {
    if (error === missingRedirect) return null
    throw error
  }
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
