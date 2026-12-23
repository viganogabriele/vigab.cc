/**
 * The 404 page, as plain HTML and CSS: the redirect route answers with it at
 * the address that was asked for, and `not-found.tsx` draws the same one.
 */

const WORDS = {
  it: {
    title: "Questo indirizzo non porta da nessuna parte",
    text: "Controlla di averlo scritto bene: maiuscole e minuscole contano. Se è giusto, il link potrebbe essere scaduto o non esistere più.",
    home: "Vai a",
  },
  en: {
    title: "This address leads nowhere",
    text: "Check the spelling: capital letters matter. If it is right, the link may have expired or no longer exist.",
    home: "Go to",
  },
}

export type MissingLanguage = keyof typeof WORDS

export const MISSING_TITLE = {
  it: "Pagina non trovata",
  en: "Page not found",
} satisfies Record<MissingLanguage, string>

// The 0 is a link of a chain, whole at first, that comes apart.
export const MISSING_STYLE = `
body{margin:0;background:#09090b}
.missing{box-sizing:border-box;display:grid;place-items:center;min-height:100vh;min-height:100svh;padding:24px;background:#09090b;color:#fafafa;font:16px/1.5 system-ui,sans-serif;text-align:center}
.missing>div{display:grid;justify-items:center;width:100%;max-width:28rem}
.missing svg{width:min(100%,20rem);height:auto;overflow:visible;fill:none;stroke:currentColor;stroke-width:18;stroke-linecap:round;stroke-linejoin:round}
.missing .upper,.missing .lower{stroke:#8ec5ff;transform-box:fill-box;transform-origin:center}
.missing .upper{transform:translate(-7px,-9px) rotate(-13deg)}
.missing .lower{transform:translate(7px,9px) rotate(-13deg)}
.missing h1{margin:40px 0 12px;font-size:clamp(1.5rem,6vw,1.875rem);font-weight:600;line-height:1.2;letter-spacing:-.025em;text-wrap:balance}
.missing p{margin:0 0 40px;color:#9f9fa9;text-wrap:pretty}
.missing a{box-sizing:border-box;max-width:100%;padding:12px 24px;border-radius:10px;background:#1447e6;color:#fff;font-weight:500;text-decoration:none;overflow-wrap:anywhere}
.missing a:hover{background:#1d53f5}
.missing a:focus-visible{outline:3px solid #8ec5ff;outline-offset:3px}
@media(prefers-reduced-motion:no-preference){.missing .upper,.missing .lower{animation:missing-part .6s cubic-bezier(.34,1.56,.64,1) .35s backwards}}
@keyframes missing-part{from{transform:none}}`

/** What goes in `<main class="missing">`. `domain` comes from the settings. */
export function missingHtml(
  language: MissingLanguage,
  domain: string,
  home = "/"
) {
  const { title, text, home: goTo } = WORDS[language]
  return `<div><svg viewBox="0 0 356 164" role="img" aria-label="404"><path d="M80 150V14L14 108H106"/><path class="upper" d="M140 73V52a38 38 0 0 1 76 0V73"/><path class="lower" d="M140 91V112a38 38 0 0 0 76 0V91"/><path d="M316 150V14L250 108H342"/></svg><h1>${title}</h1><p>${text}</p><a href="${home}">${goTo} ${domain}</a></div>`
}
