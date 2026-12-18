import { revalidateTag, unstable_cache } from "next/cache"
import { cache } from "react"
import { bioService } from "./bio-service"

export { selectVisibleBlocks } from "./bio-visibility"

export const BIO_CACHE_TAG = "bio"
export const getRootBioPageCached = cache(
  unstable_cache(() => bioService.getRootBioPage(true), ["bio-root-v1"], {
    tags: [BIO_CACHE_TAG],
    revalidate: 3600,
  })
)
export function revalidateBio() {
  revalidateTag(BIO_CACHE_TAG)
}
