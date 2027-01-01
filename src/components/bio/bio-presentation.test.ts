import { describe, expect, it, test } from "vitest"
import { BIO_THEMES, bioStyleSchema } from "@/lib/validations"
import {
  BIO_OTHER_PALETTES,
  BIO_THEME_DETAILS,
  BRAND_COLORS,
  getAccentTextColor,
  getBioHref,
  pagePhoto,
  resolveBioLook,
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

  it("uses the theme accent unless a valid one is set", () => {
    expect(resolveBioTheme("warm-editorial", null)).toEqual({
      name: "warm-editorial",
      accent: "#176b5d",
    })
    expect(resolveBioTheme("frosted-glass", "#123456")).toEqual({
      name: "frosted-glass",
      accent: "#123456",
    })
    expect(resolveBioTheme("clean-light", "red").accent).toBe("#2f5bea")
  })
})

describe("bio look", () => {
  const page = {
    theme_preset: "terminal",
    accent_color: null,
    style: bioStyleSchema.parse({}),
  } as const

  it("settles auto options from the theme and keeps explicit choices", () => {
    expect(resolveBioLook(page).attributes).toMatchObject({
      "data-font": "mono",
      "data-corners": "sharp",
    })
    expect(
      resolveBioLook({ ...page, style: { ...page.style, corners: "round" } })
        .attributes
    ).toMatchObject({ "data-font": "mono", "data-corners": "round" })
  })

  it("gives a page that follows the device both sides", () => {
    const auto = (base_color: string | null, side?: "light" | "dark") =>
      resolveBioLook(
        { ...page, style: { ...page.style, scheme: "auto", base_color } },
        side
      )
    const { background } = BIO_THEME_DETAILS.terminal
    const light = BIO_OTHER_PALETTES.terminal.background
    expect(auto(null).attributes["data-scheme"]).toBe("auto")
    expect(auto(null).vars).toMatchObject({
      "--dark-background": background,
      "--light-background": light,
    })
    // A light background of its owner keeps the theme for the dark side.
    expect(auto("#ffffff").vars).toMatchObject({
      "--dark-background": background,
      "--light-background": "#ffffff",
    })
    expect(auto(null, "light")).toMatchObject({
      attributes: { "data-scheme": "light" },
      vars: { "--bio-background": light },
    })
    expect(auto(null, "dark").vars).toMatchObject({
      "--bio-background": background,
    })
    for (const [name, theme] of Object.entries(BIO_THEME_DETAILS))
      expect(getAccentTextColor(theme.background), name).not.toBe(
        getAccentTextColor(
          BIO_OTHER_PALETTES[name as keyof typeof BIO_OTHER_PALETTES].background
        )
      )
  })

  it("derives readable text from a custom background", () => {
    const vars = (base_color: string) =>
      resolveBioLook({ ...page, style: { ...page.style, base_color } }).vars
    expect(vars("#ffffff")).toMatchObject({ "--bio-text": "#000000" })
    expect(vars("#101010")).toMatchObject({ "--bio-text": "#ffffff" })
  })

  const luminance = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => {
      const v = Number.parseInt(hex.slice(i, i + 2), 16) / 255
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }
  const contrast = (a: string, b: string) => {
    const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y)
    return (high + 0.05) / (low + 0.05)
  }

  it("keeps white icons visible on every brand color", () => {
    for (const [name, color] of Object.entries(BRAND_COLORS))
      expect(contrast("#ffffff", color), name).toBeGreaterThan(3)
  })

  it("keeps theme text and muted text readable on every surface", () => {
    const palettes = [
      ...Object.entries(BIO_THEME_DETAILS),
      ...Object.entries(BIO_OTHER_PALETTES),
    ]
    for (const [name, t] of palettes)
      for (const text of [t.text, t.muted])
        for (const surface of [t.background, t.surface])
          expect(contrast(text, surface), name).toBeGreaterThan(4.5)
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

it("keeps every theme on the side that was chosen", () => {
  for (const theme_preset of BIO_THEMES)
    for (const scheme of ["light", "dark"] as const) {
      const look = resolveBioLook({
        theme_preset,
        accent_color: null,
        style: bioStyleSchema.parse({ scheme }),
      })
      expect(look.attributes["data-scheme"]).toBe(scheme)
      const background = (look.vars as Record<string, string>)[
        "--bio-background"
      ]
      expect(getAccentTextColor(background)).toBe(
        scheme === "dark" ? "#ffffff" : "#000000"
      )
    }
})

test("shows the photo without background only when the look asks and it exists", () => {
  const avatar_url = "/bio-assets/full.webp"
  const avatar_cutout_url = "/bio-assets/cutout.webp"
  const style = bioStyleSchema.parse({ photo: "cutout" })

  expect(pagePhoto({ avatar_url, avatar_cutout_url, style })).toEqual({
    url: avatar_cutout_url,
    cutout: true,
  })
  expect(pagePhoto({ avatar_url, avatar_cutout_url: null, style }).url).toBe(
    avatar_url
  )
  expect(
    pagePhoto({
      avatar_url,
      avatar_cutout_url,
      style: bioStyleSchema.parse({}),
    }).url
  ).toBe(avatar_url)
})

test("shows no photo without background once the main one is removed", () => {
  const style = bioStyleSchema.parse({ photo: "cutout" })
  const avatar_cutout_url = "/bio-assets/cutout.webp"

  expect(
    pagePhoto({ avatar_url: null, avatar_cutout_url, style }).url
  ).toBeNull()
})
