import type { Pool } from "pg"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { actor } from "./actor"
import { AnalyticsService } from "./analytics-service"
import { HistoryService } from "./history-service"
import { InsightsService } from "./insights-service"
import { LibraryService } from "./library-service"
import { parseLinksCsv } from "./links-csv"
import { DEFAULT_QR_STYLE } from "./qr-config"
import { StatisticsExport } from "./schemas"
import { resetDatabase } from "./test-postgres"
import { UrlService } from "./url-service"
import { WebhookService, webhookRequest } from "./webhook-service"

let pool: Pool
let urls: UrlService
let history: HistoryService
beforeEach(async () => {
  pool = await resetDatabase()
  urls = new UrlService({ pool })
  history = new HistoryService({ pool })
})
const visit = (urlId: number, extra: object = {}) =>
  new AnalyticsService({ pool, secret: "s".repeat(32) }).recordClick({
    urlId,
    aliasId: 0,
    ip: "10.0.0.1",
    userAgent: "Mozilla/5.0 (X11; Linux x86_64) Firefox/140.0",
    country: "IT",
    ...extra,
  })

describe("history", () => {
  it("says who changed what, and takes it back", async () => {
    await urls.createShortUrl("https://a.example", "promo")
    await actor.run("Ada", () => urls.updateUrl("promo", "https://b.example"))
    const [change] = await history.list({ shortCode: "promo" })
    expect(change).toMatchObject({
      actor: "Ada",
      can_undo: true,
      fields: [
        {
          name: "original_url",
          before: "https://a.example",
          after: "https://b.example",
        },
      ],
    })
    expect(await history.undo(change.id)).toEqual(["promo"])
    expect((await urls.getUrlByShortCode("promo"))?.original_url).toBe(
      "https://a.example"
    )
    expect(await history.undo(9999)).toBeNull()
  })

  it("does not record clicks as changes", async () => {
    await urls.createShortUrl("https://a.example", "promo")
    await urls.incrementClickCount("promo")
    expect(await history.list({ shortCode: "promo" })).toEqual([])
  })

  it("brings back a deleted link with its aliases, tags and settings", async () => {
    await urls.createShortUrl(
      "https://a.example",
      "promo",
      ["other"],
      ["work"],
      false,
      { project: "Launch", password: "segreto123" }
    )
    await urls.deleteUrl("promo")
    const [change] = await history.list({})
    expect(change).toMatchObject({ kind: "deleted", can_undo: true })
    // The stored row holds the hash of the password; the history must not.
    expect(JSON.stringify(change)).not.toMatch(/scrypt|password/i)
    expect((await history.undo(change.id))?.sort()).toEqual(["other", "promo"])
    expect(await urls.getUrlByShortCode("other")).toMatchObject({
      short_code: "promo",
      tags: ["work"],
      project: "Launch",
      has_password: true,
    })
  })

  it("does not take a code back from another link", async () => {
    await urls.createShortUrl("https://a.example", "promo")
    await urls.deleteUrl("promo")
    await urls.createShortUrl("https://b.example", "promo")
    const [change] = await history.list({})
    await expect(history.undo(change.id)).rejects.toThrow("in use again")
  })

  it("lists the addresses that lead nowhere until a link takes them", async () => {
    for (const code of ["typo", "typo", "wrong"])
      await history.recordMissing(code)
    expect(await history.listMissing()).toMatchObject([
      { code: "typo", hits: 2 },
      { code: "wrong", hits: 1 },
    ])
    await urls.createShortUrl("https://a.example", "typo")
    expect((await history.listMissing()).map(({ code }) => code)).toEqual([
      "wrong",
    ])
    expect(await history.dismissMissing("wrong")).toBe(true)
  })
})

describe("many links at once", () => {
  it("changes all of them or none", async () => {
    for (const code of ["one", "two"])
      await urls.createShortUrl(`https://old.example/${code}`, code)
    expect(
      await urls.bulkEdit({
        codes: ["one", "two"],
        addTags: ["moved"],
        project: "Site",
        replace: { from: "old.example", to: "new.example" },
      })
    ).toMatchObject({ changed: 2 })
    expect(await urls.getUrlByShortCode("two")).toMatchObject({
      original_url: "https://new.example/two",
      tags: ["moved"],
      project: "Site",
    })
    await expect(
      urls.bulkEdit({
        codes: ["one", "two"],
        replace: { from: "https://", to: "ftp://" },
      })
    ).rejects.toThrow()
    expect((await urls.getUrlByShortCode("one"))?.original_url).toBe(
      "https://new.example/one"
    )
    await urls.bulkEdit({ codes: ["one", "two"], remove: true })
    expect(await urls.getUrlByShortCode("one")).toBeNull()
  })

  it("finds the same address written in another way", async () => {
    await urls.createShortUrl("https://www.a.example/page/", "one")
    const found = await urls.findDuplicates("http://a.example/page")
    expect(found.map((link) => link.short_code)).toEqual(["one"])
    expect(await urls.findDuplicates("https://a.example/")).toEqual([])
  })

  it("reads what other services export", () => {
    const [bitly] = parseLinksCsv(
      "long_url,link,title,tags\nhttps://a.example,https://bit.ly/abc,Hi,x\n"
    )
    expect(bitly).toMatchObject({
      input: { url: "https://a.example", shortCode: "abc" },
    })
    const [yourls] = parseLinksCsv("keyword,url\nabc,https://a.example\n")
    expect(yourls).toMatchObject({
      input: { url: "https://a.example", shortCode: "abc" },
    })
  })
})

describe("codes on paper", () => {
  it("counts each place on its own, and nothing made up", async () => {
    const library = new LibraryService({ pool })
    const link = await urls.createShortUrl("https://a.example", "promo")
    const first = await library.addQrCode("promo", "Poster, Aula à")
    const second = await library.addQrCode("promo", "Poster, Aula à")
    expect([first?.key, second?.key]).toEqual([
      "poster-aula-a",
      "poster-aula-a-2",
    ])
    await visit(link.id, { source: "qr", place: "poster-aula-a" })
    await visit(link.id, { source: "qr", place: "made-up" })
    expect(
      (await library.listQrCodes("promo"))?.map(({ scans }) => scans)
    ).toEqual([1, 0])
    expect(await library.addQrCode("nothing", "x")).toBeNull()
  })

  it("keeps looks and documents", async () => {
    const library = new LibraryService({ pool })
    await library.savePreset("qr", "Mine", DEFAULT_QR_STYLE)
    await library.savePreset("qr", "Mine", {
      ...DEFAULT_QR_STYLE,
      dots: "dots",
    })
    expect(await library.listPresets()).toMatchObject([
      { kind: "qr", name: "Mine", data: { dots: "dots" } },
    ])
    await expect(
      library.savePreset("qr", "Bad", { dots: "<svg>" })
    ).rejects.toThrow()

    await expect(
      library.createFile("page.pdf", Buffer.from("<html>"))
    ).rejects.toThrow("Only PDF")
    const url = await library.createFile('a"b/c.pdf', Buffer.from("%PDF-1.7"))
    const name = url.split("/")[2]
    expect((await library.getFile(name))?.filename).toBe("abc.pdf")
    expect((await library.listFiles())[0].used).toBe(false)
    await urls.createShortUrl(`https://vigab.cc${url}`, "menu")
    expect((await library.listFiles())[0].used).toBe(true)
  })
})

describe("numbers", () => {
  it("compares two periods and leaves automated clicks out", async () => {
    const at = new Date("2026-12-20T12:00:00Z")
    const insights = new InsightsService({ pool })
    const link = await urls.createShortUrl(
      "https://a.example",
      "promo",
      [],
      [],
      false,
      { project: "Launch", track_conversions: true }
    )
    const other = await urls.createShortUrl("https://b.example", "other")
    await visit(link.id, { at })
    await visit(link.id, { at, ip: "10.0.0.2", source: "qr" })
    await visit(link.id, { at, userAgent: "curl/8.0" })
    await visit(link.id, { at: new Date("2026-12-10T12:00:00Z") })
    await visit(other.id, { at })
    const overview = await insights.getOverview({
      days: 7,
      project: "Launch",
      at,
    })
    expect(overview.totals).toMatchObject({
      clicks: 2,
      previous: 1,
      bots: 1,
      scans: 1,
    })
    expect(overview.links.map((l) => l.short_code)).toEqual(["promo"])
    expect(overview.daily).toHaveLength(7)
    const all = await insights.getOverview({ days: 7, bots: true, at })
    expect(all.totals.clicks).toBe(4)
  })

  it("exports every link and bio page of a period", async () => {
    const at = new Date("2026-12-20T12:00:00Z")
    const insights = new InsightsService({ pool })
    const link = await urls.createShortUrl(
      "https://a.example",
      "promo",
      [],
      ["party"]
    )
    await urls.createShortUrl("https://b.example", "quiet")
    await visit(link.id, { at, referer: null })
    await visit(link.id, { at, ip: "10.0.0.2", source: "qr" })
    await visit(link.id, { at, userAgent: "curl/8.0" })
    await visit(link.id, { at: new Date("2026-12-01T12:00:00Z") })
    const { rows } = await pool.query(
      `INSERT INTO bio_pages (is_root, display_name) VALUES (TRUE, 'Me')
       RETURNING id`
    )
    await pool.query(
      `INSERT INTO bio_page_views (page_id, bucket_date, views_count, unique_estimated_count)
       VALUES ($1, '2026-12-19', 5, 3), ($1, '2026-12-01', 9, 9)`,
      [rows[0].id]
    )

    const options = { days: 7, domain: "vigab.test", at }
    const all = StatisticsExport.parse(
      await insights.exportStatistics({ ...options, bio: true })
    )
    expect(all.links.map((l) => l.short_code)).toEqual(["promo", "quiet"])
    expect(all.links[0]).toMatchObject({
      tags: ["party"],
      clicks: 2,
      bots: 1,
      daily: { "2026-12-20": 3 },
      addresses: { promo: 3 },
      sources: { qr: 1 },
      countries: { IT: 3 },
      devices: { Desktop: 2, Bot: 1 },
    })
    expect(all.links[0].clicks).toBe(all.overview.links[0].clicks)
    expect(all.links[1]).toMatchObject({ clicks: 0, daily: {} })
    expect(all.bio_pages?.[0]).toMatchObject({
      slug: null,
      views: 5,
      uniques: 3,
    })

    // The first link was created after the test's date, so clicks set the start.
    const ever = await insights.exportStatistics({
      ...options,
      days: "all",
      bio: true,
    })
    expect(ever.overview).toMatchObject({
      all_time: true,
      from: "2026-12-01",
      days: 20,
      totals: { clicks: 3, previous: 0, views: 14 },
      undated: 0,
    })
    await pool.query("UPDATE urls SET click_count = 10 WHERE id = $1", [
      link.id,
    ])
    expect((await insights.getOverview({ days: "all", at })).undated).toBe(6)
    const empty = await insights.getOverview({
      days: "all",
      project: "Launch",
      at,
    })
    expect(empty).toMatchObject({ days: 1, undated: 0 })

    // The name of something every object has is a valid code too.
    const odd = await urls.createShortUrl("https://c.example", "constructor")
    await visit(odd.id, { at })
    const named = StatisticsExport.parse(
      await insights.exportStatistics({ ...options, bio: false })
    )
    expect(
      named.links.find((l) => l.short_code === "constructor")?.addresses
    ).toEqual({ constructor: 1 })

    const urlsOnly = await insights.exportStatistics({ ...options, bio: false })
    expect(urlsOnly.bio_pages).toBeNull()
    const none = await insights.exportStatistics({
      ...options,
      bio: true,
      project: "Launch",
    })
    expect(none.links).toEqual([])
  })

  it("adds up conversions of links that ask for them", async () => {
    const insights = new InsightsService({ pool })
    await urls.createShortUrl("https://a.example", "promo", [], [], false, {
      track_conversions: true,
    })
    await urls.createShortUrl("https://a.example", "quiet")
    expect(await insights.recordConversion("promo", "signup")).toBe(true)
    // A variant that does not exist is not stored: anyone can write the value.
    expect(await insights.recordConversion("promo~<b>", "signup")).toBe(true)
    expect(await insights.recordConversion("quiet", "signup")).toBe(false)
    const { rows } = await pool.query(
      "SELECT variant, event, total FROM link_conversions"
    )
    expect(rows).toEqual([{ variant: "", event: "signup", total: 2 }])
  })

  it("opens a report only with its address, and not after its end", async () => {
    const insights = new InsightsService({ pool })
    const { token, record } = await insights.createReport({
      name: "For the client",
      project: null,
      expires_in_days: 7,
    })
    expect((await insights.openReport(token))?.report.name).toBe(
      "For the client"
    )
    expect(await insights.openReport("x".repeat(32))).toBeNull()
    const { rows } = await pool.query("SELECT * FROM shared_reports")
    expect(JSON.stringify(rows)).not.toContain(token)
    await pool.query("UPDATE shared_reports SET expires_at = now()")
    expect(await insights.openReport(token)).toBeNull()
    expect(await insights.removeReport(record.id)).toBe(true)
  })
})

describe("webhooks", () => {
  const payload = { text: "Hi @everyone", data: { a: 1 } }
  const send = vi.fn()
  beforeEach(() => send.mockReset())
  const webhooks = () => new WebhookService({ pool, fetcher: send as never })
  const waitOver = () =>
    pool.query("UPDATE webhook_deliveries SET next_at = now()")

  it("tries again later until the other side answers", async () => {
    const service = webhooks()
    await service.create({
      url: "https://hook.example/x",
      events: ["link.created"],
    })
    await service.emit("link.created", payload)
    await service.emit("link.deleted", payload)

    send.mockRejectedValueOnce(Error("secret detail"))
    expect(await service.flush()).toBe(0)
    expect(await service.list()).toMatchObject([
      { waiting: 1, last_error: "No answer" },
    ])
    // Not before its time.
    expect(await service.flush()).toBe(0)
    expect(send).toHaveBeenCalledTimes(1)

    await waitOver()
    send.mockResolvedValue({ status: 200 })
    expect(await service.flush()).toBe(1)
    expect(await service.list()).toMatchObject([
      { waiting: 0, last_error: null },
    ])
  })

  it("gives up after the last attempt", async () => {
    const service = webhooks()
    await service.create({
      url: "https://hook.example",
      events: ["link.broken"],
    })
    await service.emit("link.broken", payload)
    send.mockResolvedValue({ status: 500 })
    for (let i = 0; i < 12; i++) {
      await waitOver()
      await service.flush()
    }
    expect(send).toHaveBeenCalledTimes(8)
    expect((await service.list())[0].waiting).toBe(0)
  })

  it("never tells the same thing twice when asked to", async () => {
    const service = webhooks()
    await service.create({
      url: "https://hook.example",
      events: ["link.expiring"],
    })
    send.mockResolvedValue({ status: 200 })
    for (let i = 0; i < 3; i++) {
      await service.emit("link.expiring", payload, "promo-2026")
      await service.flush()
    }
    expect(send).toHaveBeenCalledTimes(1)
  })

  it("speaks the language of each service", () => {
    const to = (url: string) =>
      webhookRequest(url, "secret", "link.created", payload)
    expect(JSON.parse(to("https://hooks.slack.com/services/x").body)).toEqual({
      text: "Hi @everyone",
    })
    // Nobody must be able to call a whole server with the name of a link.
    expect(
      JSON.parse(to("https://discord.com/api/webhooks/1/x").body)
        .allowed_mentions
    ).toEqual({ parse: [] })
    expect(to("https://ntfy.sh/topic").body).toBe("Hi @everyone")
    const own = to("https://hook.example")
    expect(own.headers["X-Vigab-Signature"]).toMatch(/^sha256=[\da-f]{64}$/)
  })
})
