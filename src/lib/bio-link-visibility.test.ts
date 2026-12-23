import { expect, it } from "vitest"
import { BioService } from "./bio-service"
import { selectVisibleBlocks } from "./bio-visibility"
import { resetDatabase } from "./test-postgres"
import { UrlService } from "./url-service"

it("hides a card while its link is offline, the same way in SQL and in code", async () => {
  const pool = await resetDatabase()
  const bio = new BioService({ pool })
  const urls = new UrlService({ pool })
  await bio.upsertBioPage({ display_name: "A", is_published: true })
  const past = "now() - interval '1 hour'"
  const next = "now() + interval '1 hour'"
  const windows = [
    // from, until, fallback, whether a card that is only this link shows
    ["NULL", "NULL", false, true],
    [past, next, false, true],
    ["NULL", past, false, false],
    [next, "NULL", false, false],
    ["NULL", past, true, true],
  ] as const
  const expected = new Map<string, boolean>()
  for (const [index, [from, until, fallback, shows]] of windows.entries())
    for (const type of ["link", "social", "qr", "countdown"] as const) {
      const code = `${type}-${index}`
      const { rows } = await pool.query(
        `INSERT INTO urls (original_url, short_code, active_from, expires_at, fallback_url)
         VALUES ('https://example.org', $1, ${from}, ${until}, $2) RETURNING id`,
        [code, fallback ? "https://example.org/later" : null]
      )
      const block = { title: code, url_id: Number(rows[0].id) }
      await bio.createBlock(
        type === "countdown"
          ? { block_type: type, event_at: "2030-01-01T00:00:00Z", ...block }
          : { block_type: type, ...block }
      )
      // A countdown has something to say without its link.
      expected.set(code, shows || type === "countdown")
    }

  const page = await bio.getBioPage(null, true)
  // The cache stores JSON, so dates come back as text.
  const blocks = JSON.parse(JSON.stringify(page?.blocks))
  const visible = new Set(
    selectVisibleBlocks<{ title: string } & (typeof blocks)[number]>(
      blocks,
      new Date()
    ).map((block) => block.title)
  )
  const listed = await urls.getAllUrls({ page: 1, limit: 100 })
  for (const [code, shows] of expected) {
    expect([code, visible.has(code)]).toEqual([code, shows])
    const url = listed.urls.find((url) => url.short_code === code)
    expect([code, url?.bio]).toEqual([code, [{ page: null, visible: shows }]])
  }

  // The dates of a link are only for deciding, never part of the API.
  const draft = await bio.getBioPage(null, false)
  expect(draft?.blocks.some((block) => "link_window" in block)).toBe(false)
})
