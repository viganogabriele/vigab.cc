import { inkOn } from "./colors"
import {
  MISSING_STYLE,
  MISSING_TITLE,
  type MissingLanguage,
  missingHtml,
} from "./missing-page"
import type { LinkNotice } from "./validations"

export interface LinkPreview {
  title: string | null
  description: string | null
  image: string | null
}

const escapeHtml = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (char) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        char
      ] as string
  )

const STYLE = `
:root{color-scheme:light dark;--bg:#f6f7f9;--card:#fff;--line:#d9dde4;--text:#14171c;--muted:#59616e;--accent:#1d4ed8;--on:#fff;--bad:#b42318}
@media(prefers-color-scheme:dark){:root{--bg:#101113;--card:#1b1c20;--line:#33353a;--text:#f0f3f1;--muted:#b0b6bd;--accent:#8ab4ff;--on:#101113;--bad:#ff9d92}}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;background:var(--bg);color:var(--text);font:16px/1.5 system-ui,sans-serif}
.logo{display:block;max-width:100%;max-height:120px;margin:0 auto 18px;border-radius:12px;object-fit:contain}
.note{white-space:pre-line}
.small{margin:14px 0 0;font-size:.85rem;text-align:center}
main{width:100%;max-width:26rem;padding:28px;background:var(--card);border:1px solid var(--line);border-radius:14px}
h1{margin:0 0 8px;font-size:1.35rem;line-height:1.25}
p{margin:0 0 18px;color:var(--muted);overflow-wrap:anywhere}
.bad{color:var(--bad)}
label{display:block;margin-bottom:6px;font-weight:600}
input,button,.button{display:block;width:100%;padding:11px 14px;border-radius:9px;font:inherit;text-align:center}
input{margin-bottom:12px;text-align:start;border:1px solid var(--line);background:var(--bg);color:var(--text)}
button,.button{border:0;background:var(--accent);color:var(--on);font-weight:600;text-decoration:none;cursor:pointer}
:focus-visible{outline:3px solid var(--accent);outline-offset:2px}`

/**
 * A small self-contained page. The redirect route answers with these directly,
 * because a route handler and a page cannot share the same path.
 */
function page(
  title: string,
  body: string,
  init: ResponseInit = {},
  head = ""
): Response {
  return respond(
    title,
    `<style>${STYLE}</style>${head}`,
    `<main><h1>${escapeHtml(title)}</h1>${body}</main>`,
    init
  )
}

function respond(
  title: string,
  head: string,
  body: string,
  init: ResponseInit,
  lang = "en"
): Response {
  return new Response(
    `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${escapeHtml(title)}</title>${head}</head><body>${body}</body></html>`,
    {
      ...init,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "private, no-store",
        // No form-action: browsers also apply it to the redirect that follows.
        "Content-Security-Policy":
          "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'",
        "Referrer-Policy": "no-referrer",
        "X-Robots-Tag": "noindex",
        ...init.headers,
      },
    }
  )
}

/** The picture, color and words of the owner for a page. */
function dress(notice?: LinkNotice | null) {
  const color = notice?.color
  return {
    // Checked again: this goes into a stylesheet.
    head:
      color && /^#[\da-f]{6}$/i.test(color)
        ? `<style>body{--accent:${color};--on:${inkOn(color)}}</style>`
        : "",
    image: notice?.image
      ? `<img class="logo" src="${escapeHtml(notice.image)}" alt="">`
      : "",
    text: notice?.text ? `<p class="note">${escapeHtml(notice.text)}</p>` : "",
    headers: {
      "Content-Security-Policy":
        "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'",
    },
  }
}

/**
 * The owner's own page before a redirect. `host` says where the link goes, or
 * is null when that must stay hidden.
 */
export function noticePage(notice: LinkNotice, host: string | null): Response {
  const { head, image, text, headers } = dress(notice)
  return page(
    notice.title || (host ? `You are going to ${host}` : "Open this link"),
    `${image}${text}<form method="post"><button type="submit">${escapeHtml(notice.button || "Continue")}</button></form>${notice.title && host ? `<p class="small">Goes to ${escapeHtml(host)}</p>` : ""}`,
    { headers },
    head
  )
}

/** Answered at the address itself, so a typo can be corrected there. */
export function missingPage(
  language: MissingLanguage,
  domain: string,
  home?: string
): Response {
  return respond(
    MISSING_TITLE[language],
    `<style>${MISSING_STYLE}</style>`,
    `<main class="missing">${missingHtml(language, escapeHtml(domain), home && escapeHtml(home))}</main>`,
    {
      status: 404,
      headers: {
        // The image source is for the icon of the site.
        "Content-Security-Policy":
          "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'",
      },
    },
    language
  )
}

/** Asks for the password of a link. The form posts back to the same address. */
export function passwordPage(
  error?: "wrong" | "limited",
  notice?: LinkNotice | null
): Response {
  const { head, image, text, headers } = dress(notice)
  const message =
    error === "wrong"
      ? "Wrong password. Try again."
      : error === "limited"
        ? "Too many attempts. Wait 15 minutes, then try again."
        : ""
  return page(
    notice?.title || "This link is protected",
    `${image}${text}<p>Enter the password to open it.</p><form method="post"><label for="password">Password</label><input id="password" name="password" type="password" maxlength="128" autocomplete="off" required autofocus${message ? ' aria-invalid="true" aria-describedby="error"' : ""}>${message ? `<p id="error" class="bad" role="alert">${message}</p>` : ""}<button type="submit">Open link</button></form>`,
    {
      status: error === "limited" ? 429 : error === "wrong" ? 403 : 200,
      headers: {
        ...(notice && headers),
        ...(error === "limited" && { "Retry-After": "900" }),
      },
    },
    head
  )
}

/** `/<code>+`: where a link goes, without following it or counting a click. */
export function previewPage(
  href: string,
  link: { destination: string } | { hidden: string }
): Response {
  if ("hidden" in link)
    return page(
      "Link preview",
      `<p>${escapeHtml(link.hidden)}</p><a class="button" href="${escapeHtml(href)}">Continue</a>`
    )
  return page(
    "Link preview",
    `<p>This short link goes to <strong>${escapeHtml(new URL(link.destination).hostname)}</strong></p><p><code>${escapeHtml(link.destination)}</code></p><a class="button" href="${escapeHtml(href)}" rel="noreferrer">Continue</a>`
  )
}

/**
 * The owner's own card for chats and social networks. Only their crawlers get
 * it; the button is there in case a person does. `destination` is left out
 * when the link is protected or limited.
 */
export function socialPage(
  shortUrl: string,
  { title, description, image }: LinkPreview,
  destination: string | null
): Response {
  const { hostname, origin } = new URL(shortUrl)
  const card = image && new URL(image, origin).href
  const tags = [
    ["og:type", "website"],
    ["og:url", shortUrl],
    ["og:site_name", hostname],
    ["og:title", title ?? hostname],
    ["og:description", description],
    ["og:image", card],
    ["twitter:card", card ? "summary_large_image" : "summary"],
  ]
    .map(([name, content]) =>
      content
        ? `<meta ${name?.startsWith("og:") ? "property" : "name"}="${name}" content="${escapeHtml(content)}">`
        : ""
    )
    .join("")
  return page(
    title ?? hostname,
    `${description ? `<p>${escapeHtml(description)}</p>` : ""}${destination ? `<a class="button" href="${escapeHtml(destination)}" rel="noreferrer">Continue</a>` : ""}`,
    {},
    tags
  )
}

/**
 * Shown to link preview crawlers and prefetches instead of using up a click.
 * In-app browsers can look like crawlers, so people get a button.
 */
export function limitedClicksPage(): Response {
  return page(
    "Open this link",
    `<p>This link can only be opened a limited number of times.</p><form method="post"><button type="submit">Open link</button></form>`
  )
}
