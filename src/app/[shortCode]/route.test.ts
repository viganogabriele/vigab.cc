import { beforeEach, expect, it, vi } from "vitest"
import { GET, HEAD } from "./route"

const { after, lookup, countClick, record } = vi.hoisted(() => ({
  after: vi.fn(),
  lookup: vi.fn(),
  countClick: vi.fn(),
  record: vi.fn(),
}))
vi.mock("next/server", () => ({ after }))
vi.mock("@/lib/url-cache", () => ({ resolveClickTargetCached: lookup }))
vi.mock("@/lib/url-service", () => ({
  urlService: { countClick },
}))
vi.mock("@/lib/analytics-service", () => ({
  analyticsService: { recordClickSafely: record },
  PRIMARY_SCOPE: 0,
}))

function redirect(shortCode: string, method = "GET") {
  return (method === "HEAD" ? HEAD : GET)(
    new Request(`https://example.org/${shortCode}`, { method }),
    { params: Promise.resolve({ shortCode }) }
  )
}
beforeEach(() => vi.clearAllMocks())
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
    expect.objectContaining({ urlId: 42, aliasId: aliasId ?? 0 })
  )
})
it("records analytics for the route actually credited, or none if it vanished", async () => {
  const originalUrl = "https://example.org"
  lookup.mockResolvedValue({ urlId: 42, aliasId: null, originalUrl })

  countClick.mockResolvedValueOnce({ urlId: 42, aliasId: 7, originalUrl })
  await redirect("moved")
  await after.mock.calls[0][0]()
  expect(record).toHaveBeenCalledWith(
    expect.objectContaining({ urlId: 42, aliasId: 7 })
  )

  countClick.mockResolvedValueOnce(null)
  await redirect("deleted")
  await after.mock.calls[1][0]()
  expect(record).toHaveBeenCalledTimes(1)
  lookup.mockReset()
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
  expect((await redirect("valid", "HEAD")).status).toBe(307)
  expect(after).not.toHaveBeenCalled()
})
