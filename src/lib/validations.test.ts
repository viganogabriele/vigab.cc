import { describe, expect, it } from "vitest"
import {
  aliasSchema,
  createUrlSchema,
  editUrlSchema,
  linkSettingsSchema,
  MAX_LINK_ITEMS,
  newShortCodeValidator,
  RESERVED_SHORT_CODES,
  shortCodeValidator,
  tagSchema,
} from "./validations"

describe("reserved short codes", () => {
  it.each([
    "admin",
    "api",
    "auth",
    "avatar",
    "avatar-png",
    "opengraph-image",
    "p",
    "privacy",
    "session",
    "_next",
  ])("rejects %s for new codes and aliases", (code) => {
    expect(RESERVED_SHORT_CODES.has(code)).toBe(true)
    expect(newShortCodeValidator.safeParse(code).success).toBe(false)
    expect(aliasSchema.safeParse({ aliasCode: code }).success).toBe(false)
    expect(
      createUrlSchema.safeParse({
        url: "https://example.com",
        shortCode: code,
      }).success
    ).toBe(false)
  })

  it("still accepts reserved codes for lookups of existing records", () => {
    expect(shortCodeValidator.safeParse("auth").success).toBe(true)
  })

  it("accepts ordinary and differently-cased codes", () => {
    expect(newShortCodeValidator.safeParse("my-link").success).toBe(true)
    expect(newShortCodeValidator.safeParse("Admin").success).toBe(true)
  })
})

it("measures a tag without the spaces around it", () => {
  const url = "https://example.com"
  for (const tag of ["", "  "]) {
    expect(tagSchema.safeParse({ tagName: tag }).success).toBe(false)
    expect(createUrlSchema.safeParse({ url, tags: [tag] }).success).toBe(false)
    expect(editUrlSchema.safeParse({ addTags: [tag] }).success).toBe(false)
  }
  const longest = "x".repeat(50)
  expect(tagSchema.parse({ tagName: ` ${longest} ` }).tagName).toBe(longest)
  expect(tagSchema.safeParse({ tagName: `${longest}x` }).success).toBe(false)
})

it("limits how many aliases and tags one request can add", () => {
  const url = "https://example.com"
  const codes = (count: number) =>
    Array.from({ length: count }, (_, index) => `code-${index}`)
  const [most, tooMany] = [codes(MAX_LINK_ITEMS), codes(MAX_LINK_ITEMS + 1)]
  for (const [items, valid] of [
    [most, true],
    [tooMany, false],
  ] as const) {
    for (const field of ["aliases", "tags"])
      expect(createUrlSchema.safeParse({ url, [field]: items }).success).toBe(
        valid
      )
    for (const field of ["addAliases", "addTags"])
      expect(editUrlSchema.safeParse({ [field]: items }).success).toBe(valid)
  }
  // Removing is not limited: a link can have collected more through merges.
  expect(editUrlSchema.safeParse({ removeCodes: tooMany }).success).toBe(true)
})

describe("link passwords", () => {
  const parse = (password: string | null) => [
    createUrlSchema.safeParse({ url: "https://example.com", password }),
    linkSettingsSchema.safeParse({ password }),
  ]

  it("needs at least 8 characters for a new password", () => {
    for (const { success, error } of parse("1234567")) {
      expect(success).toBe(false)
      expect(error?.issues[0].message).toBe("Use at least 8 characters")
    }
    for (const password of ["12345678", "a".repeat(128), null])
      for (const { success } of parse(password)) expect(success).toBe(true)
  })

  it("does not ask for a password when other settings change", () => {
    expect(linkSettingsSchema.safeParse({ max_clicks: 5 }).success).toBe(true)
  })
})
