import { revalidateTag, unstable_cache } from "next/cache"
import { cache } from "react"
import { bioService } from "./bio-service"

export { selectVisibleBlocks } from "./bio-visibility"

export const BIO_CACHE_TAG = "bio"
const options = { tags: [BIO_CACHE_TAG], revalidate: 3600 }

/** Published pages; the main one has no slug. */
export const getBioPagesCached = cache(
  unstable_cache(
    async () =>
      (await bioService.listPages())
        .filter((page) => page.is_published)
        .map(({ slug, updated_at }) => ({
          slug,
          updated_at: updated_at.toISOString(),
        })),
    ["bio-pages-v1"],
    options
  )
)

const readPageCached = unstable_cache(
  (slug: string | null) => bioService.getBioPage(slug, true),
  ["bio-page-v9"],
  options
)

/** A published page; `null` is the main one. */
export const getBioPageCached = cache(async (slug: string | null) => {
  // Random addresses must not fill the cache.
  if (slug && !(await getBioPagesCached()).some((page) => page.slug === slug))
    return null
  return readPageCached(slug)
})
export function revalidateBio() {
  revalidateTag(BIO_CACHE_TAG)
}
