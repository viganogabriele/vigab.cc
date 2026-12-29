import { ownHosts } from "./domains"
import { safeFetch } from "./safe-fetch"
import { isSafeHref, isSafeHttpUrl } from "./validations"

export type FeedItem = {
  title: string
  url: string
  /** ISO date, when the feed has a valid one. */
  published: string | null
}

/** Why a feed cannot be shown, in words for its editor. */
export class FeedError extends Error {}

const MAX_BYTES = 2 * 1024 * 1024
const MAX_ITEMS = 50

const entities: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
}

function decode(text: string) {
  return text.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (whole, name: string) => {
    if (name[0] !== "#") return entities[name.toLowerCase()] ?? whole
    const code = /^#x/i.test(name)
      ? Number.parseInt(name.slice(2), 16)
      : Number(name.slice(1))
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole
  })
}

// Tags are matched with `[^<>]*`: without the `<`, every tag that is never
// closed scans the rest of the document, which can take minutes on a bad one.
// Strip HTML comments and actual markup tags (`</?tagName...>`) while
// preserving literal comparison characters such as `1 < 2 and 3 > 1`.
const HTML_TAG_RE = /<\/?[a-z][a-z\d:-]*(?:\s[^<>]*)?\/?>/gi

function stripComments(value: string): string {
  let out = ""
  let pos = 0
  for (;;) {
    const start = value.indexOf("<!--", pos)
    if (start < 0) return out + value.slice(pos)
    out += value.slice(pos, start)
    const end = value.indexOf("-->", start + 4)
    if (end < 0) return out
    pos = end + 3
  }
}

function unwrapCdata(value: string): string {
  let out = ""
  let pos = 0
  for (;;) {
    const start = value.indexOf("<![CDATA[", pos)
    if (start < 0) return out + decode(value.slice(pos))
    out += decode(value.slice(pos, start))
    const end = value.indexOf("]]>", start + 9)
    if (end < 0) return out + value.slice(start + 9)
    out += value.slice(start + 9, end)
    pos = end + 3
  }
}

/** Text of the first `<name>` element. Titles can hold HTML, even escaped. */
function text(xml: string, name: string) {
  const openRe = new RegExp(`<${name}(?:\\s[^<>]*)?>`, "gi")
  for (const start of xml.matchAll(openRe)) {
    // Skip self-closing tags such as `<title/>`.
    if (start[0].endsWith("/>") || start.index === undefined) continue
    const from = start.index + start[0].length
    const closeRe = new RegExp(`</${name}\\s*>`, "gi")
    closeRe.lastIndex = from
    const end = closeRe.exec(xml)
    if (!end) return ""
    const raw = xml.slice(from, end.index).trim()
    const content = stripComments(unwrapCdata(raw))
    return decode(content.replace(HTML_TAG_RE, "")).replace(/\s+/g, " ").trim()
  }
  return ""
}

export function attribute(tag: string, name: string) {
  const match = tag.match(
    new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'<>]+))`, "i")
  )
  return match ? decode(match[1] ?? match[2] ?? match[3]).trim() : ""
}

/** Atom keeps the address in an attribute, RSS in the text. */
function link(xml: string) {
  const tags = xml.match(/<link\s[^<>]*>/gi) ?? []
  const own = tags.find((tag) =>
    ["", "alternate"].includes(attribute(tag, "rel").toLowerCase())
  )
  return (own && attribute(own, "href")) || text(xml, "link")
}

/** The entries of an RSS or Atom document, newest first. */
export function feedItems(xml: string, baseUrl: string, limit = 1): FeedItem[] {
  const name = /<entry[\s>]/i.test(xml) ? "entry" : "item"
  const openRe = new RegExp(`<${name}(?:\\s[^<>]*)?>`, "gi")
  const closeRe = new RegExp(`</${name}\\s*>`, "gi")
  const items: FeedItem[] = []
  for (let count = 0; count < MAX_ITEMS; count++) {
    const start = openRe.exec(xml)
    if (!start) break
    if (start[0].endsWith("/>")) continue
    const from = start.index + start[0].length
    closeRe.lastIndex = from
    const end = closeRe.exec(xml)
    if (!end) break
    openRe.lastIndex = end.index + end[0].length
    const item = xml.slice(from, end.index)
    const href = link(item)
    if (!href || !URL.canParse(href, baseUrl)) continue
    const url = new URL(href, baseUrl).href
    if (!isSafeHttpUrl(url) || !isSafeHref(url)) continue
    const date = new Date(
      text(item, "published") ||
        text(item, "pubDate") ||
        text(item, "dc:date") ||
        text(item, "updated")
    )
    items.push({
      title: text(item, "title").slice(0, 200) || new URL(url).hostname,
      url,
      published: Number.isNaN(+date) ? null : date.toISOString(),
    })
  }
  // Feeds are not always sorted; entries without a date keep their order.
  return items
    .sort((a, b) => (b.published ?? "").localeCompare(a.published ?? ""))
    .slice(0, limit)
}

type Fetch = typeof safeFetch

async function read(url: string, fetch: Fetch) {
  const response = await fetch(url, {
    headers: {
      accept: "application/atom+xml, application/rss+xml, text/html;q=0.5",
      "user-agent": "Mozilla/5.0 (compatible; feed reader)",
    },
    blockedHosts: ownHosts(),
    timeoutMs: 8000,
    maxBytes: MAX_BYTES,
  })
  if (response.status !== 200)
    throw new FeedError(`The feed answered with status ${response.status}.`)
  const charset = response.headers["content-type"]?.match(
    /charset=["']?([\w-]+)/i
  )?.[1]
  let decoder = new TextDecoder()
  try {
    if (charset) decoder = new TextDecoder(charset)
  } catch {
    // Unknown names are read as UTF-8, like most feeds.
  }
  return { url: response.url, body: decoder.decode(response.body) }
}

/** Address of the feed that an HTML page declares, e.g. a YouTube channel. */
export function feedLinkOf(html: string, baseUrl: string): string | null {
  for (const [tag] of html.matchAll(/<link\s[^<>]*>/gi)) {
    const type = attribute(tag, "type").split(";")[0].trim()
    if (!/^application\/(rss|atom)\+xml$/i.test(type)) continue
    const href = attribute(tag, "href")
    if (href && URL.canParse(href, baseUrl)) return new URL(href, baseUrl).href
  }
  return null
}

/** Read the newest entries of a feed, or of the page that declares one. */
export async function fetchFeed(
  url: string,
  limit = 1,
  fetch: Fetch = safeFetch
): Promise<FeedItem[]> {
  let page = await read(url, fetch)
  if (!/<(rss|feed|rdf:RDF)[\s>]/i.test(page.body.slice(0, 2000))) {
    const declared = feedLinkOf(page.body, page.url)
    if (!declared) throw new FeedError("No RSS or Atom feed found there.")
    page = await read(declared, fetch)
  }
  const items = feedItems(page.body, page.url, limit)
  if (!items.length) throw new FeedError("This feed has no entries yet.")
  return items
}
