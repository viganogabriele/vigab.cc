import { NextRequest } from "next/server"
import type { Pool } from "pg"
import { beforeEach, expect, it, vi } from "vitest"

const EXAMPLE_SECRET = "replace-with-at-least-32-random-characters"
const { poolHolder, session, env } = vi.hoisted(() => ({
  poolHolder: { current: null as unknown as Pool },
  session: {} as Record<string, unknown>,
  env: {
    DOMAIN: "vigab.cc",
    OIDC_URL: "https://auth.vigab.cc",
    OIDC_CLIENT_ID: "client",
    SESSION_SECRET: "",
    ANALYTICS_HASH_SECRET: undefined as string | undefined,
  },
}))
vi.mock("@/env", () => ({ env }))
vi.mock("iron-session", () => ({ getIronSession: async () => session }))
vi.mock("next/headers", () => ({ cookies: async () => ({}) }))
vi.mock("next/cache", () => ({
  revalidateTag: vi.fn(),
  unstable_cache: (fn: () => unknown) => fn,
}))
const after = vi.hoisted(() => vi.fn())
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after,
}))
vi.mock("./db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./db")>()),
  getPool: () => ({
    query: (...args: Parameters<Pool["query"]>) =>
      poolHolder.current.query(...args),
    connect: () => poolHolder.current.connect(),
  }),
}))

import { GET as openLink } from "@/app/[shortCode]/route"
import * as rest from "@/app/api/[...ts-rest]/route"
import { AnalyticsService } from "./analytics-service"
import { resetDatabase } from "./test-postgres"
import { TokenService } from "./token-service"
import { UrlService } from "./url-service"

beforeEach(async () => {
  vi.unstubAllEnvs()
  poolHolder.current = await resetDatabase()
  env.SESSION_SECRET = "0123456789abcdef0123456789abcdef"
  env.ANALYTICS_HASH_SECRET = undefined
  Object.assign(session, {
    isLoggedIn: true,
    role: "admin",
    roles: ["admin"],
    userInfo: { sub: "u1", name: "Owner", email: "owner@example.com" },
  })
})

async function create(headers: Record<string, string>) {
  const response = await rest.POST(
    new NextRequest("https://vigab.cc/api/urls", {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify({ url: "https://example.org/" }),
    })
  )
  return response.status
}
const storedLinks = async () =>
  (await poolHolder.current.query("SELECT 1 FROM urls")).rows.length

const host = "vigab.cc"
const other = "https://other.vigab.cc"
it.each<[string, Record<string, string>]>([
  ["same-origin", { "sec-fetch-site": "same-origin" }],
  ["none", { "sec-fetch-site": "none" }],
  ["no browser headers", { host }],
  ["the same host in Origin", { host, origin: "https://vigab.cc" }],
  [
    "a host that is not DOMAIN",
    { host: "192.168.1.5:6111", origin: "http://192.168.1.5:6111" },
  ],
  [
    "a proxy that rewrites Host",
    {
      host: "app:6111",
      "x-forwarded-host": "vigab.cc, inner",
      origin: "https://vigab.cc",
    },
  ],
])("accepts session writes with %s", async (_name, headers) => {
  expect(await create(headers)).toBe(201)
})

it.each<[string, Record<string, string>]>([
  ["same-site", { "sec-fetch-site": "same-site", origin: other, host }],
  ["cross-site", { "sec-fetch-site": "cross-site" }],
  ["another host in Origin", { host, origin: other }],
  ["an opaque Origin", { host, origin: "null" }],
])("rejects session writes with %s", async (_name, headers) => {
  expect(await create(headers)).toBe(403)
  expect(await storedLinks()).toBe(0)
})

it("checks every mutating method, but not reads", async () => {
  const request = (method: string) =>
    new NextRequest("https://vigab.cc/api/urls", {
      method,
      headers: { "sec-fetch-site": "same-site" },
    })
  const { POST, PUT, PATCH, DELETE } = rest
  for (const [method, handler] of Object.entries({ POST, PUT, PATCH, DELETE }))
    expect((await handler(request(method))).status).toBe(403)
  expect((await rest.GET(request("GET"))).status).toBe(200)
})

it("checks the anonymous local admin too", async () => {
  vi.stubEnv("NODE_ENV", "development")
  vi.stubEnv("ALLOW_ANONYMOUS_LOCAL_ADMIN", "true")
  session.isLoggedIn = false
  expect(await create({ "sec-fetch-site": "cross-site" })).toBe(403)
  expect(await create({ "sec-fetch-site": "same-origin" })).toBe(201)
})

it("leaves API tokens alone", async () => {
  session.isLoggedIn = false
  const { token } = await new TokenService({
    pool: poolHolder.current,
  }).create({ name: "script", scopes: ["urls:write"] })
  const authorization = `Bearer ${token}`
  expect(await create({ authorization })).toBe(201)
  expect(await create({ authorization, "sec-fetch-site": "cross-site" })).toBe(
    201
  )
})

it("leaves OPTIONS to Next.js, which does not read the body", () => {
  expect(rest).not.toHaveProperty("OPTIONS")
})

it("closes the API but keeps redirects with the example secret", async () => {
  await new UrlService({ pool: poolHolder.current }).createShortUrl(
    "https://example.org/",
    "main"
  )
  vi.stubEnv("NODE_ENV", "production")
  env.SESSION_SECRET = EXAMPLE_SECRET
  expect(await create({ "sec-fetch-site": "same-origin" })).toBe(401)

  const response = await openLink(new Request("https://vigab.cc/main"), {
    params: Promise.resolve({ shortCode: "main" }),
  })
  expect(response.status).toBe(307)
  expect(response.headers.get("location")).toBe("https://example.org/")
  const errors = vi.spyOn(console, "error").mockImplementation(() => {})
  // Counting the click fails without a secret, but only in the log.
  await after.mock.lastCall?.[0]()
  errors.mockRestore()
})

it("never keys visitor hashes with an example secret", () => {
  vi.stubEnv("NODE_ENV", "production")
  const service = new AnalyticsService({ pool: poolHolder.current })
  const at = new Date("2026-07-18T10:00:00Z")
  const hash = () => service.hashVisitor("1", "203.0.113.7", at)
  const expected = hash()
  env.ANALYTICS_HASH_SECRET = "replace-with-a-separate-random-secret"
  expect(hash()).toBe(expected)
  env.SESSION_SECRET = EXAMPLE_SECRET
  expect(hash).toThrow("must be configured")
})

it("bounds nested collections before schema validation", async () => {
  for (const tags of [
    Array(4097).fill(null),
    Array(76).fill(Array(1000).fill(null)),
  ]) {
    const response = await rest.POST(
      new NextRequest("https://vigab.cc/api/urls", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ tags }),
      })
    )
    expect(response.status).toBe(413)
  }
  expect(await storedLinks()).toBe(0)
})
