import { describe, expect, it } from "vitest"
import {
  getAccentTextColor,
  getBioHref,
  resolveBioTheme,
  splitBioSections,
} from "./bio-presentation"

describe("bio accent", () => {
  it.each([
    ["#000000", "#ffffff"],
    ["#ffffff", "#000000"],
    ["#ff0000", "#000000"],
    ["#176b5d", "#ffffff"],
    ["#757575", "#ffffff"],
    ["#767676", "#000000"],
  ])("selects the higher contrast text for %s", (accent, textColor) => {
    expect(getAccentTextColor(accent)).toBe(textColor)
  })

  it("uses the MVP theme defaults and falls back for Wave 2 presets", () => {
    expect(resolveBioTheme("warm-editorial", null)).toEqual({
      name: "warm-editorial",
      accent: "#176b5d",
    })
    expect(resolveBioTheme("frosted-glass", "#123456")).toEqual({
      name: "minimal-dark",
      accent: "#123456",
    })
    expect(resolveBioTheme("clean-light", null)).toEqual(
      resolveBioTheme("minimal-dark", null)
    )
  })
})

describe("bio link destinations", () => {
  const shortLink = { url_id: 1, direct_url: null }

  it("uses the current short code, including legacy codes", () => {
    expect(getBioHref({ ...shortLink, short_code: "Ab-c_2" })).toBe(
      "/Ab-c_2?src=bio"
    )
    expect(getBioHref({ ...shortLink, short_code: "a" })).toBe("/a?src=bio")
  })

  it("rejects unresolved short links and unsafe destinations", () => {
    expect(getBioHref(shortLink)).toBeNull()
    expect(getBioHref({ ...shortLink, short_code: "/example.com" })).toBeNull()
    expect(
      getBioHref({ url_id: null, direct_url: "javascript:alert(1)" })
    ).toBeNull()
  })

  it.each([
    "https://example.com/?a=%2F#test",
    "mailto:hi@example.com",
    "tel:+39123",
  ])("preserves the direct URL %s", (direct_url) => {
    expect(getBioHref({ url_id: null, direct_url })).toBe(direct_url)
  })
})

it("keeps intro cards and treats every heading as a section boundary", () => {
  const intro = { block_type: "link", id: 1 } as const
  const heading = { block_type: "section", id: 2 } as const
  const nextHeading = { block_type: "section", id: 3 } as const
  const text = { block_type: "text", id: 4 } as const
  expect(splitBioSections([intro, heading, nextHeading, text])).toEqual([
    { heading: null, cards: [intro] },
    { heading, cards: [] },
    { heading: nextHeading, cards: [text] },
  ])
  expect(splitBioSections([heading, text])).toEqual([
    { heading, cards: [text] },
  ])
  expect(splitBioSections([])).toEqual([])
})
