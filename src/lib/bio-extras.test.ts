import { describe, expect, it } from "vitest"
import { AnalyticsService, MAX_DAILY_VISITORS } from "./analytics-service"
import { BioService } from "./bio-service"
import { visitSource } from "./click-dimensions"
import { isPageLoad, isVisit } from "./request-ip"
import { resetDatabase } from "./test-postgres"
import { buildVcard } from "./vcard"

describe("bio extras", () => {
  it("counts views and unique visitors per day, and stores the vcard", async () => {
    const pool = await resetDatabase()
    const bio = new BioService({ pool })
    const analytics = new AnalyticsService({ pool, secret: "test" })
    const vcard = {
      email: "a@b.it",
      phone: "",
      organization: "",
      title: "",
      linkedin: "",
      github: "",
      note: "",
    }
    const page = await bio.upsertBioPage({ display_name: "A", vcard })
    expect((await bio.getBioPage())?.page.vcard).toEqual(vcard)

    const at = new Date("2026-05-10T12:00:00Z")
    for (const ip of ["1.1.1.1", "1.1.1.1", "2.2.2.2"]) {
      await analytics.recordBioViewSafely({
        pageId: page.id,
        ip,
        userAgent: "Firefox",
        at,
      })
    }
    expect(await analytics.getBioStats(30, at)).toEqual({
      views: 3,
      unique_views: 2,
      direct_clicks: 0,
      clicks: 0,
    })
  })

  it("stops storing visitor hashes at the daily limit of a page", async () => {
    const pool = await resetDatabase()
    const page = await new BioService({ pool }).upsertBioPage({
      display_name: "A",
    })
    const analytics = new AnalyticsService({ pool, secret: "test" })
    const at = new Date("2026-05-10T12:00:00Z")
    const view = (userAgent: string) =>
      analytics.recordBioViewSafely({
        pageId: page.id,
        ip: "1.1.1.1",
        userAgent,
        at,
      })
    await view("first")
    await pool.query("UPDATE bio_page_views SET unique_estimated_count = $1", [
      MAX_DAILY_VISITORS - 1,
    ])
    for (const userAgent of ["second", "third", "fourth"]) await view(userAgent)
    expect(await analytics.getBioStats(30, at)).toMatchObject({
      views: 4,
      unique_views: MAX_DAILY_VISITORS,
    })
    const { rows } = await pool.query("SELECT * FROM bio_page_view_dedup")
    expect(rows).toHaveLength(2)
  })

  it("adds up where views come from, without keeping every made-up name", async () => {
    const pool = await resetDatabase()
    const page = await new BioService({ pool }).upsertBioPage({
      display_name: "A",
    })
    const analytics = new AnalyticsService({ pool, secret: "test" })
    const at = new Date("2026-05-10T12:00:00Z")
    const view = (source?: string, date = at) =>
      analytics.recordBioViewSafely({
        pageId: page.id,
        ip: "1.1.1.1",
        userAgent: "Mozilla/5.0 (iPhone) Mobile",
        country: "IT",
        source,
        at: date,
      })
    await view("cv")
    await view("cv")
    await view()
    await view("old", new Date("2026-03-01T12:00:00Z"))
    expect(await analytics.getBioTraffic(30, at)).toEqual({
      days: [{ date: "2026-05-10", views: 3, unique_views: 1 }],
      sources: [
        { value: "cv", views: 2 },
        { value: "Direct", views: 1 },
      ],
      devices: [{ value: "Mobile", views: 3 }],
      countries: [{ value: "IT", views: 3 }],
    })

    for (let i = 0; i < 60; i++) await view(`spam${i}`)
    await view("cv")
    const { sources } = await analytics.getBioTraffic(30, at)
    expect(sources).toHaveLength(51)
    expect(sources).toContainEqual({ value: "cv", views: 3 })
    expect(sources[0].value).toBe("Other")
  })

  it("prefers the name in the address, and refuses odd ones", () => {
    const site = "https://www.linkedin.com/in/x?secret=1"
    expect(visitSource(["CV", undefined], site)).toBe("cv")
    expect(visitSource([undefined, "mail"], null)).toBe("mail")
    expect(visitSource(["=1+1", ["a"]], site)).toBe("linkedin.com")
    expect(visitSource([], null)).toBe("Direct")
  })

  it("stores an experience, and a period only there", async () => {
    const pool = await resetDatabase()
    const bio = new BioService({ pool })
    await bio.upsertBioPage({ display_name: "A" })
    const job = { title: "Lead", period: "2024 – now", content: "Events" }
    expect(
      await bio.createBlock({ block_type: "experience", ...job })
    ).toMatchObject(job)
    await expect(
      bio.createBlock({ block_type: "text", ...job } as never)
    ).rejects.toMatchObject({ status: 400 })
  })

  it("ignores prefetches and preview crawlers", () => {
    const visit = (headers: Record<string, string>) =>
      isVisit(new Headers(headers))
    expect(visit({ "user-agent": "Mozilla/5.0 Firefox" })).toBe(true)
    expect(visit({ "user-agent": "WhatsApp/2.0" })).toBe(false)
    expect(visit({ "user-agent": "Firefox", "sec-purpose": "prefetch" })).toBe(
      false
    )
  })

  it("tells a page load from a page fetched ahead", () => {
    const accept = (value: string) => isPageLoad(new Headers({ accept: value }))
    expect(accept("text/html,application/xhtml+xml,*/*;q=0.8")).toBe(true)
    expect(accept("*/*")).toBe(false)
    expect(isPageLoad(new Headers())).toBe(true)
  })

  it("escapes vcard values and leaves out empty fields", () => {
    const card = buildVcard("Ada; L", "https://x.it", {
      email: "",
      phone: "",
      organization: "A, B\nC",
      title: "",
    })
    expect(card).toContain("FN:Ada\\; L\r\n")
    expect(card).toContain("ORG:A\\, B\\nC\r\n")
    expect(card).not.toContain("EMAIL")
    expect(card).not.toContain("PHOTO")
  })

  it("puts name, profiles, note and photo in the vcard", () => {
    const photo = new Uint8Array(200).fill(7)
    const card = buildVcard(
      "Ada King Viganò",
      "https://x.it",
      {
        linkedin: "linkedin.com/in/ada",
        github: "nonsense",
        note: "è ".repeat(60),
      },
      photo
    )
    for (const line of card.split("\r\n"))
      expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75)
    const whole = card.replace(/\r\n /g, "")
    expect(whole).toContain("N:Viganò;Ada King;;;\r\n")
    expect(whole).toContain(
      "item1.URL:https://linkedin.com/in/ada\r\nitem1.X-ABLabel:LinkedIn\r\n"
    )
    expect(whole).not.toContain("nonsense")
    expect(whole).toContain(`NOTE:${"è ".repeat(60).trim()}\r\n`)
    expect(whole).toContain(
      `PHOTO;ENCODING=b;TYPE=JPEG:${Buffer.from(photo).toString("base64")}\r\n`
    )
    expect(buildVcard("Ada", "https://x.it", {})).toContain("N:;Ada;;;\r\n")
  })
})
