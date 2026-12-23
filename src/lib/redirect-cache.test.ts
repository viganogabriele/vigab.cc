import { NextRequest } from "next/server"
import type { Pool } from "pg"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { resetDatabase } from "./test-postgres"

// The redirect route on a real database, with a cache that behaves like the
// one of Next.js: an expired entry is still returned while it is refreshed in
// the background, and it stays when the refresh throws.
const { cache, background, afterCallbacks, poolHolder } = vi.hoisted(() => ({
  cache: new Map<string, { body: string; storedAt: number; tags: string[] }>(),
  background: [] as Promise<unknown>[],
  afterCallbacks: [] as (() => Promise<void>)[],
  poolHolder: { current: null as Pool | null, queries: 0 },
}))

vi.mock("next/cache", () => ({
  revalidateTag: (tag: string) => {
    for (const [key, { tags }] of cache)
      if (tags.includes(tag)) cache.delete(key)
  },
  unstable_cache:
    <A extends unknown[], T>(
      callback: (...args: A) => Promise<T>,
      keyParts: string[],
      { tags, revalidate }: { tags: string[]; revalidate: number }
    ) =>
    async (...args: A): Promise<T> => {
      const key = JSON.stringify([keyParts, args])
      const fill = async () => {
        const value = await callback(...args)
        cache.set(key, {
          body: JSON.stringify(value),
          storedAt: Date.now(),
          tags,
        })
        return value
      }
      const entry = cache.get(key)
      if (!entry) return fill()
      if (Date.now() - entry.storedAt > revalidate * 1000)
        background.push(fill().catch(() => {}))
      return JSON.parse(entry.body)
    },
}))
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (callback: () => Promise<void>) => afterCallbacks.push(callback),
}))
vi.mock("./auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./auth")>()),
  getAuthContext: async () => ({
    authenticated: true,
    role: "admin",
    roles: ["admin"],
  }),
}))
vi.mock("./db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./db")>()),
  getPool: () =>
    ({
      query: async (...args: Parameters<Pool["query"]>) => {
        poolHolder.queries++
        if (!poolHolder.current) throw new Error("Database is down")
        return poolHolder.current.query(...args)
      },
      connect: () => poolHolder.current?.connect(),
    }) as unknown as Pool,
}))

import { GET, HEAD, POST } from "@/app/[shortCode]/route"
import {
  DELETE as apiDelete,
  PATCH as apiPatch,
  POST as apiPost,
} from "@/app/api/[...ts-rest]/route"
import { bioService } from "./bio-service"
import { URL_CACHE_REVALIDATE_SECONDS } from "./url-cache"
import { urlService } from "./url-service"

const browser = { "user-agent": "Mozilla/5.0 Firefox/130.0" }

async function visit(code: string, method: "GET" | "HEAD" = "GET") {
  const response = await (method === "HEAD" ? HEAD : GET)(
    new Request(`https://example.org/${code}`, { method, headers: browser }),
    { params: Promise.resolve({ shortCode: code }) }
  )
  await Promise.all(background.splice(0))
  return response
}
/** Where a code leads, or 404. */
const locationOf = async (code: string) => {
  const { status, headers } = await visit(code)
  return status === 404 ? 404 : headers.get("location")
}
const query = (sql: string) => (poolHolder.current as Pool).query(sql)
const cachedCodes = () =>
  [...cache.values()]
    .flatMap(({ tags }) => tags)
    .filter((tag) => tag.startsWith("url-code:"))

function expireCache() {
  vi.setSystemTime(Date.now() + (URL_CACHE_REVALIDATE_SECONDS + 1) * 1000)
}

beforeEach(async () => {
  // Only the clock is fake: the database needs real timers.
  vi.useFakeTimers({ toFake: ["Date"] })
  cache.clear()
  background.length = 0
  afterCallbacks.length = 0
  poolHolder.current = await resetDatabase()
  await urlService.createShortUrl("https://example.org/v1", "code", ["alias"])
  poolHolder.queries = 0
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe.each(["code", "alias"])("a cached redirect of /%s", (code) => {
  beforeEach(async () => {
    expect(await locationOf(code)).toBe("https://example.org/v1")
  })

  it("answers without the database until it expires", async () => {
    poolHolder.queries = 0
    expect(await locationOf(code)).toBe("https://example.org/v1")
    expect(poolHolder.queries).toBe(0)
  })

  it("ends after the TTL when the link is gone", async () => {
    await query("DELETE FROM urls")
    expect(await locationOf(code)).toBe("https://example.org/v1")
    expireCache()
    expect(await locationOf(code)).toBe(404)
    expect(cachedCodes()).toEqual([])
    expect((await visit(code, "HEAD")).status).toBe(404)
  })

  it("ends after one more visit when the click finds no link", async () => {
    await query("DELETE FROM urls")
    afterCallbacks.length = 0
    expect(await locationOf(code)).toBe("https://example.org/v1")
    await afterCallbacks[0]()
    expect(cachedCodes()).toEqual([])
    expect(await locationOf(code)).toBe(404)
  })

  it("shows a change made outside the app on the first visit after the TTL", async () => {
    await query("UPDATE urls SET original_url = 'https://example.org/v2'")
    expireCache()
    expect(await locationOf(code)).toBe("https://example.org/v2")
    poolHolder.queries = 0
    expect(await locationOf(code)).toBe("https://example.org/v2")
    expect(poolHolder.queries).toBe(0)
  })

  it.each(["password_hash = 'x'", "max_clicks = 1"])(
    "stops revealing the destination after the TTL with %s",
    async (rule) => {
      await query(`UPDATE urls SET ${rule}`)
      // Each visit is the first one after its own TTL.
      for (const open of [() => visit(code, "HEAD"), () => visit(`${code}+`)]) {
        expireCache()
        const response = await open()
        expect(response.headers.get("location")).toBeNull()
        expect(await response.text()).not.toContain("example.org/v1")
      }
    }
  )

  it("keeps working while the database is down", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {})
    poolHolder.current = null
    expireCache()
    expect(await locationOf(code)).toBe("https://example.org/v1")
    expect(log).toHaveBeenCalledOnce()
  })
})

describe("the short address of a bio page", () => {
  const api = async (method: string, path: string, body?: object) => {
    const call = { POST: apiPost, PATCH: apiPatch, DELETE: apiDelete }[method]
    const response = await call?.(
      new NextRequest(`https://example.org/api${path}`, {
        method,
        ...(body && {
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        }),
      })
    )
    expect(response?.ok).toBe(true)
  }
  const publish = (slug: string, is_published = true) =>
    api("PATCH", `/bio/page?page=${slug}`, { is_published })

  beforeEach(async () => {
    await api("POST", "/bio/pages", { slug: "cv" })
    await publish("cv")
    expect(await locationOf("cv")).toBe("/p/cv")
    poolHolder.queries = 0
  })

  it("opens without the database", async () => {
    expect(await locationOf("cv")).toBe("/p/cv")
    expect(poolHolder.queries).toBe(0)
  })

  it("is never answered as a link", async () => {
    expect(await locationOf("cv+")).toBe(404)
    const posted = await POST(
      new Request("https://example.org/cv", { method: "POST" }),
      { params: Promise.resolve({ shortCode: "cv" }) }
    )
    expect(posted.status).toBe(404)
  })

  it("closes when the page goes offline, is renamed or is deleted", async () => {
    await publish("cv", false)
    expect(await locationOf("cv")).toBe(404)
    await publish("cv")
    expect(await locationOf("cv")).toBe("/p/cv")

    await api("PATCH", "/bio/pages/cv", { slug: "resume" })
    expect(cachedCodes()).not.toContain("url-code:cv")
    expect(await locationOf("cv")).toBe(404)
    expect(await locationOf("resume")).toBe("/p/resume")

    await api("DELETE", "/bio/pages/resume")
    expect(cachedCodes()).not.toContain("url-code:resume")
    expect(await locationOf("resume")).toBe(404)
  })

  it.each([
    ["primary code", { url: "https://example.org/new", shortCode: "cv" }],
    ["alias", { url: "https://example.org/new", aliases: ["cv"] }],
  ])("can become the %s of a link", async (_, link) => {
    await api("DELETE", "/bio/pages/cv")
    await api("POST", "/urls", link)
    expect(await locationOf("cv")).toBe("https://example.org/new")
  })

  it("can take over the code of a deleted link", async () => {
    // As if an edit had been lost: the link is gone, its cached redirect not.
    expect(await locationOf("code")).toBe("https://example.org/v1")
    await query("DELETE FROM urls")
    await api("POST", "/bio/pages", { slug: "code" })
    await publish("code")
    expect(await locationOf("code")).toBe("/p/code")
  })
})

it("stores nothing for unknown codes", async () => {
  const lookup = vi.spyOn(bioService, "hasPage")
  for (const code of ["unknown", "random"])
    expect(await locationOf(code)).toBe(404)
  expect(lookup).toHaveBeenCalledTimes(2)
  expect(cachedCodes()).toEqual([])
})
