import { beforeEach, expect, it, vi } from "vitest"
import {
  AnalyticsService,
  BIO_SCOPE,
  LINK_SCOPE,
  PRIMARY_SCOPE,
} from "@/lib/analytics-service"
import { resetDatabase } from "@/lib/test-postgres"
import { UrlService } from "@/lib/url-service"
import { GET, HEAD } from "./route"

const { after, lookup, countClick, record } = vi.hoisted(() => ({
  after: vi.fn(),
  lookup: vi.fn(),
  countClick: vi.fn(),
  record: vi.fn(),
}))
vi.mock("next/server", () => ({ after }))
vi.mock("@/lib/url-cache", () => ({ resolveClickTargetCached: lookup }))
vi.mock("@/lib/url-service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/url-service")>()),
  urlService: { countClick },
}))
vi.mock("@/lib/analytics-service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/analytics-service")>()),
  analyticsService: { recordClickSafely: record },
}))

function redirect(shortCode: string, method = "GET", query = "") {
  return (method === "HEAD" ? HEAD : GET)(
    new Request(`https://example.org/${shortCode}${query}`, { method }),
    { params: Promise.resolve({ shortCode }) }
  )
}
beforeEach(() => vi.resetAllMocks())
it.each([null, 12])("defers writes for alias ID %s", async (aliasId) => {
  const originalUrl = "https://example.org/path?x=1#test"
  const target = { urlId: 42, aliasId, originalUrl }
  lookup.mockResolvedValueOnce(target)
  countClick.mockImplementationOnce(async (_code, t) => t)
  const response = await redirect("valid")
  expect(response.status).toBe(307)
  expect(response.headers.get("location")).toBe(originalUrl)
  expect(response.headers.get("cache-control")).toContain("no-store")
  expect(countClick).not.toHaveBeenCalled()
  await after.mock.calls[0][0]()
  expect(countClick).toHaveBeenCalledWith("valid", target)
  expect(record).toHaveBeenCalledWith(
    expect.objectContaining({
      urlId: 42,
      aliasId: aliasId ?? 0,
      fromBio: false,
    })
  )
})
it("records analytics for the route actually credited, or none if it vanished", async () => {
  const originalUrl = "https://example.org"
  lookup.mockResolvedValue({ urlId: 42, aliasId: null, originalUrl })

  countClick.mockResolvedValueOnce({ urlId: 43, aliasId: 7, originalUrl })
  await redirect("moved", "GET", "?src=bio")
  await after.mock.calls[0][0]()
  expect(record).toHaveBeenCalledWith(
    expect.objectContaining({ urlId: 43, aliasId: 7, fromBio: true })
  )

  countClick.mockResolvedValueOnce(null)
  await redirect("deleted", "GET", "?src=bio")
  await after.mock.calls[1][0]()
  expect(record).toHaveBeenCalledTimes(1)
})
it("does not count HEAD, invalid codes, misses or unsafe destinations", async () => {
  expect((await redirect("wp-login.php")).status).toBe(404)
  expect(lookup).not.toHaveBeenCalled()
  lookup
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce({ originalUrl: "ftp://example.org" })
    .mockResolvedValueOnce({ originalUrl: "https://example.org" })
  expect((await redirect("unknown")).status).toBe(404)
  expect((await redirect("unsafe")).status).toBe(404)
  expect((await redirect("valid", "HEAD", "?src=bio")).status).toBe(307)
  expect(after).not.toHaveBeenCalled()
})

it("keeps route and link analytics without bio attribution if the click counter fails", async () => {
  lookup.mockResolvedValueOnce({
    urlId: 42,
    aliasId: null,
    originalUrl: "https://example.org",
  })
  countClick.mockRejectedValueOnce(new Error("Counter failed"))
  const log = vi.spyOn(console, "error").mockImplementation(() => {})
  try {
    await redirect("valid", "GET", "?src=bio")
    await after.mock.calls[0][0]()
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({
        urlId: 42,
        aliasId: PRIMARY_SCOPE,
        fromBio: false,
      })
    )
  } finally {
    log.mockRestore()
  }
})

it("counts a bio redirect once on the URL and alias and once per analytics scope", async () => {
  const pool = await resetDatabase()
  const urls = new UrlService({ pool })
  const analytics = new AnalyticsService({ pool, secret: "test-secret" })
  const originalUrl = "https://example.org/path?keep=1#test"
  const url = await urls.createShortUrl(originalUrl, "valid", ["my-alias"])
  const target = await urls.resolveClickTarget("my-alias")
  if (!target?.aliasId) throw new Error("Missing test alias")
  lookup.mockResolvedValue(target)
  countClick.mockImplementation(urls.countClick.bind(urls))
  record.mockImplementation(analytics.recordClick.bind(analytics))

  const response = await redirect("my-alias", "GET", "?src=bio")
  expect(response.status).toBe(307)
  expect(response.headers.get("location")).toBe(originalUrl)
  await after.mock.calls[0][0]()

  const bioVisit = await analytics.getAnalytics("valid")
  const clicks = (scope: number) =>
    bioVisit?.scopes.find(({ aliasId }) => aliasId === scope)?.totalClicks
  for (const scope of [target.aliasId, LINK_SCOPE, BIO_SCOPE])
    expect(clicks(scope)).toBe(1)

  await redirect("my-alias")
  await after.mock.calls[1][0]()
  expect((await redirect("my-alias", "HEAD", "?src=bio")).status).toBe(307)
  expect(after).toHaveBeenCalledTimes(2)
  expect(countClick).toHaveBeenCalledTimes(2)
  expect(record).toHaveBeenCalledTimes(2)
  const stats = await urls.getAliasStats(url.id)
  expect(stats.urlClickCount).toBe(2)
  expect(stats.aliases[0].click_count).toBe(2)
  const analyticsAfter = await analytics.getAnalytics("valid")
  expect(
    analyticsAfter?.scopes.find(({ aliasId }) => aliasId === BIO_SCOPE)
      ?.totalClicks
  ).toBe(1)
  expect(
    analyticsAfter?.scopes.find(({ aliasId }) => aliasId === LINK_SCOPE)
      ?.totalClicks
  ).toBe(2)
})
