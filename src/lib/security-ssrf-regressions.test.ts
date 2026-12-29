import { NextRequest } from "next/server"
import { afterEach, describe, expect, it, vi } from "vitest"
import { env } from "@/env"
import { ownHosts } from "./domains"
import { feedItems, feedLinkOf } from "./feed"
import { checkLink, checkLinks } from "./link-checker"
import { BlockedUrlError, safeFetch } from "./safe-fetch"

const authMocks = vi.hoisted(() => ({
  authenticated: true,
  sessionLoggedIn: true,
  oidcConfigured: true,
}))

vi.mock("@/lib/auth", async (actual) => {
  const real = await actual<typeof import("@/lib/auth")>()
  return {
    ...real,
    getAuthContext: async () =>
      authMocks.authenticated
        ? {
            authenticated: true as const,
            role: "admin" as const,
            roles: ["admin"] as const,
            userInfo: { sub: "1", name: "Test", email: "a@b.test" },
          }
        : { authenticated: false as const, reason: "unauthenticated" as const },
    isOIDCConfigured: () => authMocks.oidcConfigured,
    getOIDCConfig: () => ({
      url: "https://idp.example.test",
      audience: "https://idp.example.test",
      clientId: "cid",
      scope: "openid",
      redirectUri: `https://${env.DOMAIN}/auth/openiddict`,
      postLogoutRedirectUri: `https://${env.DOMAIN}`,
      responseType: "code" as const,
      grantType: "authorization_code" as const,
      postLoginRoute: `https://${env.DOMAIN}/admin`,
      codeChallengeMethod: "S256" as const,
    }),
    getSession: async () => ({
      isLoggedIn: authMocks.sessionLoggedIn,
      userInfo: { sub: "1", name: "Test", email: "a@b.test" },
      role: "admin",
      roles: ["admin"],
      save: vi.fn(async () => {}),
    }),
  }
})

const envRecord = env as unknown as Record<string, string | undefined>
const originalDomain = envRecord.DOMAIN
const originalExtra = envRecord.EXTRA_DOMAINS

afterEach(() => {
  envRecord.DOMAIN = originalDomain
  envRecord.EXTRA_DOMAINS = originalExtra
  authMocks.authenticated = true
  authMocks.sessionLoggedIn = true
  authMocks.oidcConfigured = true
})

describe("security, SSRF, body limits, auth and feed regressions", () => {
  it("normalizes ownHosts with EXTRA_DOMAINS, www., ports and punycode IDN", () => {
    envRecord.DOMAIN = "www.例え.テスト:443"
    envRecord.EXTRA_DOMAINS = "go.example.com:8080, WWW.Sub.Example.org."
    const hosts = ownHosts()
    expect(hosts).toContain("xn--r8jz45g.xn--zckzah")
    expect(hosts).toContain("www.xn--r8jz45g.xn--zckzah")
    expect(hosts).toContain("go.example.com")
    expect(hosts).toContain("www.go.example.com")
    expect(hosts).toContain("sub.example.org")
    expect(hosts).toContain("www.sub.example.org")
  })

  it("normalizes blockedHosts case/trailing-dot while keeping IPv6 checks intact", async () => {
    await expect(
      safeFetch("https://Example.COM./path", {
        blockedHosts: ["example.com"],
        timeoutMs: 1000,
      })
    ).rejects.toBeInstanceOf(BlockedUrlError)

    await expect(
      safeFetch("https://xn--r8jz45g.xn--zckzah/path", {
        blockedHosts: ["例え.テスト"],
        timeoutMs: 1000,
      })
    ).rejects.toBeInstanceOf(BlockedUrlError)

    await expect(
      safeFetch("http://[::1]/", { timeoutMs: 1000 })
    ).rejects.toBeInstanceOf(BlockedUrlError)
  })

  it("parses RSS 1.0, mixed-case/self-closing tags, comments, inline CDATA, MIME params and escaped < >", () => {
    const rss1 = `<?xml version="1.0"?>
      <rdf:RDF>
        <channel>
          <title>Channel Title</title>
          <link>https://example.com/</link>
          <items><rdf:Seq><rdf:li resource="https://example.com/post-1"/></rdf:Seq></items>
        </channel>
        <item>
          <title>1 &lt; 2 and 3 &gt; 1</title>
          <link>https://example.com/post-1</link>
          <pubdate>2026-05-01T10:00:00Z</pubdate>
        </item>
      </rdf:RDF>`
    expect(feedItems(rss1, "https://example.com/", 5)).toEqual([
      {
        title: "1 < 2 and 3 > 1",
        url: "https://example.com/post-1",
        published: "2026-05-01T10:00:00.000Z",
      },
    ])

    const atom = `<feed>
      <entry>
        <title/>
        <title>Hello &lt;!-- editor note --&gt;world</title>
        <link REL="ALTERNATE" href="https://example.com/a"/>
      </entry>
      <entry>
        <title>Foo <![CDATA[bar]]></title>
        <link href="https://example.com/b"/>
      </entry>
    </feed>`
    expect(feedItems(atom, "https://example.com/", 5)).toEqual([
      { title: "Hello world", url: "https://example.com/a", published: null },
      { title: "Foo bar", url: "https://example.com/b", published: null },
    ])

    expect(
      feedLinkOf(
        '<link rel="alternate" type="application/rss+xml; charset=utf-8" href="/feed.xml">',
        "https://example.com/blog"
      )
    ).toBe("https://example.com/feed.xml")
  })

  it("marks budget-limited link checks inconclusive instead of saving false failures or false recoveries", async () => {
    vi.useFakeTimers()
    try {
      const slowHead = checkLink(
        "https://example.org/",
        (_, options = {}) =>
          new Promise((_, reject) => {
            setTimeout(
              () => reject(new DOMException("Aborted", "AbortError")),
              options.timeoutMs ?? 0
            )
          }),
        1000
      )
      await vi.runAllTimersAsync()
      expect(await slowHead).toEqual({
        status: null,
        error: null,
        inconclusive: true,
      })

      const head405NoBudget = checkLink(
        "https://example.org/",
        async (_, options = {}) => {
          if (options.method === "HEAD") {
            vi.advanceTimersByTime(600)
            return { status: 405, url: "", headers: {}, body: Buffer.of() }
          }
          return { status: 404, url: "", headers: {}, body: Buffer.of() }
        },
        500
      )
      expect(await head405NoBudget).toEqual({
        status: null,
        error: null,
        inconclusive: true,
      })

      // Real-clock jitter: HEAD rejects slightly after 8,000 ms; GET still gets
      // its full 4,000 ms retry timeout and reports "Timed out" (not inconclusive).
      const hanging = checkLink(
        "https://hanging.example.org/",
        (_, opts = {}) =>
          new Promise((_, reject) => {
            const delay =
              opts.method === "HEAD"
                ? (opts.timeoutMs ?? 8000) + 15
                : (opts.timeoutMs ?? 4000) + 15
            setTimeout(
              () => reject(new DOMException("Aborted", "AbortError")),
              delay
            )
          })
      )
      await vi.runAllTimersAsync()
      expect(await hanging).toEqual({ status: null, error: "Timed out" })

      // 30 hanging links + 40 healthy links under default checkLink do not stall checkLinks.
      const rows = [
        ...Array.from({ length: 30 }, (_, i) => ({
          id: i + 1,
          original_url: `https://hang-${i}.example.org/`,
        })),
        ...Array.from({ length: 40 }, (_, i) => ({
          id: i + 31,
          original_url: `https://ok-${i}.example.org/`,
        })),
      ]
      const fakePool = {
        query: vi.fn(async (sql: string) => {
          if (sql.includes("FROM urls")) return { rows }
          return { rows: [{ was: 0, now: 0, codes: ["x"] }] }
        }),
      }
      const batchPromise = checkLinks({
        pool: fakePool as never,
        budgetMs: 35_000,
        fetcher: (url, opts = {}) =>
          new Promise((resolve, reject) => {
            if (url.includes("hang-")) {
              setTimeout(
                () => reject(new DOMException("Aborted", "AbortError")),
                (opts.timeoutMs ?? 8000) + 15
              )
            } else {
              setTimeout(
                () =>
                  resolve({
                    status: 200,
                    url,
                    headers: {},
                    body: Buffer.of(),
                  }),
                20
              )
            }
          }),
      })
      await vi.runAllTimersAsync()
      expect(await batchPromise).toEqual({
        checked: 70,
        failed: 30,
        remaining: 0,
      })
    } finally {
      vi.useRealTimers()
    }
  })

  it("enforces per-route API body limits, handles uppercase JSON Content-Type and catches stream errors", async () => {
    const { POST } = await import("@/app/api/[...ts-rest]/route")

    const oversizedText = new NextRequest("https://vigab.cc/api/urls", {
      method: "POST",
      headers: {
        "content-type": "text/plain",
        "sec-fetch-site": "same-origin",
      },
      body: "x".repeat(600 * 1024),
    })
    expect((await POST(oversizedText)).status).toBe(413)

    const oversizedImport = new NextRequest(
      "https://vigab.cc/api/import/links",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "sec-fetch-site": "same-origin",
        },
        body: JSON.stringify({ csv: "a".repeat(6 * 1024 * 1024) }),
      }
    )
    expect((await POST(oversizedImport)).status).toBe(413)

    // Mixed-case Application/JSON works end-to-end and >2 MiB valid Unicode CSV
    // import passes the 6 MiB byte cap instead of returning 413.
    const unicodeNote = "あ".repeat(1800)
    const largeCsv = `notes\n${Array.from({ length: 450 }, () => unicodeNote).join("\n")}`
    const largeCsvBody = JSON.stringify({ csv: largeCsv })
    expect(Buffer.byteLength(largeCsvBody)).toBeGreaterThan(2 * 1024 * 1024)
    const largeCsvRes = await POST(
      new NextRequest("https://vigab.cc/api/import/links", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "sec-fetch-site": "same-origin",
        },
        body: largeCsvBody,
      })
    )
    expect(largeCsvRes.status).toBe(400)

    const validUpperJson = new NextRequest(
      "https://vigab.cc/api/import/links",
      {
        method: "POST",
        headers: {
          "content-type": "Application/JSON",
          "sec-fetch-site": "same-origin",
        },
        body: JSON.stringify({ csv: "url\n" }),
      }
    )
    expect((await POST(validUpperJson)).status).toBe(200)

    // >2 MiB bio document passes the 12 MiB byte cap (fails later on validation, not 413).
    const { PUT } = await import("@/app/api/[...ts-rest]/route")
    const largeBioDoc = JSON.stringify({
      revision: null,
      page: { display_name: "A" },
      blocks: Array.from({ length: 60 }, () => ({
        id: null,
        fields: {
          block_type: "faq",
          extra: {
            items: Array.from({ length: 40 }, () => ({
              title: "Q",
              text: "x".repeat(1000),
            })),
          },
        },
      })),
    })
    expect(Buffer.byteLength(largeBioDoc)).toBeGreaterThan(2 * 1024 * 1024)
    const bioRes = await PUT(
      new NextRequest("https://vigab.cc/api/bio/document", {
        method: "PUT",
        headers: {
          "content-type": "application/json",
          "sec-fetch-site": "same-origin",
        },
        body: largeBioDoc,
      })
    )
    expect(bioRes.status).not.toBe(413)

    const brokenStream = new ReadableStream({
      start(controller) {
        controller.error(new Error("boom"))
      },
    })
    const erroredReq = new NextRequest(
      new Request("https://vigab.cc/api/urls", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "sec-fetch-site": "same-origin",
        },
        body: brokenStream,
        duplex: "half",
      } as RequestInit)
    )
    expect((await POST(erroredReq)).status).toBe(400)
  })

  it("serializes punycode redirects with Cache-Control: private, no-store on /auth/*", async () => {
    envRecord.DOMAIN = "例え.テスト"
    const login = await import("@/app/auth/login/route")
    const logout = await import("@/app/auth/logout/route")
    const callback = await import("@/app/auth/openiddict/route")

    const loginRes = await login.GET()
    expect(loginRes.status).toBe(302)
    expect(loginRes.headers.get("cache-control")).toBe("private, no-store")
    expect(loginRes.headers.get("location")).toBe(
      "https://xn--r8jz45g.xn--zckzah/admin"
    )

    const logoutRes = await logout.GET()
    expect(logoutRes.status).toBe(302)
    expect(logoutRes.headers.get("cache-control")).toBe("private, no-store")
    expect(logoutRes.headers.get("location")).toBe(
      "https://xn--r8jz45g.xn--zckzah/admin"
    )

    const cbRes = await callback.GET(
      new NextRequest("https://xn--r8jz45g.xn--zckzah/auth/openiddict")
    )
    expect(cbRes.status).toBe(302)
    expect(cbRes.headers.get("cache-control")).toBe("private, no-store")
    expect(cbRes.headers.get("location")).toBe(
      "https://xn--r8jz45g.xn--zckzah/admin"
    )
  })
})
