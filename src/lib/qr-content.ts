/**
 * What a QR code can hold besides a link. These codes work without this site,
 * so nobody can change or count them after they are printed.
 */
export type QrContent =
  | { kind: "link"; url: string }
  | { kind: "text"; text: string }
  | {
      kind: "wifi"
      ssid: string
      password: string
      security: "WPA" | "WEP" | "nopass"
      hidden: boolean
    }
  | {
      kind: "contact"
      name: string
      phone: string
      email: string
      organization: string
      title: string
      url: string
    }
  | { kind: "sms"; phone: string; message: string }
  | { kind: "whatsapp"; phone: string; message: string }
  | { kind: "email"; to: string; subject: string; body: string }
  | { kind: "place"; latitude: string; longitude: string }

/** Characters with a meaning in the Wi-Fi format. */
const wifi = (value: string) => value.replace(/([\\;,":])/g, "\\$1")
const vcard = (value: string) =>
  value.replace(/([\\;,])/g, "\\$1").replace(/\r\n|\r|\n/g, "\\n")
const singleLine = (value: string) => value.replace(/[\r\n]+/g, "").trim()
const digits = (phone: string) =>
  phone.replace(/[^\d+]/g, "").replace(/(?!^)\+/g, "")

/** The last word is the surname; a single word is a first name. */
export function splitName(name: string) {
  const words = name.trim().split(/\s+/)
  const last = words.length > 1 ? (words.pop() ?? "") : ""
  return { first: words.join(" "), last }
}

/** Text to put in the code, or null while something needed is missing. */
export function qrText(content: QrContent): string | null {
  switch (content.kind) {
    case "link":
      return URL.canParse(content.url) ? content.url : null
    case "text":
      return content.text.trim() || null
    case "wifi": {
      if (!content.ssid) return null
      if (content.security !== "nopass" && !content.password) return null
      const password =
        content.security === "nopass" ? "" : `P:${wifi(content.password)};`
      return `WIFI:T:${content.security};S:${wifi(content.ssid)};${password}${content.hidden ? "H:true;" : ""};`
    }
    case "contact": {
      if (!content.name.trim()) return null
      const { first, last } = splitName(content.name)
      const url = singleLine(content.url)
      const phone = digits(content.phone)
      const lines = [
        "BEGIN:VCARD",
        "VERSION:3.0",
        `N:${vcard(last)};${vcard(first)};;;`,
        `FN:${vcard(content.name.trim())}`,
        content.organization && `ORG:${vcard(content.organization)}`,
        content.title && `TITLE:${vcard(content.title)}`,
        /\d/.test(phone) && `TEL:${phone}`,
        content.email && `EMAIL:${vcard(content.email)}`,
        url && `URL:${url}`,
        "END:VCARD",
      ]
      return lines.filter(Boolean).join("\r\n")
    }
    case "sms": {
      const phone = digits(content.phone)
      return /\d/.test(phone) ? `SMSTO:${phone}:${content.message}` : null
    }
    case "whatsapp": {
      const phone = digits(content.phone)
        .replace(/^\+|^00/, "")
        .replace(/\D/g, "")
      const text = content.message
        ? `?text=${encodeURIComponent(content.message)}`
        : ""
      return phone ? `https://wa.me/${phone}${text}` : null
    }
    case "email": {
      if (!/^[^@\s]+@[^@\s]+$/.test(content.to)) return null
      const query = Object.entries({
        subject: content.subject,
        body: content.body,
      })
        .filter(([, value]) => value)
        .map(([name, value]) => `${name}=${encodeURIComponent(value)}`)
        .join("&")
      return `mailto:${content.to}${query && `?${query}`}`
    }
    case "place": {
      const [latitude, longitude] = [content.latitude, content.longitude].map(
        (value) => Number(value.trim().replace(",", ".") || Number.NaN)
      )
      return Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180
        ? `geo:${latitude},${longitude}`
        : null
    }
  }
}
