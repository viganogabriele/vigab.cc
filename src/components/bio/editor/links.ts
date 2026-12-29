import { useQueries } from "@tanstack/react-query"
import { useMemo } from "react"
import { useUrls } from "@/hooks/urls"
import { describeAvailability } from "@/lib/availability"
import { linkState } from "@/lib/link-access"
import { URLRecord, type UrlRecord } from "@/lib/schemas"
import { displayCode } from "@/lib/utils"
import { request } from "./api"
import type { Block } from "./model"

/** The short links behind the blocks, by id. */
export type BioLinks = ReadonlyMap<number, UrlRecord>
const noLinks: BioLinks = new Map()

/**
 * Reads the links the bio uses in one request, and one by one only those that
 * this draft has just added.
 */
export function useBioLinks(blocks: Block[], readUrls: boolean): BioLinks {
  const saved = useUrls(
    { bio: "included", page: 1, limit: 100 },
    { enabled: readUrls }
  )
  const codes =
    readUrls && saved.pagination
      ? [...new Set(blocks.flatMap((b) => b.short_code ?? []))].filter(
          (code) => !saved.urls.some((url) => url.short_code === code)
        )
      : []
  const added = useQueries({
    queries: codes.map((code) => ({
      queryKey: ["urls", "one", code],
      queryFn: async () =>
        URLRecord.parse(await request(`urls/${encodeURIComponent(code)}`)),
      staleTime: 60_000,
      retry: false,
    })),
    combine: (results) => results.flatMap((result) => result.data ?? []),
  })
  return useMemo(
    () =>
      readUrls
        ? new Map([...saved.urls, ...added].map((url) => [url.id, url]))
        : noLinks,
    [readUrls, saved.urls, added]
  )
}

const date = (value: Block["starts_at"]) => (value ? new Date(value) : null)

export const blockAvailability = (b: Block) => ({
  from: date(b.starts_at),
  until: date(b.ends_at),
})

/** Cards that are only their link: without it, visitors do not see them. */
export const isOnlyLink = (b: Block) =>
  ["link", "social", "qr"].includes(b.block_type)

/** The same rule as `LINK_ONLY` on the server, for the preview. */
export function linkWindow(b: Block, links?: BioLinks) {
  const link = b.url_id && isOnlyLink(b) ? links?.get(b.url_id) : null
  return link && !link.fallback_url
    ? { from: link.active_from, until: link.expires_at }
    : null
}

export type BlockStatus = {
  state: "online" | "scheduled" | "expired" | "used-up"
  label: string
  /** Visitors do not see the block, or its link does not open. */
  problem?: string
}

/** What someone looking at the list should know about when a block is seen. */
export function blockStatus(
  b: Block,
  link: UrlRecord | undefined,
  now: Date
): BlockStatus | null {
  if (!b.is_active) return { state: "expired", label: "Hidden" }
  const window = blockAvailability(b)
  const own = describeAvailability(window, now, "block")
  if (own.state !== "online")
    return {
      state: own.state,
      label: own.short,
      problem:
        own.state === "scheduled" &&
        link?.expires_at &&
        window.from &&
        link.expires_at <= window.from
          ? `${displayCode(link.short_code)} ends before this card appears.`
          : undefined,
    }
  if (link) {
    const state = linkState(link, now)
    if (state === "used-up")
      return {
        state,
        label: "Link has no clicks left",
        problem: `${displayCode(link.short_code)} has no clicks left, so it does not open.`,
      }
    if (state !== "online") {
      const hidden = isOnlyLink(b) && !link.fallback_url
      return {
        state,
        label: state === "scheduled" ? "Link not online yet" : "Link offline",
        problem: hidden
          ? `Visitors do not see this card: ${displayCode(link.short_code)} is offline.`
          : link.fallback_url
            ? `${displayCode(link.short_code)} is offline and opens its fallback.`
            : `${displayCode(link.short_code)} is offline, so it does not open.`,
      }
    }
  }
  if (window.until) return { state: "online", label: own.short }
  if (b.extra?.contexts?.length)
    return { state: "online", label: `Only ?via=${b.extra.contexts[0]}` }
  if (link?.expires_at) {
    const ends = describeAvailability(
      { from: link.active_from, until: link.expires_at },
      now
    )
    return { state: "online", label: `Link: ${ends.short}` }
  }
  return null
}
