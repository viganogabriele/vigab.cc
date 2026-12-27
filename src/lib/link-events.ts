import { actor } from "./actor"
import type { UrlRecord } from "./schemas"
import { siteUrl } from "./site"
import { displayCode, makeShortUrl } from "./utils"
import { notify } from "./webhook-service"

/** The public part of a link: a webhook must not receive private notes. */
const facts = (link: UrlRecord, by?: string) => ({
  short_code: link.short_code,
  short_url: makeShortUrl(siteUrl(), link),
  original_url: link.original_url,
  aliases: link.aliases,
  tags: link.tags,
  project: link.project,
  by: by || null,
})
const author = (by?: string) => (by ? ` by ${by}` : "")

export function notifyCreated(link: UrlRecord) {
  const by = actor.getStore()
  notify("link.created", () => ({
    text: `New short link${author(by)}: ${displayCode(link.short_code)} → ${link.original_url}`,
    url: makeShortUrl(siteUrl(), link),
    data: facts(link, by),
  }))
}

export function notifyUpdated(link: UrlRecord) {
  const by = actor.getStore()
  notify("link.updated", () => ({
    text: `Link ${displayCode(link.short_code)} changed${author(by)}. It leads to ${link.original_url}`,
    url: makeShortUrl(siteUrl(), link),
    data: facts(link, by),
  }))
}

export function notifyDeleted(codes: string[]) {
  const by = actor.getStore()
  notify("link.deleted", () => ({
    text: `${codes.length === 1 ? "Link" : "Links"} ${codes.map(displayCode).join(", ")} deleted${author(by)}.`,
    data: { short_codes: codes, by: by || null },
  }))
}
