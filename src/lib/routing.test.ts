import { describe, expect, it } from "vitest"
import { AnalyticsService } from "./analytics-service"
import { badge } from "./badge"
import { buildIcs, eventOf, googleCalendarUrl } from "./bio-calendar"
import { parseEmbed } from "./bio-embeds"
import { selectForVisitor } from "./bio-visibility"
import { splitCode } from "./codes"
import { contrast, darkEnough } from "./colors"
import { newLinkFrom } from "./new-link"
import {
  chooseDestination,
  conversionRef,
  forwardQuery,
  matchesTarget,
  parseConversionRef,
  qrKey,
  type Visitor,
  visitorSources,
} from "./redirect-url"
import {
  createUrlSchema,
  type LinkTarget,
  linkTargetSchema,
} from "./validations"

const visitor: Visitor = {
  country: "IT",
  device: "Mobile",
  system: "iOS",
  languages: ["it", "en"],
  sources: ["qr", "poster", "l.instagram.com"],
  // A Wednesday, 23:30 in Rome.
  now: new Date("2026-12-23T22:30:00Z"),
}
const rule = (conditions: Partial<LinkTarget>): LinkTarget =>
  linkTargetSchema.parse({ url: "https://rule.example", ...conditions })

describe("rules of a link", () => {
  it.each<[string, Partial<LinkTarget>, boolean]>([
    ["the system", { systems: ["iOS"] }, true],
    ["another system", { systems: ["Android"] }, false],
    ["the first language", { languages: ["it"] }, true],
    // Nearly every browser also accepts English.
    ["a later language", { languages: ["en"] }, false],
    ["the QR code", { sources: ["poster"] }, true],
    ["a site with its subdomains", { sources: ["instagram.com"] }, true],
    ["the end of another site", { sources: ["gram.com"] }, false],
    ["the day there", { days: [3], time_zone: "Europe/Rome" }, true],
    ["another day", { days: [4], time_zone: "Europe/Rome" }, false],
    [
      "hours past midnight",
      { hours: { from: "22:00", to: "02:00" }, time_zone: "Europe/Rome" },
      true,
    ],
    [
      "hours elsewhere",
      { hours: { from: "09:00", to: "18:00" }, time_zone: "Europe/Rome" },
      false,
    ],
    ["dates", { from: "2026-12-23T00:00:00Z" }, true],
    ["dates that are over", { until: "2026-12-23T00:00:00Z" }, false],
    ["every condition at once", { systems: ["iOS"], countries: ["DE"] }, false],
  ])("looks at %s", (_name, conditions, matches) => {
    expect(matchesTarget(rule(conditions), visitor)).toBe(matches)
  })

  it("gives the hours after midnight to the day on which they started", () => {
    const friday = rule({
      days: [5],
      hours: { from: "22:00", to: "02:00" },
      time_zone: "UTC",
    })
    const at = (now: string) =>
      matchesTarget(friday, { ...visitor, now: new Date(now) })
    expect(at("2026-12-25T23:00:00Z")).toBe(true)
    expect(at("2026-12-26T01:00:00Z")).toBe(true)
    expect(at("2026-12-26T23:00:00Z")).toBe(false)
    expect(at("2026-12-25T01:00:00Z")).toBe(false)
  })

  it("refuses a rule without conditions, or that can never match", () => {
    const url = "https://a.example"
    for (const target of [
      { url },
      { url, hours: { from: "10:00", to: "10:00" } },
      { url, from: "2027-01-02T00:00:00Z", until: "2027-01-01T00:00:00Z" },
    ])
      expect(linkTargetSchema.safeParse(target).success).toBe(false)
  })
})

describe("variants", () => {
  const link = {
    originalUrl: "https://normal.example",
    variants: [
      { name: "A", url: "https://a.example", weight: 3 },
      { name: "B", url: "https://b.example", weight: 1 },
    ],
  }
  it("shares the visitors by weight, and keeps each one where they were", () => {
    const analytics = new AnalyticsService({
      pool: null as never,
      secret: "x".repeat(32),
    })
    const counts = { A: 0, B: 0 }
    for (let i = 0; i < 4000; i++) {
      const draw = analytics.drawVariant(7, `10.0.${i >> 8}.${i & 255}`, "UA")
      const { variant } = chooseDestination(link, visitor, draw)
      counts[variant as "A" | "B"]++
      if (!(i % 500))
        expect(
          analytics.drawVariant(7, `10.0.${i >> 8}.${i & 255}`, "UA")
        ).toBe(draw)
    }
    expect(counts.A / 4000).toBeGreaterThan(0.71)
    expect(counts.A / 4000).toBeLessThan(0.79)
  })

  it("lets a rule go first", () => {
    const targets = [rule({ countries: ["IT"] })]
    expect(chooseDestination({ ...link, targets }, visitor, 0.9)).toEqual({
      url: "https://rule.example",
      variant: null,
      rule: 0,
    })
  })

  it("needs two of them with different names", () => {
    const [a, b] = link.variants
    const make = (variants: unknown[]) =>
      createUrlSchema.safeParse({ url: "https://a.example", variants }).success
    expect(make([a, b])).toBe(true)
    expect(make([])).toBe(true)
    expect(make([a])).toBe(false)
    expect(make([a, { ...b, name: "a" }])).toBe(false)
  })
})

describe("addresses", () => {
  it("keeps our own marks away from the destination", () => {
    const params = new URLSearchParams("src=qr&q=poster&ref=1")
    expect(qrKey(params)).toBe("poster")
    expect(forwardQuery("https://a.example/?x=1", params)).toBe(
      "https://a.example/?x=1&ref=1"
    )
    // Without the mark, "q" belongs to the destination.
    expect(forwardQuery("https://a.example/", new URLSearchParams("q=1"))).toBe(
      "https://a.example/?q=1"
    )
    expect(visitorSources(params, "News.example")).toEqual([
      "qr",
      "poster",
      "news.example",
    ])
  })

  it("reads back which link and variant brought someone", () => {
    expect(parseConversionRef(conversionRef("go", "B side"))).toEqual({
      code: "go",
      variant: "B side",
    })
    expect(parseConversionRef(conversionRef("go", null)).variant).toBe("")
  })

  it("splits a code from its domain", () => {
    expect(splitCode("go.example.com:a/b")).toEqual({
      host: "go.example.com",
      path: "a/b",
    })
    expect(splitCode("a/b")).toEqual({ host: null, path: "a/b" })
  })

  it("finds the link in what a phone or the bookmarklet sends", () => {
    const from = (query: string) => newLinkFrom(new URLSearchParams(query))
    expect(from("text=Look%20https://a.example/x%20nice")?.url).toBe(
      "https://a.example/x"
    )
    expect(from("new=https://a.example&code=go&tags=a,b")).toEqual({
      url: "https://a.example",
      shortCode: "go",
      tags: ["a", "b"],
    })
    expect(from("new=javascript:alert(1)")?.url).toBeUndefined()
    expect(from("tab=bio")).toBeNull()
  })

  it("draws a badge without letting its words into the markup", () => {
    const svg = badge('<script>"', "a&b", "#ffffff")
    expect(svg).not.toContain("<script")
    expect(svg).toContain("a&#38;b")
  })
})

describe("events", () => {
  const event = eventOf({
    title: "Party; bring, friends",
    subtitle: null,
    content: "Line one\nLine two — ".padEnd(200, "è"),
    event_at: "2026-12-31T21:00:00Z",
    extra: { ends_at: "2027-01-01T02:00:00Z", location: "Milano" },
  } as never)
  if (!event) throw Error("no event")

  it("writes a file that calendars open", () => {
    const ics = buildIcs(event, { id: "1@x", url: "https://x.example" })
    expect(ics).toContain("DTSTART:20261231T210000Z\r\n")
    expect(ics).toContain("DTEND:20270101T020000Z\r\n")
    expect(ics).toContain("SUMMARY:Party\\; bring\\, friends\r\n")
    expect(ics).toContain("Line one\\nLine two")
    for (const line of ics.split("\r\n"))
      expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75)
  })
  it("makes the same event for Google", () => {
    expect(new URL(googleCalendarUrl(event)).searchParams.get("dates")).toBe(
      "20261231T210000Z/20270101T020000Z"
    )
  })
  it("gives an event without an end one hour", () => {
    const short = eventOf({
      title: "x",
      event_at: "2026-12-31T21:00:00Z",
    } as never)
    expect(short?.ends.toISOString()).toBe("2026-12-31T22:00:00.000Z")
  })
})

describe("what opens inside a bio page", () => {
  it.each([
    ["https://vimeo.com/76979871", "Vimeo", "player.vimeo.com"],
    ["https://www.twitch.tv/somebody", "Twitch", "player.twitch.tv"],
    ["https://soundcloud.com/artist/track", "SoundCloud", "w.soundcloud.com"],
    [
      "https://music.apple.com/it/album/name/1440857781",
      "Apple Music",
      "embed.music.apple.com",
    ],
    ["https://calendly.com/me/30min", "Calendly", "calendly.com"],
    [
      "https://www.google.com/maps?q=Duomo,+Milano",
      "Google Maps",
      "google.com",
    ],
    [
      "https://www.openstreetmap.org/#map=16/45.46/9.19",
      "OpenStreetMap",
      "openstreetmap.org",
    ],
    ["https://codepen.io/user/pen/abcdef", "CodePen", "codepen.io"],
  ])("knows %s", (url, provider, host) => {
    const embed = parseEmbed(url)
    expect(embed?.provider).toBe(provider)
    expect(new URL(embed?.src ?? "").hostname).toContain(host)
  })
  it.each([
    "http://vimeo.com/76979871",
    "https://vimeo.com.evil.example/76979871",
    "https://user@vimeo.com/76979871",
    "https://example.com/",
    "javascript:alert(1)",
  ])("refuses %s", (url) => expect(parseEmbed(url)).toBeNull())
})

it("shows a block only to the visitors it was made for", () => {
  const blocks = [
    { id: 1, extra: null },
    { id: 2, extra: { contexts: ["cv"] } },
    { id: 3, extra: { lang: "en" } },
  ]
  const ids = (via: string | null, lang: string) =>
    selectForVisitor(blocks, { via, lang }).map(({ id }) => id)
  expect(ids(null, "it")).toEqual([1])
  expect(ids("cv", "it")).toEqual([1, 2])
  expect(ids("stand", "en-GB")).toEqual([1, 3])
})

it("makes any color dark enough to be scanned", () => {
  for (const color of ["#ffffff", "#ffee00", "#b8e0d2", "#111318"])
    expect(contrast(darkEnough(color, 5), "#ffffff")).toBeGreaterThanOrEqual(5)
})
