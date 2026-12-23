import { expect, test } from "vitest"
import { darkEnough } from "./colors"
import { picturesToPdf } from "./pdf"
import {
  DEFAULT_QR_STYLE,
  isScannable,
  QR_DOTS,
  QR_EYES,
  QR_FRAMES,
  QR_LOOKS,
  QR_PUPILS,
  qrStyleSchema,
} from "./qr-config"
import { qrText } from "./qr-content"
import { renderQr } from "./qr-render"

test("draws every shape and frame as valid, self-contained SVG", () => {
  for (const dots of QR_DOTS)
    for (const frame of QR_FRAMES) {
      const index = QR_DOTS.indexOf(dots) + QR_FRAMES.indexOf(frame)
      const { svg, width, height } = renderQr(
        "https://example.com/a",
        qrStyleSchema.parse({
          dots,
          frame,
          eyes: QR_EYES[index % QR_EYES.length],
          pupil: QR_PUPILS[index % QR_PUPILS.length],
          caption: `<b>"A&B"`,
          color_2: index % 2 ? "#123456" : null,
        })
      )
      expect(svg).not.toMatch(/NaN|undefined|<b>/)
      expect(svg).toContain(`viewBox="0 0 ${width}`)
      expect(height).toBeGreaterThan(0)
    }
})

test("never puts a sharp square inside a round eye", () => {
  const eyes = (pupil: "square" | "rounded") =>
    renderQr("https://example.com", {
      ...DEFAULT_QR_STYLE,
      eyes: "circle",
      pupil,
    }).svg
  expect(eyes("square")).toBe(eyes("rounded"))
})

test("keeps the middle free for a logo", () => {
  const plain = renderQr("https://example.com", DEFAULT_QR_STYLE)
  const { svg } = renderQr("https://example.com", DEFAULT_QR_STYLE, {
    logo: "data:image/png;base64,AA==",
  })
  expect(plain.svg).not.toContain("<image")
  expect(svg).toContain('<image href="data:image/png;base64,AA=="')
})

test("ready-made looks are easy to scan, and dark brand colors stay as they are", () => {
  for (const look of Object.values(QR_LOOKS))
    expect(isScannable(qrStyleSchema.parse(look))).toBe(true)
  expect(isScannable({ ...DEFAULT_QR_STYLE, color: "#ffe066" })).toBe(false)
  // Light on dark is what many phones refuse.
  expect(
    isScannable({
      ...DEFAULT_QR_STYLE,
      color: "#ffffff",
      background: "#000000",
    })
  ).toBe(false)
  expect(darkEnough("#1e3a8a")).toBe("#1e3a8a")
  expect(
    isScannable({ ...DEFAULT_QR_STYLE, color: darkEnough("#ffe066") })
  ).toBe(true)
})

test("writes the formats phones understand", () => {
  expect(
    qrText({
      kind: "wifi",
      ssid: "Casa; mia",
      password: 'a:b"c\\',
      security: "WPA",
      hidden: true,
    })
  ).toBe('WIFI:T:WPA;S:Casa\\; mia;P:a\\:b\\"c\\\\;H:true;;')
  expect(
    qrText({
      kind: "wifi",
      ssid: "Open",
      password: "",
      security: "nopass",
      hidden: false,
    })
  ).toBe("WIFI:T:nopass;S:Open;;")
  expect(
    qrText({
      kind: "wifi",
      ssid: "Casa",
      password: "",
      security: "WPA",
      hidden: false,
    })
  ).toBeNull()
  expect(
    qrText({
      kind: "contact",
      name: "Ada King Lovelace",
      phone: "+39 02 1234",
      email: "ada@example.com",
      organization: "Engines, Ltd",
      title: "",
      url: "",
    })
  ).toBe(
    "BEGIN:VCARD\r\nVERSION:3.0\r\nN:Lovelace;Ada King;;;\r\nFN:Ada King Lovelace\r\nORG:Engines\\, Ltd\r\nTEL:+39021234\r\nEMAIL:ada@example.com\r\nEND:VCARD"
  )
  expect(
    qrText({ kind: "whatsapp", phone: "+39 333 1", message: "Ciao & a dopo" })
  ).toBe("https://wa.me/393331?text=Ciao%20%26%20a%20dopo")
  expect(
    qrText({ kind: "place", latitude: "45,478", longitude: "9.227" })
  ).toBe("geo:45.478,9.227")
  expect(qrText({ kind: "place", latitude: "", longitude: "9" })).toBeNull()
  expect(qrText({ kind: "place", latitude: "95", longitude: "9" })).toBeNull()
})

test("a PDF points at each of its objects", () => {
  const page = { pixelWidth: 1, pixelHeight: 1, width: 210, height: 297 }
  const file = Buffer.from(
    picturesToPdf([
      { ...page, jpeg: new Uint8Array([255, 216, 255]) },
      { ...page, jpeg: new Uint8Array([1, 2]) },
    ])
  )
  const text = file.toString("latin1")
  const start = Number(text.match(/startxref\n(\d+)/)?.[1])
  expect(text.slice(start, start + 4)).toBe("xref")
  const offsets = [...text.slice(start).matchAll(/^(\d{10}) 00000 n/gm)]
  expect(offsets).toHaveLength(8)
  for (const [index, [, offset]] of offsets.entries())
    expect(text.slice(Number(offset))).toMatch(
      new RegExp(`^${index + 1} 0 obj`)
    )
})
