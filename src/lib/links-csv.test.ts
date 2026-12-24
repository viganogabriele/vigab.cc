import { expect, it } from "vitest"
import { AnalyticsService } from "./analytics-service"
import { parseCsv, toCsv, unescapeFormula } from "./csv"
import { linksToCsv, parseLinksCsv } from "./links-csv"
import { readUtm, writeUtm } from "./redirect-url"
import { resetDatabase } from "./test-postgres"
import { UrlService } from "./url-service"
import type { LinkAccessInput } from "./validations"

it("round-trips quotes, separators and line breaks", () => {
  const row = ['say "hi"', "a,b;c", "two\r\nlines", ""]
  expect(parseCsv(toCsv(["a", "b", "c", "d"], [row]))[1].cells).toEqual(row)
  expect(() => parseCsv('a,b\n"open')).toThrow(/quote/)
})

it("exports text that looks like a formula as text, and reads it back", () => {
  const values = [
    '=HYPERLINK("https://example.org/?"&A1)',
    "=1+1",
    "+cmd",
    "@x",
    "-",
    "-alias",
    "-alias|_x",
    "\t=1",
    "\r=1",
    "'=kept",
    "''=kept",
    "'90s",
    "it's",
    "plain",
  ]
  const [, ...rows] = parseCsv(
    toCsv(
      ["text"],
      values.map((value) => [value])
    )
  )
  const cells = rows.map((row) => row.cells[0])
  for (const cell of cells) expect(cell).not.toMatch(/^[=+\-@\t\r]/)
  expect(cells.map(unescapeFormula)).toEqual(values)
  expect(cells.slice(-3)).toEqual(["'90s", "it's", "plain"])

  const date = new Date("2026-01-02T03:04:05Z")
  expect(toCsv(["a", "b", "c", "d"], [[-5, true, date, null]])).toBe(
    "\uFEFFa,b,c,d\r\n-5,true,2026-01-02T03:04:05.000Z,\r\n"
  )
})

it("reads Excel files with semicolons and reports the line of each error", () => {
  const rows = parseLinksCsv(
    "\uFEFFShort Code;Long URL;Tags;Max clicks\r\n" +
      "docs;https://example.org/a;work|cv;3\r\n\r\n" +
      '"bad code";https://example.org;;\r\n' +
      "x2;ftp://example.org;;\r\n"
  )
  expect(rows).toEqual([
    {
      line: 2,
      input: {
        shortCode: "docs",
        url: "https://example.org/a",
        tags: ["work", "cv"],
        max_clicks: 3,
      },
    },
    { line: 4, error: expect.stringContaining("shortCode") },
    { line: 5, error: expect.stringContaining("url") },
  ])
  expect(() => parseLinksCsv("a,b\n1,2")).toThrow(/url/)
})

it("exports links that can be imported again, and flat analytics", async () => {
  const pool = await resetDatabase()
  const service = new UrlService({ pool })
  const link = await service.createShortUrl(
    "https://example.org/?a=1,2",
    "main",
    ["alt"],
    ["one", "two"],
    false,
    { max_clicks: 5, expires_at: "2030-01-01T00:00:00Z" }
  )
  const csv = linksToCsv(
    await service.getLinksForExport(),
    "https://example.org"
  )
  expect(parseLinksCsv(csv)).toEqual([
    {
      line: 2,
      input: {
        url: link.original_url,
        shortCode: "main",
        aliases: ["alt"],
        tags: ["one", "two"],
        max_clicks: 5,
        expires_at: "2030-01-01T00:00:00.000Z",
      },
    },
  ])

  const analytics = new AnalyticsService({ pool, secret: "test" })
  await analytics.recordClick({
    urlId: link.id,
    aliasId: 1,
    ip: "1.1.1.1",
    userAgent: "Firefox",
    country: "IT",
    source: "qr",
    at: new Date("2026-05-10T23:30:00Z"),
  })
  await service.createShortUrl("https://example.org/other", "other")
  const rows = await analytics.getExportRows("alt")
  // Total, country, referrer and device in each of the three scopes.
  expect(rows).toHaveLength(12)
  expect(new Set(rows.map((row) => row.scope))).toEqual(
    new Set(["link", "alt", "source:qr"])
  )
  expect(rows[0]).toMatchObject({ day: "2026-05-10", short_code: "main" })
  expect(await analytics.getExportRows("other")).toEqual([])
  expect(
    (
      await analytics.getAnalytics("main", new Date("2026-05-11T00:00:00Z"))
    )?.scopes.map((scope) => scope.key)
  ).toContain("source:qr")
})

it("round-trips links whose texts look like formulas", async () => {
  const service = new UrlService({ pool: await resetDatabase() })
  const settings = { og_title: "'=kept", og_description: "@SUM(1+1)" }
  await service.createShortUrl(
    "https://example.org/",
    "-code",
    ["-alias", "_x"],
    ["+cmd", "=1+1"],
    false,
    settings
  )
  const csv = linksToCsv(
    await service.getLinksForExport(),
    "https://example.org"
  )
  for (const cell of parseCsv(csv)[1].cells)
    expect(cell).not.toMatch(/^[=+\-@\t\r]/)
  const [row] = parseLinksCsv(csv)
  expect(row).toMatchObject({
    input: {
      shortCode: "-code",
      aliases: ["-alias", "_x"],
      tags: expect.arrayContaining(["+cmd", "=1+1"]),
      ...settings,
    },
  })

  // Exports never hold a password, so a written one is taken as it is.
  expect(
    parseLinksCsv("url,password\nhttps://example.org,'=secret")
  ).toMatchObject([{ input: { password: "'=secret" } }])
})

it("does not import protected or used-up links as open ones", async () => {
  const pool = await resetDatabase()
  const service = new UrlService({ pool })
  const create = (code: string, access: LinkAccessInput) =>
    service.createShortUrl(
      "https://example.org/",
      code,
      undefined,
      undefined,
      false,
      access
    )
  await create("locked", { password: "secret" })
  const once = await create("once", { max_clicks: 1 })
  const partly = await create("partly", { max_clicks: 2 })
  expect(await service.consumeLimitedClick(once.id)).toBe(true)
  expect(await service.consumeLimitedClick(partly.id)).toBe(true)

  const csv = linksToCsv(
    await service.getLinksForExport(),
    "https://example.org"
  )
  expect(parseLinksCsv(csv)).toEqual([
    { line: 2, error: expect.stringContaining("had a password") },
    { line: 3, error: expect.stringContaining("used up its clicks") },
    {
      line: 4,
      input: {
        url: "https://example.org/",
        shortCode: "partly",
        max_clicks: 2,
      },
    },
  ])

  // The same file after filling in the password and raising the limit.
  const [header, locked, used] = parseCsv(csv).map(({ cells }) => cells)
  used[header.indexOf("max_clicks")] = "2"
  expect(
    parseLinksCsv(
      toCsv([...header, "password"], [[...locked, "long-secret"], used])
    )
  ).toMatchObject([
    { input: { shortCode: "locked", password: "long-secret" } },
    { input: { shortCode: "once", max_clicks: 2 } },
  ])
})

it("reads has_password and limited_clicks as spreadsheets save them", () => {
  const row = (hasPassword: string, max = "", used = "") =>
    parseLinksCsv(
      `url,Has Password,max_clicks,limited_clicks\nhttps://example.org,${hasPassword},${max},${used}`
    )[0]
  for (const yes of ["true", "TRUE", " VERO ", "1"])
    expect(row(yes)).toHaveProperty("error")
  for (const no of ["false", "FALSE", "FALSO", "0", ""])
    expect(row(no)).toHaveProperty("input")
  expect(row("", "3", "3")).toHaveProperty("error")
  expect(row("", "3", "")).toHaveProperty("input")
  // Without a limit the old counter means nothing.
  expect(row("", "", "3")).toHaveProperty("input")
})

it("edits UTM parameters inside the destination URL", () => {
  const url = writeUtm("https://example.org/a?x=1", "source", "cv")
  expect(url).toBe("https://example.org/a?x=1&utm_source=cv")
  expect(readUtm(url)?.source).toBe("cv")
  expect(writeUtm(url, "source", "")).toBe("https://example.org/a?x=1")
  expect(readUtm("not a url")).toBeNull()
})
