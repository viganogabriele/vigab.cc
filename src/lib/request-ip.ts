import { env } from "@/env"

/**
 * Address of the visitor, used transiently only.
 *
 * `CLIENT_IP_HEADER` is used exclusively when set. Otherwise it comes from
 * X-Forwarded-For, else X-Real-IP. Vercel overwrites X-Forwarded-For; other
 * proxies may append to what the client sent, so only the last entry, written
 * by the nearest proxy, can be trusted there. Without any proxy the client
 * controls the whole header.
 *
 * Empty when the header is missing. All such visitors then share one password
 * limit, and are told apart only by User-Agent in the unique visitor counts.
 */
export function extractIp(h: Headers): string {
  if (env.CLIENT_IP_HEADER)
    return h.get(env.CLIENT_IP_HEADER)?.split(",")[0].trim() ?? ""
  const fwd = h.get("x-forwarded-for")
  if (fwd) {
    const entries = fwd.split(",")
    return entries[process.env.VERCEL ? 0 : entries.length - 1].trim()
  }
  return h.get("x-real-ip")?.trim() ?? ""
}

const BOTS =
  /bot|crawl|spider|preview|facebookexternalhit|slack|whatsapp|telegram|discord|curl|wget/i

const PREVIEW_CRAWLERS =
  /facebookexternalhit|facebot|twitterbot|linkedinbot|slackbot|discordbot|telegrambot|whatsapp\/|pinterestbot|pinterest\/0|skypeuripreview|redditbot|mastodon|cardyb|iframely|embedly|vkshare|line-poker|google-pagerenderer/i

/** Crawlers that build the card of a link in a chat or social network. */
export function isPreviewCrawler(h: Headers): boolean {
  return PREVIEW_CRAWLERS.test(h.get("user-agent") ?? "")
}

/**
 * Whether the browser is loading a whole page. The router also asks for pages
 * with `fetch()`, to have them ready, and Next.js hides its own headers from
 * pages; but only a page load accepts HTML by name.
 */
export function isPageLoad(h: Headers): boolean {
  return h.get("accept")?.includes("text/html") ?? true
}

/** False for prefetches and link preview crawlers, which nobody is looking at. */
export function isVisit(h: Headers): boolean {
  if (h.has("next-router-prefetch") || h.get("sec-purpose")) return false
  const userAgent = h.get("user-agent")
  return !!userAgent && !BOTS.test(userAgent)
}
