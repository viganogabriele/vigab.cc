import { inkOn } from "./colors"

const escapeXml = (value: string) =>
  value.replace(/[&<>"]/g, (char) => `&#${char.charCodeAt(0)};`)

/** Rough width of text in 11px Verdana, which badges are drawn with. */
const widthOf = (text: string) =>
  [...text].reduce(
    (width, char) =>
      width + (/[ijl.,:;|!'’ ]/.test(char) ? 4 : /[mwMW@]/.test(char) ? 10 : 7),
    0
  )

/** A small "label | text" picture for a README. It shows no numbers. */
export function badge(label: string, text: string, color: string): string {
  const left = Math.round(widthOf(label) + 16)
  const right = Math.round(widthOf(text) + 16)
  const width = left + right
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="22" role="img" aria-label="${escapeXml(`${label}: ${text}`)}"><clipPath id="r"><rect width="${width}" height="22" rx="5"/></clipPath><g clip-path="url(#r)"><rect width="${left}" height="22" fill="#30343c"/><rect x="${left}" width="${right}" height="22" fill="${color}"/></g><g font-family="Verdana,Geneva,DejaVu Sans,sans-serif" font-size="11" text-anchor="middle"><text x="${left / 2}" y="15" fill="#fff">${escapeXml(label)}</text><text x="${left + right / 2}" y="15" fill="${inkOn(color)}">${escapeXml(text)}</text></g></svg>`
}
