import { describe, expect, it } from "vitest"
import { countryName } from "@/components/breakdown"
import { qrText } from "./qr-content"
import { canEncodeQr, qrMatrix } from "./qr-render"

describe("dashboard, report and QR regressions", () => {
  it("formats countryName deterministically in English for SSR safety", () => {
    expect(countryName("IT")).toBe("Italy")
    expect(countryName("Unknown")).toBe("Unknown")
  })

  it("sanitizes vCard URL newlines and rejects malformed SMS/WhatsApp/contact phone numbers", () => {
    const vcard = qrText({
      kind: "contact",
      name: "Ada Lovelace",
      phone: "+",
      email: "",
      organization: "",
      title: "",
      url: "https://example.com\r\nEMAIL:evil@example.com",
    })
    expect(vcard).not.toContain("\r\nEMAIL:evil@example.com")
    expect(vcard).not.toContain("TEL:")
    expect(qrText({ kind: "sms", phone: "+", message: "hi" })).toBeNull()
    expect(qrText({ kind: "sms", phone: "+39+123", message: "x" })).toBe(
      "SMSTO:+39123:x"
    )
    expect(
      qrText({ kind: "whatsapp", phone: "+39+123 456", message: "" })
    ).toBe("https://wa.me/39123456")
  })

  it("reports QR capacity overflow with a user-facing Error and canEncodeQr check", () => {
    const tooLongNoLogo = "a".repeat(2332)
    const tooLongWithLogo = "a".repeat(1274)
    expect(canEncodeQr("https://vigab.cc/ok", false)).toBe(true)
    expect(canEncodeQr(tooLongWithLogo, false)).toBe(true)
    expect(canEncodeQr(tooLongWithLogo, true)).toBe(false)
    expect(canEncodeQr(tooLongNoLogo, false)).toBe(false)
    expect(() => qrMatrix(tooLongNoLogo, false)).toThrow(
      "Too much text for a QR code. Shorten it to fit."
    )
    expect(() => qrMatrix(tooLongWithLogo, true)).toThrow(
      "Too much text for a QR code. Shorten it to fit."
    )
  })
})
