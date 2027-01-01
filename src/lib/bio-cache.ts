import { revalidateTag, unstable_cache } from "next/cache"
import { cache } from "react"
import { withMainPhoto } from "./bio-photo"
import { bioService } from "./bio-service"
import type { RootBioPage } from "./schemas"

export { selectVisibleBlocks } from "./bio-visibility"

export const BIO_CACHE_TAG = "bio"
const options = { tags: [BIO_CACHE_TAG], revalidate: 3600 }

/** Pages that visitors can open, now or from a scheduled moment. */
const listPagesCached = cache(
  unstable_cache(
    async () =>
      (await bioService.listPages())
        .filter((page) => page.is_published || page.publish_at)
        // The order chosen in the editor is not for visitors.
        .sort((a, b) => ((a.slug ?? "") < (b.slug ?? "") ? -1 : 1))
        .map((page) => ({
          slug: page.slug,
          updated_at: page.updated_at.toISOString(),
          publish_at: page.publish_at?.toISOString() ?? null,
          is_published: page.is_published,
          listed: page.visibility === "public" && !page.has_password,
          menu: page.menu,
          display_name: page.display_name,
        })),
    ["bio-pages-v2"],
    options
  )
)

/** Pages that are online now; the main one has no slug. */
export async function getBioPagesCached(now = new Date()) {
  return (await listPagesCached()).filter(
    ({ is_published, publish_at }) =>
      is_published || (publish_at && new Date(publish_at) <= now)
  )
}

const readPageCached = unstable_cache(
  (slug: string | null) => bioService.getPublicPage(slug),
  ["bio-page-v16"],
  options
)

/**
 * A page with the photo it shows. It is looked up at every visit and never
 * stored, so it follows the main page, also when that one is scheduled, taken
 * offline or locked: then there is no photo.
 */
export async function withShownPhoto(
  slug: string | null,
  page: RootBioPage["page"]
): Promise<RootBioPage["page"]> {
  return slug && page.main_photo
    ? withMainPhoto(page, (await getBioPageCached(null))?.page ?? null)
    : page
}

/** What visitors get at an address now; `null` is the main page. */
export const getPublicBioCached = cache(async (slug: string | null) => {
  // Random addresses must not fill the cache.
  if (!(await getBioPagesCached()).some((page) => page.slug === slug))
    return null
  const bio = await readPageCached(slug)
  if (!bio) return null
  const { live, next, takeover, ...access } = bio
  const now = new Date()
  const shown = next && new Date(next.at) <= now ? next : live
  if (!shown?.page.is_published) return null
  return {
    ...access,
    page: await withShownPhoto(slug, shown.page),
    blocks: shown.blocks,
    takeover:
      takeover && (!takeover.until || now < new Date(takeover.until))
        ? takeover
        : null,
  }
})

/** The same page, only when anybody can read it without a password. */
export async function getBioPageCached(slug: string | null) {
  const bio = await getPublicBioCached(slug)
  return bio && !bio.lock ? bio : null
}

export function revalidateBio() {
  revalidateTag(BIO_CACHE_TAG)
}
