import type { NextRequest } from "next/server"
import type { Pool } from "pg"
import { beforeEach, expect, it, vi } from "vitest"

const { poolHolder } = vi.hoisted(() => {
  process.env.DOMAIN = "vigab.cc"
  return { poolHolder: { current: null as unknown as Pool } }
})
vi.mock("next/cache", () => ({
  revalidateTag: vi.fn(),
  unstable_cache: (fn: () => unknown) => fn,
}))
vi.mock("next/headers", () => ({ cookies: vi.fn(async () => ({})) }))
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: vi.fn(),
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
import {
  GET as apiGet,
  DELETE,
  PATCH,
  POST,
} from "@/app/api/[...ts-rest]/route"
import { accessChanges, accessDraft, newTarget } from "./link-access-draft"
import { linksToCsv, parseLinksCsv } from "./links-csv"
import { pickDestination } from "./redirect-url"
import { resetDatabase } from "./test-postgres"
import { TokenService } from "./token-service"
import { UrlService } from "./url-service"
import { createUrlSchema } from "./validations"

let tokens: TokenService
let links: UrlService
beforeEach(async () => {
  poolHolder.current = await resetDatabase()
  tokens = new TokenService({ pool: poolHolder.current })
  links = new UrlService({ pool: poolHolder.current })
})

const handlers = { GET: apiGet, POST, PATCH, DELETE }
async function api(
  method: keyof typeof handlers,
  path: string,
  token?: string,
  body?: unknown
) {
  const { NextRequest } = await import("next/server")
  return handlers[method](
    new NextRequest(`https://vigab.cc/api${path}`, {
      method,
      headers: {
        ...(body !== undefined && { "content-type": "application/json" }),
        ...(token && { authorization: `Bearer ${token}` }),
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    }) as NextRequest
  )
}
const visit = (code: string, headers: Record<string, string> = {}) =>
  openLink(new Request(`https://vigab.cc/${code}`, { headers }), {
    params: Promise.resolve({ shortCode: code }),
  })

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) Mobile/15E148"
const WINDOWS = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140"

it("limits a token to its scopes and stores only its hash", async () => {
  const { token, record } = await tokens.create({
    name: "script",
    scopes: ["urls:write"],
  })
  expect(record.scopes).toEqual(["urls:read", "urls:write"])
  const { rows } = await poolHolder.current.query("SELECT * FROM api_tokens")
  expect(JSON.stringify(rows)).not.toContain(token)

  const created = await api("POST", "/urls", token, {
    url: "https://example.org/",
    shortCode: "made",
  })
  expect(created.status).toBe(201)
  expect((await api("GET", "/urls/made", token)).status).toBe(200)
  expect((await api("GET", "/bio/page", token)).status).toBe(403)
  // A token cannot make or revoke tokens, not even itself.
  expect((await api("GET", "/tokens", token)).status).toBe(403)
  expect(
    (await api("POST", "/tokens", token, { name: "x", scopes: ["urls:read"] }))
      .status
  ).toBe(403)
  expect((await api("DELETE", `/tokens/${record.id}`, token)).status).toBe(403)
  expect((await tokens.list())[0].last_used_at).toBeInstanceOf(Date)
})

it("rejects read-only writes and unknown, expired or revoked tokens", async () => {
  const read = await tokens.create({ name: "r", scopes: ["urls:read"] })
  expect(
    (await api("POST", "/urls", read.token, { url: "https://example.org/" }))
      .status
  ).toBe(403)
  expect((await api("GET", "/urls", "vgb_wrong")).status).toBe(401)
  expect((await api("GET", "/urls", "something-else")).status).toBe(401)
  expect((await api("GET", "/urls")).status).toBe(401)

  const old = await tokens.create({
    name: "old",
    scopes: ["urls:read"],
    expires_in_days: 1,
  })
  expect((await api("GET", "/urls", old.token)).status).toBe(200)
  await poolHolder.current.query(
    "UPDATE api_tokens SET expires_at = now() WHERE id = $1",
    [old.record.id]
  )
  expect((await api("GET", "/urls", old.token)).status).toBe(401)
  expect(await tokens.revoke(read.record.id)).toBe(true)
  expect(await tokens.revoke(read.record.id)).toBe(false)
  expect((await api("GET", "/urls", read.token)).status).toBe(401)
})

it("picks the first rule whose conditions all match", () => {
  const link = {
    originalUrl: "https://example.org/",
    targets: createUrlSchema.shape.targets.parse([
      { countries: ["it"], devices: ["Mobile"], url: "https://it-m.test/" },
      { countries: ["IT", "CH"], url: "https://it.test/" },
      { devices: ["Mobile", "Tablet"], url: "https://m.test/" },
    ]),
  }
  expect(pickDestination(link, { country: "IT", device: "Mobile" })).toBe(
    "https://it-m.test/"
  )
  expect(pickDestination(link, { country: "CH", device: "Mobile" })).toBe(
    "https://it.test/"
  )
  expect(pickDestination(link, { country: "Unknown", device: "Tablet" })).toBe(
    "https://m.test/"
  )
  expect(pickDestination(link, { country: "Unknown", device: "Bot" })).toBe(
    link.originalUrl
  )
})

it.each([
  [{ url: "https://a.test/" }],
  [{ countries: ["ITA"], url: "https://a.test/" }],
  [{ devices: ["Bot"], url: "https://a.test/" }],
  [{ devices: ["Mobile"], url: "javascript:alert(1)" }],
])("rejects the rule %j", (target) => {
  expect(createUrlSchema.shape.targets.safeParse([target]).success).toBe(false)
})

it("redirects and previews by visitor, on the code and its aliases", async () => {
  await links.createShortUrl(
    "https://example.org/",
    "main",
    ["alt"],
    undefined,
    false,
    {
      targets: [
        { countries: [], devices: ["Mobile"], url: "https://m.test/?a=1" },
      ],
    }
  )
  for (const code of ["main", "alt"]) {
    const mobile = await visit(`${code}?b=2`.split("?")[0], {
      "user-agent": IPHONE,
    })
    expect(mobile.headers.get("location")).toBe("https://m.test/?a=1")
    const desktop = await visit(code, { "user-agent": WINDOWS })
    expect(desktop.headers.get("location")).toBe("https://example.org/")
  }
  const preview = await visit("main+", { "user-agent": IPHONE })
  expect(await preview.text()).toContain("https://m.test/?a=1")
})

it("shows the custom card to crawlers only, and never a hidden destination", async () => {
  const card = { og_title: 'Hi <"you">', og_image: "/bio-assets/u-x.jpg" }
  await links.createShortUrl(
    "https://example.org/secret",
    "open",
    undefined,
    undefined,
    false,
    card
  )
  await links.createShortUrl(
    "https://example.org/secret",
    "locked",
    undefined,
    undefined,
    false,
    { ...card, password: "password" }
  )
  const crawler = { "user-agent": "facebookexternalhit/1.1" }
  const html = await (await visit("open", crawler)).text()
  expect(html).toContain(
    '<meta property="og:title" content="Hi &lt;&quot;you&quot;&gt;">'
  )
  expect(html).toContain('content="https://vigab.cc/bio-assets/u-x.jpg"')
  expect(html).toContain("https://example.org/secret")

  const locked = await (await visit("locked", crawler)).text()
  expect(locked).toContain("og:title")
  expect(locked).not.toContain("secret")
  expect((await visit("open", { "user-agent": WINDOWS })).status).toBe(307)

  // Without a card of its own, crawlers follow the link as before.
  await links.patchUrl("open", { og_title: null, og_image: null })
  expect((await visit("open", crawler)).status).toBe(307)
  await links.patchUrl("locked", { expires_in_minutes: 0 })
  expect((await visit("locked", crawler)).headers.get("location")).toBe("/404")
})

it("round-trips the settings through the form and the CSV", async () => {
  const draft = {
    ...accessDraft(),
    ogTitle: "Title",
    targets: [
      {
        ...newTarget(),
        key: "a",
        countries: "it, ch",
        devices: ["Mobile" as const],
        url: "https://m.test/",
      },
    ],
  }
  const changes = accessChanges(draft)
  expect(changes).toEqual({
    og_title: "Title",
    targets: [
      { countries: ["IT", "CH"], devices: ["Mobile"], url: "https://m.test/" },
    ],
  })
  const link = await links.createShortUrl(
    "https://example.org/",
    "one",
    undefined,
    undefined,
    false,
    changes
  )
  expect(accessChanges(accessDraft(link), accessDraft(link))).toEqual({})
  const [row] = parseLinksCsv(linksToCsv([link], "vigab.cc"))
  expect(row).toMatchObject({
    input: { og_title: "Title", targets: changes.targets },
  })
  await links.createShortUrl("https://example.org/", "two")
  await expect(links.addAlias(2, "one", true)).rejects.toThrow("its own expiry")
  const edited = await links.editUrl(2, { settings: changes })
  expect(edited?.record).toMatchObject(changes)
})
