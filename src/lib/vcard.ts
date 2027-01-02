import { splitName } from "./qr-content"
import type { BioVcard } from "./validations"

const escapeValue = (value: string) =>
  value.replace(/[\\,;]/g, "\\$&").replace(/\r\n|\r|\n/g, "\\n")

/** A web address as it was typed, also without `https://`, or null. */
function webAddress(typed: string | undefined) {
  const text = typed?.trim()
  if (!text) return null
  const url = URL.parse(/^https?:\/\//i.test(text) ? text : `https://${text}`)
  return url?.hostname.includes(".") ? url.href : null
}

/** Lines hold at most 75 bytes; the rest goes on, after a space. */
function fold(line: string) {
  const parts: string[] = []
  let part = ""
  let bytes = 0
  for (const char of line) {
    const size = Buffer.byteLength(char)
    if (bytes + size > 75) {
      parts.push(part)
      part = " "
      bytes = 1
    }
    part += char
    bytes += size
  }
  return [...parts, part].join("\r\n")
}

/** A vCard 3.0 document, with a JPEG photo. Empty fields are left out. */
export function buildVcard(
  name: string,
  url: string,
  card: Partial<BioVcard>,
  photo?: Uint8Array | null
) {
  const { first, last } = splitName(name)
  const text = (key: string, value = "") =>
    value.trim() ? [`${key}:${escapeValue(value.trim())}`] : []
  const profiles = [
    ["LinkedIn", webAddress(card.linkedin)],
    ["GitHub", webAddress(card.github)],
  ].filter(([, address]) => address)
  return [
    "BEGIN:VCARD",
    "VERSION:3.0",
    `N:${escapeValue(last)};${escapeValue(first)};;;`,
    ...text("FN", name),
    ...text("EMAIL;TYPE=INTERNET", card.email),
    ...text("TEL", card.phone),
    ...text("ORG", card.organization),
    ...text("TITLE", card.title),
    `URL:${url}`,
    // The label is for iPhones; other phones show the address alone.
    ...profiles.flatMap(([label, address], index) => [
      `item${index + 1}.URL:${address}`,
      `item${index + 1}.X-ABLabel:${label}`,
    ]),
    ...text("NOTE", card.note),
    ...(photo
      ? [`PHOTO;ENCODING=b;TYPE=JPEG:${Buffer.from(photo).toString("base64")}`]
      : []),
    "END:VCARD",
    "",
  ]
    .map(fold)
    .join("\r\n")
}
