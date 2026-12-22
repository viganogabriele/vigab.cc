import { windowState } from "./link-access"
import { isLookupableShortCode, isSafeHref } from "./validations"

type DateLike = string | Date | null

/** What visitors see now; `BIO_VISIBLE` in `url-service.ts` is its SQL twin. */
export function selectVisibleBlocks<
  T extends {
    is_active: boolean
    starts_at: string | Date | null
    ends_at: string | Date | null
    direct_url?: string | null
    href?: string | null
    url_id?: number | null
    short_code?: string | null
    link_window?: { from: DateLike; until: DateLike } | null
  },
>(blocks: readonly T[], now: Date): T[] {
  return blocks.filter(
    (b) =>
      b.is_active &&
      (b.starts_at === null || new Date(b.starts_at) <= now) &&
      (b.ends_at === null || now < new Date(b.ends_at)) &&
      (!b.link_window ||
        windowState(b.link_window.from, b.link_window.until, now) ===
          "online") &&
      (b.direct_url == null || isSafeHref(b.direct_url)) &&
      (b.href == null || isSafeHref(b.href)) &&
      (b.url_id == null ||
        (!!b.short_code && isLookupableShortCode(b.short_code)))
  )
}
