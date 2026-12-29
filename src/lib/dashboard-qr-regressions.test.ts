import { describe, expect, it } from "vitest"
import { countryName } from "@/components/breakdown"
import { qrText } from "./qr-content"

describe("dashboard, report and QR regressions", () => {
  it("formats countryName deterministically in English for SSR safety", () => {
    expect(countryName("IT")).toBe("Italy")
    expect(countryName("Unknown")).toBe("Unknown")
  })

  it("sanitizes vCard URL newlines and rejects malformed SMS/WhatsApp phone numbers", () => {
    const vcard = qrText({
      kind: "contact",
      name: "Ada Lovelace",
      phone: "",
      email: "",
      organization: "",
      title: "",
      url: "https://example.com\r\nEMAIL:evil@example.com",
    })
    expect(vcard).not.toContain("\r\nEMAIL:evil@example.com")
    expect(qrText({ kind: "sms", phone: "+", message: "hi" })).toBeNull()
    expect(
      qrText({ kind: "whatsapp", phone: "+39+123 456", message: "" })
    ).toBe("https://wa.me/39123456")
  })
})
