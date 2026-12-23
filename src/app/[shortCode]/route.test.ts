import { beforeEach, describe, expect, it, vi } from "vitest"
import {
  AnalyticsService,
  BIO_SCOPE,
  LINK_SCOPE,
  PRIMARY_SCOPE,
} from "@/lib/analytics-service"
import { hashPassword } from "@/lib/password"
import { PASSWORD_ATTEMPTS } from "@/lib/password-gate"
import { resetDatabase, storedClicks } from "@/lib/test-postgres"
import { UrlService } from "@/lib/url-service"
import { GET, HEAD, POST } from "./route"

const {
  after,
  lookup,
  countClick,
  record,
  consumeLimitedClick,
  checkPassword,
  hashVisitor,
  bioPages,
  revalidate,
} = vi.hoisted(() => ({
  bioPages: vi.fn(),
  revalidate: vi.fn(),
  consumeLimitedClick: vi.fn(),
  checkPassword: vi.fn(),
  hashVisitor: vi.fn(),
  after: vi.fn(),
  lookup: vi.fn(),
  countClick: vi.fn(),
  record: vi.fn(),
}))
vi.mock("next/server", () => ({ after }))
vi.mock("@/lib/url-cache", () => ({
  resolveClickTargetCached: lookup,
  revalidateUrlCodes: revalidate,
}))
vi.mock("@/lib/bio-cache", () => ({ getBioPagesCached: bioPages }))
vi.mock("@/lib/url-service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/url-service")>()),
  urlService: { countClick, consumeLimitedClick, checkPassword },
}))
vi.mock("@/lib/analytics-service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/analytics-service")>()),
  analyticsService: { recordClickSafely: record, hashVisitor },
}))

function redirect(shortCode: string, method = "GET", query = "") {
  return (method === "HEAD" ? HEAD : GET)(
    new Request(`https://example.org/${shortCode}${query}`, { method }),
    { params: Promise.resolve({ shortCode }) }
  )
}
beforeEach(() => {
  vi.resetAllMocks()
  hashVisitor.mockReturnValue("visitor")
  bioPages.mockResolvedValue([{ slug: null }, { slug: "cv" }])
})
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
      source: null,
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
    expect.objectContaining({ urlId: 43, aliasId: 7, source: "bio" })
  )
  expect(revalidate).not.toHaveBeenCalled()

  countClick.mockResolvedValueOnce(null)
  await redirect("deleted", "GET", "?src=bio")
  await after.mock.calls[1][0]()
  expect(record).toHaveBeenCalledTimes(1)
  expect(revalidate).toHaveBeenCalledExactlyOnceWith(["deleted"])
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
        source: null,
      })
    )
    // The link may well exist: an error says nothing about it.
    expect(revalidate).not.toHaveBeenCalled()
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
  const stats = await storedClicks(pool, url.id)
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

it("answers missing short URLs with the 404 page at the same address, and HEAD without a body", async () => {
  lookup.mockResolvedValue(null)
  const response = await redirect("unknown")
  expect(response.status).toBe(404)
  expect(response.headers.get("location")).toBeNull()
  expect(await response.text()).toContain("This address leads nowhere")
  const head = await redirect("unknown", "HEAD")
  expect(head.status).toBe(404)
  expect(await head.text()).toBe("")
  expect(after).not.toHaveBeenCalled()
})

it("writes the 404 page in the language of the visitor", async () => {
  lookup.mockResolvedValue(null)
  const response = await GET(
    new Request("https://vigab.cc/unknown", {
      headers: { "accept-language": "it-IT,it;q=0.9,en;q=0.8" },
    }),
    { params: Promise.resolve({ shortCode: "unknown" }) }
  )
  const html = await response.text()
  expect(html).toContain('<html lang="it">')
  expect(html).toContain("Questo indirizzo non porta da nessuna parte")
})

it("opens a bio page at its own code, after short links", async () => {
  lookup.mockResolvedValue(null)
  const response = await redirect("cv", "GET", "?lang=en")
  expect(response.headers.get("location")).toBe("/p/cv?lang=en")
  expect((await redirect("CV")).status).toBe(404)

  lookup.mockResolvedValue({
    urlId: 1,
    aliasId: null,
    originalUrl: "https://example.org",
  })
  expect((await redirect("cv")).headers.get("location")).toBe(
    "https://example.org/"
  )
})

describe("query string and preview", () => {
  const originalUrl = "https://example.org/p?a=1%202&utm_source=old#top"
  const plain = { urlId: 42, aliasId: null, originalUrl }

  it("forwards parameters, replaces duplicates and drops only our src", async () => {
    lookup.mockResolvedValue(plain)
    const go = async (query: string) =>
      (await redirect("code", "GET", query)).headers.get("location")
    expect(await go("?src=qr")).toBe(originalUrl)
    expect(await go("?src=bio&ref=x&ref=y")).toBe(
      "https://example.org/p?a=1%202&utm_source=old&ref=x&ref=y#top"
    )
    expect(await go("?utm_source=cv")).toBe(
      "https://example.org/p?a=1+2&utm_source=cv#top"
    )
    expect(await go("?src=other")).toContain("src=other")
    countClick.mockResolvedValue(plain)
    await after.mock.calls[0][0]()
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({ source: "qr" })
    )
  })

  it.each(["code+", "code%2B"])(
    "previews %s without counting",
    async (code) => {
      lookup.mockResolvedValue({
        ...plain,
        originalUrl: 'https://example.org/?q="><script>',
      })
      const page = await redirect(code)
      const html = await page.text()
      expect(page.status).toBe(200)
      expect(lookup).toHaveBeenCalledWith("code")
      expect(html).toContain("example.org")
      expect(html).toContain('href="/code"')
      expect(html).not.toContain("<script>")
      expect(after).not.toHaveBeenCalled()
    }
  )

  it("does not reveal a protected, limited or offline destination", async () => {
    const access = {
      activeFrom: null,
      expiresAt: null,
      fallbackUrl: null,
      limited: false,
      protected: false,
    }
    for (const rule of [
      { limited: true },
      { protected: true },
      { expiresAt: "2020-01-01T00:00:00Z" },
    ]) {
      lookup.mockResolvedValue({ ...plain, access: { ...access, ...rule } })
      expect(await (await redirect("code+")).text()).not.toContain(
        "example.org"
      )
    }
  })
})

describe("restricted links", () => {
  const access = {
    activeFrom: null,
    expiresAt: null,
    fallbackUrl: null,
    limited: false,
    protected: false,
  }
  const target = (rules: object) =>
    lookup.mockResolvedValue({
      urlId: 42,
      aliasId: null,
      originalUrl: "https://example.org/secret",
      access: { ...access, ...rules },
    })
  const browser = { "user-agent": "Mozilla/5.0 Firefox/130.0" }
  const call = (method: string, headers: object = browser, body?: string) =>
    (method === "POST" ? POST : GET)(
      new Request("https://example.org/code", {
        method,
        headers: {
          ...headers,
          ...(body !== undefined && {
            "content-type": "application/x-www-form-urlencoded",
          }),
        },
        body,
      }),
      { params: Promise.resolve({ shortCode: "code" }) }
    )

  it("checks the dates on every request, not only when caching", async () => {
    vi.useFakeTimers({ now: new Date("2026-05-10T12:00:00Z") })
    try {
      target({
        activeFrom: "2026-05-10T12:10:00Z",
        expiresAt: "2026-05-10T13:00:00Z",
        fallbackUrl: "https://fallback.example/",
      })
      const location = async () => (await call("GET")).headers.get("location")
      expect(await location()).toBe("https://fallback.example/")
      vi.setSystemTime(new Date("2026-05-10T12:10:00Z"))
      expect(await location()).toBe("https://example.org/secret")
      vi.setSystemTime(new Date("2026-05-10T13:00:00Z"))
      expect(await location()).toBe("https://fallback.example/")
      expect(after).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it("answers 404 without a fallback and never counts a click", async () => {
    target({ expiresAt: "2020-01-01T00:00:00Z" })
    expect((await call("GET")).status).toBe(404)
    expect((await call("HEAD")).status).toBe(404)
    expect(after).not.toHaveBeenCalled()
  })

  it("takes a click before redirecting and stops at the limit", async () => {
    target({ limited: true })
    consumeLimitedClick.mockResolvedValueOnce(true).mockResolvedValueOnce(false)
    expect((await call("GET")).headers.get("location")).toBe(
      "https://example.org/secret"
    )
    expect((await call("GET")).status).toBe(404)
    expect(after).toHaveBeenCalledTimes(1)
  })

  it("does not spend a limited click on crawlers, prefetches or HEAD", async () => {
    target({ limited: true })
    for (const response of [
      await call("GET", { "user-agent": "WhatsApp/2.0" }),
      await call("GET", { ...browser, "sec-purpose": "prefetch" }),
      await call("HEAD"),
    ]) {
      expect(response.headers.get("location")).toBeNull()
      expect(await response.text()).not.toContain("secret")
    }
    expect(consumeLimitedClick).not.toHaveBeenCalled()

    consumeLimitedClick.mockResolvedValueOnce(true)
    const pressed = await call("POST", { "user-agent": "Telegram-Android" }, "")
    expect(pressed.status).toBe(303)
  })

  it("asks for the password without leaking the destination", async () => {
    target({ protected: true, limited: true })
    for (const method of ["GET", "HEAD"]) {
      const page = await call(method)
      expect(page.headers.get("location")).toBeNull()
      expect(await page.text()).not.toContain("example.org")
    }

    checkPassword.mockResolvedValueOnce("wrong")
    expect((await call("POST", browser, "password=no")).status).toBe(403)
    checkPassword.mockResolvedValueOnce("limited")
    expect((await call("POST", browser, "password=no")).status).toBe(429)
    expect(consumeLimitedClick).not.toHaveBeenCalled()

    checkPassword.mockResolvedValueOnce("ok")
    consumeLimitedClick.mockResolvedValueOnce(true)
    const opened = await call("POST", browser, "password=yes")
    expect(opened.status).toBe(303)
    expect(opened.headers.get("location")).toBe("https://example.org/secret")
    expect(checkPassword).toHaveBeenLastCalledWith(42, "yes", "visitor")
    expect(after).toHaveBeenCalledTimes(1)
  })

  it.each(["pässwörd→🔑 +&=%", "→".repeat(128)])(
    "reads the password %s from a form without a declared length",
    async (password) => {
      target({ protected: true })
      checkPassword.mockResolvedValueOnce("ok")
      const form = new URLSearchParams({ password }).toString()
      expect((await call("POST", browser, form)).status).toBe(303)
      expect(checkPassword).toHaveBeenLastCalledWith(42, password, "visitor")
    }
  )

  it("still opens an older link with a 4-character password", async () => {
    const pool = await resetDatabase()
    const urls = new UrlService({ pool })
    await pool.query(
      `INSERT INTO urls (short_code, original_url, password_hash)
       VALUES ('code', 'https://example.org/secret', $1)`,
      [await hashPassword("4821")]
    )
    await urls.patchUrl("code", { max_clicks: 5 })
    lookup.mockResolvedValue(await urls.resolveClickTarget("code"))
    checkPassword.mockImplementation(urls.checkPassword.bind(urls))
    consumeLimitedClick.mockResolvedValue(true)

    expect((await call("POST", browser, "password=4822")).status).toBe(403)
    const opened = await call("POST", browser, "password=4821")
    expect(opened.status).toBe(303)
    expect(opened.headers.get("location")).toBe("https://example.org/secret")
  })

  it("stops reading a password form that is too big", async () => {
    target({ protected: true })
    const chunk = new TextEncoder().encode("password=".padEnd(1024, "a"))
    const cancel = vi.fn()
    let sent = 0
    const request = new Request("https://example.org/code", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new ReadableStream({
        pull(controller) {
          if (sent >= 1024 * 1024) return controller.close()
          sent += chunk.byteLength
          controller.enqueue(chunk)
        },
        cancel,
      }),
      duplex: "half",
    } as RequestInit)
    expect(request.headers.get("content-length")).toBeNull()
    const page = await POST(request, {
      params: Promise.resolve({ shortCode: "code" }),
    })
    expect(page.status).toBe(403)
    expect(await page.text()).toContain("Wrong password")
    // The stream may prepare one more chunk than was read.
    expect(sent).toBeLessThanOrEqual(6 * 1024)
    expect(cancel).toHaveBeenCalledTimes(1)
    expect(checkPassword).not.toHaveBeenCalled()
  })

  it("limits password attempts whatever the client writes in X-Forwarded-For", async () => {
    vi.stubEnv("VERCEL", "")
    try {
      const pool = await resetDatabase()
      const urls = new UrlService({ pool })
      const analytics = new AnalyticsService({ pool, secret: "test-secret" })
      await urls.createShortUrl(
        "https://example.org/secret",
        "code",
        [],
        [],
        false,
        { password: "right" }
      )
      lookup.mockResolvedValue(await urls.resolveClickTarget("code"))
      checkPassword.mockImplementation(urls.checkPassword.bind(urls))
      hashVisitor.mockImplementation(analytics.hashVisitor.bind(analytics))
      const attempt = async (forwarded: string, password: string) =>
        (
          await call(
            "POST",
            { ...browser, "x-forwarded-for": forwarded },
            `password=${password}`
          )
        ).status

      const statuses: number[] = []
      for (let i = 0; i <= PASSWORD_ATTEMPTS.perVisitor; i++)
        statuses.push(await attempt(`10.0.0.${i}, 203.0.113.9`, "wrong"))
      expect(statuses).toEqual([403, 403, 403, 403, 403, 429])
      expect(await attempt("203.0.113.10", "right")).toBe(303)
    } finally {
      vi.unstubAllEnvs()
    }
  })
})
