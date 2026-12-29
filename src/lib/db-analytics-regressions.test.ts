import { describe, expect, it } from "vitest"
import { AnalyticsService, PRIMARY_SCOPE } from "./analytics-service"
import { DATABASE_BOOTSTRAP_SQL } from "./db-schema"
import { HistoryService } from "./history-service"
import { InsightsService } from "./insights-service"
import { resetDatabase } from "./test-postgres"
import { UrlService } from "./url-service"

describe("database, analytics and concurrency regressions", () => {
  it("applies upper date bounds in InsightsService, purges bio_password_attempts, finds deleted history and guards renameProject/bulkEdit", async () => {
    const pool = await resetDatabase()
    const urls = new UrlService({ pool })
    const analytics = new AnalyticsService({ pool, secret: "test" })
    const insights = new InsightsService({ pool })
    const history = new HistoryService({ pool })

    const link = await urls.createShortUrl("https://example.com/a", "alpha")
    const sun = new Date("2026-06-07T12:00:00Z")
    const mon = new Date("2026-06-08T04:00:00Z")
    const ua =
      "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0"
    await analytics.recordClick({
      urlId: link.id,
      aliasId: PRIMARY_SCOPE,
      ip: "1.1.1.1",
      userAgent: ua,
      country: "IT",
      at: sun,
    })
    await analytics.recordClick({
      urlId: link.id,
      aliasId: PRIMARY_SCOPE,
      ip: "2.2.2.2",
      userAgent: ua,
      country: "DE",
      at: mon,
    })
    const weekly = await insights.getOverview({ days: 7, at: sun })
    expect(weekly.totals.clicks).toBe(1)
    expect(weekly.countries).toEqual([{ value: "IT", clicks: 1 }])

    await pool.query(
      `INSERT INTO bio_pages (is_root, display_name, project) VALUES (TRUE, 'Owner', 'Shared')`
    )
    const {
      rows: [{ id: pageId }],
    } = await pool.query<{ id: number }>("SELECT id FROM bio_pages LIMIT 1")
    await pool.query(
      `INSERT INTO bio_password_attempts (page_id, visitor, window_start, attempts)
       VALUES ($1, 'v1', '2026-06-01T00:00:00Z', 0)`,
      [pageId]
    )
    await analytics.purgeExpiredDedup({ at: new Date("2026-06-10T00:00:00Z") })
    const remaining = await pool.query("SELECT * FROM bio_password_attempts")
    expect(remaining.rows).toHaveLength(0)

    expect(await urls.renameProject("Shared", "Other", true, false)).toBe(
      "forbidden"
    )

    const bulk = await urls.bulkEdit({
      codes: ["alpha", "does-not-exist"],
      remove: true,
    })
    expect(bulk.changed).toBe(1)
    expect(bulk.deletedCodes).toEqual(["alpha"])

    const deletedHistory = await history.list({ shortCode: "alpha" })
    expect(deletedHistory.some((c) => c.kind === "deleted")).toBe(true)

    // Reusing the code of a deleted link must not show the deleted link's history.
    await urls.createShortUrl("https://example.com/a-new", "alpha")
    expect(await history.list({ shortCode: "alpha" })).toEqual([])

    // Renaming a live link and reusing its old code must not leak the old
    // link's history onto the new link.
    const first = await urls.createShortUrl("https://example.com/1", "promo")
    await urls.updateUrl("promo", "https://example.com/1b")
    await urls.editUrl(first.id, {
      shortCode: "old-promo",
      removeCodes: ["promo"],
    })
    await urls.createShortUrl("https://example.com/2", "promo")
    const reusedHistory = await history.list({ shortCode: "promo" })
    expect(reusedHistory).toEqual([])

    // Merging a link with conversions sums them onto the target; merging a
    // link with printed QR codes is refused with a clear message.
    const keep = await urls.createShortUrl("https://example.com/same", "keep")
    const absorbed = await urls.createShortUrl(
      "https://example.com/same",
      "abs"
    )
    await pool.query(
      `INSERT INTO link_conversions (url_id, variant, event, bucket_date, total)
       VALUES ($1, '', 'signup', '2026-06-07', 2), ($2, '', 'signup', '2026-06-07', 3)`,
      [keep.id, absorbed.id]
    )
    await urls.addAlias(keep.id, "abs")
    const conv = await pool.query<{ total: number }>(
      "SELECT total FROM link_conversions WHERE url_id = $1 AND event = 'signup'",
      [keep.id]
    )
    expect(conv.rows).toEqual([{ total: 5 }])

    const withQr = await urls.createShortUrl("https://example.com/same", "qrl")
    await pool.query(
      "INSERT INTO qr_codes (url_id, key, label) VALUES ($1, 'poster', 'Poster')",
      [withQr.id]
    )
    await expect(urls.addAlias(keep.id, "qrl")).rejects.toThrow(/QR codes/i)
  })

  it("runs DATABASE_BOOTSTRAP_SQL idempotently on a non-public search_path", async () => {
    const pool = await resetDatabase()
    const client = await pool.connect()
    try {
      await client.query("DROP SCHEMA public CASCADE")
      await client.query("CREATE SCHEMA IF NOT EXISTS app")
      await client.query("SET search_path TO app")
      await client.query(DATABASE_BOOTSTRAP_SQL)
      await client.query(DATABASE_BOOTSTRAP_SQL)
    } finally {
      await client.query("CREATE SCHEMA IF NOT EXISTS public")
      await client.query("RESET search_path")
      client.release()
    }
  })
})
