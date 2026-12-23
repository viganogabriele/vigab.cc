import http from "node:http"
import net, { type AddressInfo } from "node:net"
import type { Pool } from "pg"
import { afterAll, beforeAll, expect, it, vi } from "vitest"

const { env } = vi.hoisted(() => ({
  env: { DOMAIN: "vigab.cc", CRON_SECRET: "cron-secret-0123456789" },
}))
vi.mock("@/env", () => ({ env }))

import { GET } from "@/app/api/cron/check-links/route"
import { checkLink, checkLinks } from "./link-checker"
import { BlockedUrlError, isPublicAddress, safeFetch } from "./safe-fetch"
import { resetDatabase } from "./test-postgres"
import { UrlService } from "./url-service"

let base = ""
const requests: string[] = []
let lastHeaders: http.IncomingHttpHeaders = {}
const server = http.createServer((req, res) => {
  requests.push(`${req.method} ${req.url}`)
  lastHeaders = req.headers
  const redirect = (location: string) =>
    res.writeHead(302, { Location: location }).end()
  if (req.url === "/ok") res.end("0123456789")
  else if (req.url === "/no-head")
    res.writeHead(req.method === "HEAD" ? 404 : 200).end()
  else if (req.url === "/to-ok") redirect("/ok")
  else if (req.url === "/to-other-host")
    redirect(`${base.replace("localhost", "127.0.0.1")}/to-first-host`)
  else if (req.url === "/to-first-host") redirect(`${base}/ok`)
  else if (req.url === "/to-metadata") redirect("http://169.254.169.254/")
  else if (req.url === "/to-own-link") redirect("https://vigab.cc/one-time")
  else if (req.url === "/only-get")
    res.writeHead(req.method === "HEAD" ? 405 : 404).end()
  else if (req.url === "/loop") redirect("/loop")
  else if (req.url === "/forbidden") res.writeHead(403).end()
  else if (req.url?.startsWith("/status/"))
    res.writeHead(Number(req.url.slice(8))).end()
  else if (req.url !== "/slow") res.writeHead(404).end()
})
let upgradeUrl = ""
const upgradeServer = net.createServer((socket) => {
  socket.on("error", () => {})
  socket.once("data", () =>
    socket.write(
      "HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n"
    )
  )
})
beforeAll(async () => {
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done))
  base = `http://localhost:${(server.address() as AddressInfo).port}`
  await new Promise<void>((done) => upgradeServer.listen(0, "127.0.0.1", done))
  upgradeUrl = `http://localhost:${(upgradeServer.address() as AddressInfo).port}/`
})
afterAll(() => {
  upgradeServer.close()
  server.closeAllConnections()
  server.close()
})

const allow = (address: string) => address === "127.0.0.1" || address === "::1"
const local: typeof safeFetch = (url, options) =>
  safeFetch(url, { ...options, allow })

it.each([
  "10.1.2.3",
  "100.64.0.1",
  "127.0.0.1",
  "169.254.169.254",
  "172.31.0.1",
  "192.168.1.1",
  "0.0.0.0",
  "224.0.0.1",
  "255.255.255.255",
  "::",
  "::1",
  "::ffff:127.0.0.1",
  "::ffff:8.8.8.8",
  "64:ff9b::7f00:1",
  "fc00::1",
  "fe80::1",
  "2002:7f00:1::",
  "2001:db8::1",
  "not-an-ip",
])("%s is not public", (address) => {
  expect(isPublicAddress(address)).toBe(false)
})
it.each(["1.1.1.1", "172.32.0.1", "2606:4700:4700::1111"])(
  "%s is public",
  (address) => {
    expect(isPublicAddress(address)).toBe(true)
  }
)

it.each([
  "http://127.0.0.1/",
  "http://2130706433/",
  "http://0x7f.1/",
  "http://[::1]/",
  "http://[::ffff:127.0.0.1]/",
  "http://localhost/",
  "http://1.1.1.1:22/",
  "file:///etc/passwd",
])("never requests %s", async (url) => {
  await expect(safeFetch(url, { timeoutMs: 2000 })).rejects.toBeInstanceOf(
    BlockedUrlError
  )
})

it("checks the address again on every redirect", async () => {
  await expect(local(`${base}/to-metadata`)).rejects.toBeInstanceOf(
    BlockedUrlError
  )
  await expect(local(`${base}/loop`)).rejects.toThrow("Too many redirects")
  const response = await local(`${base}/to-ok`, { maxBytes: 4 })
  expect(response).toMatchObject({ status: 200, url: `${base}/ok` })
  expect(String(response.body)).toBe("0123")
  await expect(local(`${base}/slow`, { timeoutMs: 50 })).rejects.toThrow()
})

it("keeps credentials on the host they were sent to", async () => {
  const headers = { Authorization: "Bearer x", cookie: "a=b", accept: "*/*" }
  await local(`${base}/to-ok`, { headers })
  expect(lastHeaders).toMatchObject({
    authorization: "Bearer x",
    cookie: "a=b",
  })
  // Not even a redirect back to the first host gets them again.
  const other = base.replace("localhost", "127.0.0.1")
  for (const url of [`${other}/to-first-host`, `${base}/to-other-host`]) {
    const response = await local(url, { headers })
    expect(response.url).toBe(`${base}/ok`)
    expect(lastHeaders).toMatchObject({ accept: "*/*" })
    expect(lastHeaders).not.toHaveProperty("authorization")
    expect(lastHeaders).not.toHaveProperty("cookie")
  }
  expect(headers).toHaveProperty("Authorization")
})

it.each(["GET", "HEAD"] as const)(
  "gives up when a server switches protocols after %s",
  async (method) => {
    await expect(
      local(upgradeUrl, { method, timeoutMs: 60_000 })
    ).rejects.toThrow("Unexpected protocol upgrade")
  }
)

it("tells a missing page from one that refuses robots", async () => {
  const check = (path: string) => checkLink(base + path, local)
  expect(await check("/ok")).toEqual({ status: 200, error: null })
  expect(await check("/no-head")).toEqual({ status: 200, error: null })
  expect(await check("/forbidden")).toEqual({ status: 403, error: null })
  expect(await check("/gone")).toEqual({ status: 404, error: "Page not found" })
  expect((await check("/only-get")).error).toBe("Page not found")
  // Reaching our own links, even through another site, could use them up.
  expect(await check("/to-own-link")).toEqual({ status: null, error: null })
  expect(await checkLink("http://127.0.0.1:1/", local)).toEqual({
    status: null,
    error: "Connection refused",
  })
  // Private destinations and our own pages cannot be checked.
  const before = requests.length
  expect((await checkLink("http://127.0.0.1/")).error).toBeNull()
  expect((await checkLink("https://vigab.cc/x", local)).error).toBeNull()
  expect(requests).toHaveLength(before)
})

it.each([
  [500, "Server error"],
  [503, "Server error"],
  [599, "Server error"],
  [600, null],
  // How LinkedIn refuses automated requests.
  [999, null],
])("reads an answer with status %i as %s", async (status, error) => {
  expect(await checkLink(`${base}/status/${status}`, local)).toEqual({
    status,
    error,
  })
})

it("forgets the failures of a link that answers 999", async () => {
  const pool = await resetDatabase()
  const links = new UrlService({ pool })
  await links.createShortUrl(`${base}/status/999`, "profile")
  await pool.query("UPDATE urls SET check_failures = 1")
  const check = (url: string) => checkLink(url, local)
  expect(await checkLinks({ pool, check })).toMatchObject({ failed: 0 })
  expect(await links.getUrlByShortCode("profile")).toMatchObject({
    check_failures: 0,
    check_status: 999,
    check_error: null,
  })
})

it("gives a site that hangs on HEAD a short second chance", async () => {
  vi.useFakeTimers()
  try {
    const run = async (hangs: string[]) => {
      const calls: string[] = []
      const start = Date.now()
      const check = checkLink("https://example.org/", (_, options = {}) => {
        const { method = "GET", timeoutMs = 0 } = options
        calls.push(`${method} ${timeoutMs}`)
        // Fails like `safeFetch`, whose signal aborts the request.
        return new Promise((resolve, reject) => {
          if (hangs.includes(method))
            setTimeout(
              () => reject(new DOMException("Aborted", "AbortError")),
              timeoutMs
            )
          else resolve({ status: 200, url: "", headers: {}, body: Buffer.of() })
        })
      })
      await vi.runAllTimersAsync()
      return { ...(await check), calls, ms: Date.now() - start }
    }
    const calls = ["HEAD 8000", "GET 4000"]
    expect(await run(["HEAD"])).toEqual({
      status: 200,
      error: null,
      calls,
      ms: 8000,
    })
    expect(await run(["HEAD", "GET"])).toEqual({
      status: null,
      error: "Timed out",
      calls,
      ms: 12_000,
    })
  } finally {
    vi.useRealTimers()
  }
})

/** Run the job over `urls` with checks of 500 ms, on fake time. */
async function runJob(urls: string[], budgetMs: number) {
  const active = new Map<string, number>()
  let busiest = 0
  const seen: string[] = []
  const query = async (sql: string) => ({
    rows: sql.startsWith("SELECT")
      ? urls.map((original_url, id) => ({ id, original_url }))
      : [],
  })
  vi.useFakeTimers()
  try {
    const start = Date.now()
    const job = checkLinks({
      pool: { query } as unknown as Pool,
      budgetMs,
      check: async (url) => {
        const { host } = new URL(url)
        const now = (active.get(host) ?? 0) + 1
        active.set(host, now)
        busiest = Math.max(busiest, now)
        seen.push(url)
        await new Promise((done) => setTimeout(done, 500))
        active.set(host, (active.get(host) ?? 0) - 1)
        return { status: 200, error: null }
      },
    })
    await vi.runAllTimersAsync()
    return { ...(await job), busiest, seen, ms: Date.now() - start }
  } finally {
    vi.useRealTimers()
  }
}

it("checks 30 links at once until the time is over", async () => {
  const urls = Array.from({ length: 200 }, (_, i) => `https://site${i}.example`)
  expect(await runJob(urls, 2000)).toMatchObject({
    checked: 120,
    remaining: 80,
  })
})

it("sends at most ten checks at once to the same host", async () => {
  const same = Array.from({ length: 40 }, (_, i) => `https://one.example/${i}`)
  const others = Array.from({ length: 28 }, (_, i) => `https://s${i}.example/`)
  const result = await runJob([...same, ...others], 60_000)
  expect(result).toMatchObject({ checked: 68, remaining: 0, busiest: 10 })
  expect(new Set(result.seen).size).toBe(68)
  // The queue of one host holds back neither the others nor itself.
  expect(result.seen.slice(0, 30)).toEqual([
    ...same.slice(0, 10),
    ...others.slice(0, 20),
  ])
  expect(result.ms).toBe(2000)
})

it("marks a link as broken after two failures and resets on a new destination", async () => {
  const pool = await resetDatabase()
  const links = new UrlService({ pool })
  await links.createShortUrl("https://example.org/gone", "gone")
  await links.createShortUrl("https://example.org/ok", "fine")
  await links.createShortUrl(
    "https://example.org/gone",
    "expired",
    undefined,
    undefined,
    false,
    { expires_in_minutes: 0 }
  )
  const seen: string[] = []
  const run = () =>
    checkLinks({
      pool,
      check: async (url) => {
        seen.push(url)
        return url.endsWith("gone")
          ? { status: 404, error: "Page not found" }
          : { status: 200, error: null }
      },
    })
  const broken = async () =>
    (await links.getAllUrls({ brokenOnly: true })).urls.map((u) => u.short_code)

  expect(await run()).toEqual({ checked: 2, failed: 1, remaining: 0 })
  expect(seen).toHaveLength(2)
  expect(await broken()).toEqual([])
  // Already checked today.
  expect((await run()).checked).toBe(0)

  await pool.query("UPDATE urls SET checked_at = now() - interval '1 day'")
  await run()
  expect(await broken()).toEqual(["gone"])

  // Two runs at the same time count one failure.
  await pool.query(
    "UPDATE urls SET checked_at = now() - interval '1 day', check_failures = 0"
  )
  const failing = async () => ({ status: 404, error: "Page not found" })
  await Promise.all([1, 2].map(() => checkLinks({ pool, check: failing })))
  expect((await links.getUrlByShortCode("gone"))?.check_failures).toBe(1)
  await pool.query("UPDATE urls SET check_failures = 2")
  expect(
    await links.updateUrl("gone", "https://example.org/gone")
  ).toMatchObject({
    check_failures: 2,
    check_error: "Page not found",
    check_status: 404,
  })
  const reset = { check_failures: 0, check_error: null, checked_at: null }
  expect(await links.updateUrl("gone", "https://example.org/ok")).toMatchObject(
    reset
  )

  // The link editor: only a new destination clears the result.
  await pool.query("UPDATE urls SET check_failures = 2, checked_at = now()")
  const id = (await links.getUrlByShortCode("gone"))?.id ?? 0
  expect(
    (await links.editUrl(id, { url: "https://example.org/ok", addTags: ["a"] }))
      ?.record.check_failures
  ).toBe(2)
  expect(
    (await links.editUrl(id, { url: "https://example.org/new" }))?.record
  ).toMatchObject(reset)
})

it("finishes when a destination switches protocols", async () => {
  const pool = await resetDatabase()
  const links = new UrlService({ pool })
  await links.createShortUrl("https://example.org/upgrade", "upgrade")
  await links.createShortUrl("https://example.org/ok", "fine")
  const check = (url: string) =>
    checkLink(url.endsWith("upgrade") ? upgradeUrl : `${base}/ok`, local)
  expect(await checkLinks({ pool, check })).toEqual({
    checked: 2,
    failed: 1,
    remaining: 0,
  })
  expect(await links.getUrlByShortCode("upgrade")).toMatchObject({
    check_failures: 1,
    check_error: "Could not connect",
  })
})

it("runs the cron only with the secret", async () => {
  const request = (authorization?: string) =>
    GET(
      new Request("https://vigab.cc/api/cron/check-links", {
        headers: authorization ? { authorization } : {},
      })
    )
  expect((await request()).status).toBe(401)
  expect((await request("Bearer undefined")).status).toBe(401)
  expect((await request("Bearer cron-secret-012345678")).status).toBe(401)
  // The example value of the documentation is public.
  const example = "replace-with-at-least-16-random-characters"
  env.CRON_SECRET = example
  expect((await request(`Bearer ${example}`)).status).toBe(401)
})
