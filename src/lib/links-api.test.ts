import { NextRequest } from "next/server"
import type { Pool } from "pg"
import { beforeEach, describe, expect, it, vi } from "vitest"

const { database, revalidateTag } = vi.hoisted(() => ({
  database: {
    pool: null as unknown as Pool,
    /** Runs before every statement, to make the database misbehave. */
    before: null as ((sql: string) => unknown) | null,
  },
  revalidateTag: vi.fn(),
}))
vi.mock("next/cache", () => ({
  revalidateTag,
  unstable_cache: (fn: () => unknown) => fn,
}))
vi.mock("./auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./auth")>()),
  getAuthContext: async () => ({
    authenticated: true,
    role: "admin",
    roles: ["admin"],
  }),
}))
vi.mock("./db", async (importOriginal) => {
  const query = async (sql: string, params?: unknown[]) =>
    database.before?.(sql) ?? database.pool.query(sql, params)
  return {
    ...(await importOriginal<typeof import("./db")>()),
    getPool: () => ({
      query,
      connect: async () => ({ query, release: () => {} }),
    }),
  }
})

import {
  GET as apiGet,
  DELETE,
  PATCH,
  POST,
} from "@/app/api/[...ts-rest]/route"
import { editUrlAction } from "./actions"
import { bioService } from "./bio-service"
import { resetDatabase } from "./test-postgres"
import { urlCodeCacheTag } from "./url-cache"
import { expectedLinkError, LinkEditError, urlService } from "./url-service"

const handlers = { GET: apiGet, POST, PATCH, DELETE }
async function api(
  method: keyof typeof handlers,
  path: string,
  body?: unknown
): Promise<{ status: number; body: unknown }> {
  const response = await handlers[method](
    new NextRequest(`https://vigab.cc/api${path}`, {
      method,
      ...(body !== undefined && {
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      }),
    })
  )
  const text = await response.text()
  return { status: response.status, body: text ? JSON.parse(text) : null }
}

const OUTAGE = "connect ECONNREFUSED 10.0.0.5:5432"
/** Reads keep working, so requests reach the statement that writes. */
function failWrites(sql: string) {
  if (/^\s*(BEGIN|INSERT|UPDATE|DELETE|WITH link)\b/.test(sql))
    throw new Error(OUTAGE)
}

beforeEach(async () => {
  database.pool = await resetDatabase()
  database.before = null
  revalidateTag.mockClear()
})

describe("errors of link changes", () => {
  it("answers 400 with the reason when the request is at fault", async () => {
    await urlService.createShortUrl("https://a.test/", "one", ["alt"])
    await urlService.createShortUrl("https://b.test/", "two")

    expect(
      await api("POST", "/urls", { url: "https://c.test/", shortCode: "alt" })
    ).toEqual({
      status: 400,
      body: {
        error: "Short code already exists. Please choose a different one.",
      },
    })
    expect(
      await api("POST", "/urls/one/aliases", { aliasCode: "two" })
    ).toEqual({
      status: 400,
      body: {
        error:
          '"two" is already used as a short code pointing to a different URL.',
      },
    })
    expect(
      await api("PATCH", "/urls/one", {
        active_from: "2030-01-02T00:00:00Z",
        expires_at: "2030-01-01T00:00:00Z",
      })
    ).toEqual({
      status: 400,
      body: { error: "The link must expire after it becomes active." },
    })
  })

  it("explains invalid values and used-up generated codes", async () => {
    const invalid = await urlService
      .createShortUrl("nope")
      .catch((error) => error)
    expect(expectedLinkError(invalid)).toBe("Invalid URL format")

    // Every generated code looks taken.
    database.before = (sql) =>
      sql.startsWith("SELECT 1 FROM urls") ? { rows: [{}] } : undefined
    expect(await api("POST", "/urls", { url: "https://a.test/" })).toEqual({
      status: 400,
      body: { error: "Could not generate a unique short code. Please retry." },
    })
    expect(expectedLinkError(new LinkEditError("why"))).toBe("why")
    expect(expectedLinkError(new Error("other"))).toBeNull()
    expect(expectedLinkError(null)).toBeNull()
  })

  it("hides the constraint when a code is taken after the check", async () => {
    await urlService.createShortUrl("https://a.test/", "one")
    database.before = (sql) =>
      sql.startsWith("SELECT 1 FROM urls") ? { rows: [] } : undefined
    expect(
      await api("POST", "/urls", { url: "https://b.test/", shortCode: "one" })
    ).toEqual({
      status: 400,
      body: { error: "That code has just been taken. Choose another one." },
    })
  })

  it.each([
    ["POST", "/urls", { url: "https://b.test/", shortCode: "new" }],
    ["PATCH", "/urls/one", { is_starred: true }],
    ["POST", "/urls/one/tags", { tagName: "news" }],
    ["POST", "/urls/one/aliases", { aliasCode: "extra" }],
    ["POST", "/urls/one/aliases/alt/promote", {}],
    ["POST", "/import/links", { csv: "url\nhttps://b.test/" }],
  ] as const)(
    "answers 500 and logs an outage on %s %s",
    async (method, path, body) => {
      await urlService.createShortUrl("https://a.test/", "one", ["alt"])
      const log = vi.spyOn(console, "error").mockImplementation(() => {})
      database.before = failWrites
      const response = await api(method, path, body)
      expect(response.status).toBe(500)
      expect(response.body).toEqual({ error: expect.any(String) })
      expect(JSON.stringify(response.body)).not.toContain("ECONNREFUSED")
      expect(log).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({ message: OUTAGE })
      )
      log.mockRestore()
    }
  )

  it("stops an import at an outage, but reports rows that are at fault", async () => {
    await urlService.createShortUrl("https://a.test/", "one")
    const csv = [
      "url,short_code",
      "https://b.test/,one",
      "https://b.test/,two",
      "https://b.test/,three",
    ].join("\n")
    const log = vi.spyOn(console, "error").mockImplementation(() => {})
    let inserts = 0
    database.before = (sql) => {
      if (sql.startsWith("INSERT INTO urls") && ++inserts > 1)
        throw new Error(OUTAGE)
    }
    expect(await api("POST", "/import/links", { csv })).toEqual({
      status: 500,
      body: {
        error:
          "The import stopped at line 4 because of a server error. Links already created: 1.",
      },
    })
    // The link created before the outage still leaves the cache.
    expect(revalidateTag).toHaveBeenCalledWith(urlCodeCacheTag("two"))
    log.mockRestore()

    database.before = null
    expect(await api("POST", "/import/links", { csv })).toMatchObject({
      status: 200,
      body: {
        created: ["three"],
        errors: [
          { line: 2, error: expect.stringContaining("already exists") },
          { line: 3, error: expect.stringContaining("already exists") },
        ],
      },
    })
  })

  it("logs what the link editor does not explain", async () => {
    const { id } = await urlService.createShortUrl("https://a.test/", "one")
    const log = vi.spyOn(console, "error").mockImplementation(() => {})
    expect(await editUrlAction(id, { removeCodes: ["one"] })).toEqual({
      error: expect.stringContaining("is now the primary link"),
    })
    expect(log).not.toHaveBeenCalled()

    database.before = failWrites
    expect(await editUrlAction(id, { is_starred: true })).toEqual({
      error: "Failed to save the link",
    })
    expect(log).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ message: OUTAGE })
    )
    log.mockRestore()
  })
})

it("answers 404 for a tag path with a malformed %", async () => {
  await urlService.createShortUrl("https://a.test/", "one", undefined, ["100%"])
  expect(await api("DELETE", "/urls/one/tags/100%")).toEqual({
    status: 404,
    body: { error: "Tag not found" },
  })
  expect((await api("DELETE", "/urls/one/tags/100%25")).status).toBe(204)
})

it("says where the bio uses a link when reading only that link", async () => {
  const { id } = await urlService.createShortUrl("https://a.test/", "one", [
    "alt",
  ])
  expect((await api("GET", "/urls/one")).body).toMatchObject({ bio: [] })
  await bioService.upsertBioPage({ display_name: "Me", is_published: true })
  await bioService.createBlock({ block_type: "link", url_id: id })
  const bio = [{ page: null, visible: true }]
  expect((await api("GET", "/urls")).body).toMatchObject({ urls: [{ bio }] })
  for (const code of ["one", "alt"])
    expect((await api("GET", `/urls/${code}`)).body).toMatchObject({ bio })
})

it("marks a link as updated when its tags or aliases change", async () => {
  await urlService.createShortUrl("https://a.test/", "one", ["alt"])
  await urlService.createShortUrl("https://b.test/", "other", ["other-alt"])
  const old = new Date("2020-01-01T00:00:00Z")
  /** Codes of the links that a request marked as updated. */
  const touched = async (...request: Parameters<typeof api>) => {
    await database.pool.query("UPDATE urls SET updated_at = $1", [old])
    const { status } = await api(...request)
    const { rows } = await database.pool.query(
      "SELECT short_code FROM urls WHERE updated_at > $1",
      [old]
    )
    return [status, ...rows.map((row) => row.short_code)]
  }
  const tag = { tagName: "news" }
  // Through the alias too: the change belongs to the link.
  expect(await touched("POST", "/urls/alt/tags", tag)).toEqual([201, "one"])
  expect(await touched("POST", "/urls/one/tags", tag)).toEqual([201])
  expect(await touched("DELETE", "/urls/one/tags/news")).toEqual([204, "one"])
  expect(await touched("DELETE", "/urls/one/tags/news")).toEqual([404])

  const alias = { aliasCode: "extra" }
  expect(await touched("POST", "/urls/one/aliases", alias)).toEqual([
    201,
    "one",
  ])
  expect(await touched("POST", "/urls/one/aliases", alias)).toEqual([400])
  expect(await touched("DELETE", "/urls/one/aliases/extra")).toEqual([
    204,
    "one",
  ])
  // An alias of another link is not this link's to remove.
  expect(await touched("DELETE", "/urls/one/aliases/other-alt")).toEqual([404])
  expect(await urlService.getUrlByShortCode("other-alt")).toMatchObject({
    short_code: "other",
  })
})

describe("bodies that are not JSON", () => {
  const send = async (
    method: "POST" | "PATCH" | "DELETE",
    path: string,
    body?: string
  ) => {
    const response = await handlers[method](
      new NextRequest(`https://vigab.cc/api${path}`, {
        method,
        headers: { "content-type": "application/json" },
        body,
      })
    )
    const text = await response.text()
    return { status: response.status, body: text ? JSON.parse(text) : null }
  }
  const notJson = {
    status: 400,
    body: { error: "The request body is not valid JSON." },
  }

  it("deletes whatever the body is, because it needs none", async () => {
    await urlService.createShortUrl("https://a.test/", "one")
    await urlService.createShortUrl("https://b.test/", "two")
    const done = { status: 204, body: null }
    expect(await send("DELETE", "/urls/one")).toEqual(done)
    expect(await send("DELETE", "/urls/two", "{oops")).toEqual(done)
    expect(await urlService.getUrlByShortCode("one")).toBeNull()
    expect((await send("DELETE", "/urls/one")).status).toBe(404)
  })

  it("answers 400 to a write with an empty or broken body", async () => {
    await urlService.createShortUrl("https://a.test/", "one")
    expect(await send("POST", "/urls")).toEqual(notJson)
    expect(await send("POST", "/urls", "{oops")).toEqual(notJson)
    expect(await send("PATCH", "/urls/one", "")).toEqual(notJson)
  })

  it("does not blame the body for a failure of the server", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    const failing = vi
      .spyOn(urlService, "deleteUrlWithCodes")
      .mockRejectedValue(new SyntaxError("internal"))
    expect((await send("DELETE", "/urls/one")).status).toBe(500)
    failing.mockRestore()
  })
})
