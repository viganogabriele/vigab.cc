import { generateKeyPair, SignJWT } from "jose"
import { NextRequest } from "next/server"
import type { Pool } from "pg"
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { resetDatabase } from "@/lib/test-postgres"

const { poolHolder, env, idp } = vi.hoisted(() => ({
  poolHolder: { current: null as Pool | null },
  env: {
    DOMAIN: "vigab.cc",
    OIDC_URL: "https://auth.example.org" as string | undefined,
    OIDC_CLIENT_ID: "client",
    ALLOWED_EMAILS: "me@example.org,viewer@example.org",
    ALLOWED_SUBS: undefined as string | undefined,
    ROLE_ADMIN: "admins",
    ROLE_VIEWER: "viewers",
  },
  idp: {
    key: null as CryptoKey | null,
    user: {} as Record<string, unknown>,
  },
}))

vi.mock("@/env", () => ({ env }))
vi.mock("jose", async (importOriginal) => ({
  ...(await importOriginal<typeof import("jose")>()),
  createRemoteJWKSet: () => () => idp.key,
}))
vi.mock("openid-client", () => ({
  discovery: async () => ({
    serverMetadata: () => ({
      issuer: "https://auth.example.org",
      jwks_uri: "https://auth.example.org/jwks",
    }),
  }),
  fetchUserInfo: async () => idp.user,
}))
vi.mock("next/cache", () => ({
  revalidateTag: vi.fn(),
  unstable_cache: <T>(cb: T) => cb,
}))
vi.mock("@/lib/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/db")>()),
  getPool: () => ({
    query: (...args: Parameters<Pool["query"]>) =>
      (poolHolder.current as Pool).query(...args),
    connect: () => (poolHolder.current as Pool).connect(),
  }),
}))

import { GET as metadata } from "@/app/.well-known/oauth-protected-resource/[[...path]]/route"
import { GET as restGet } from "@/app/api/[...ts-rest]/route"
import { POST } from "./route"

const RESOURCE = "https://vigab.cc/api/mcp"
let privateKey: CryptoKey
let TOKEN: string

function sign({ audience = RESOURCE, typ = "at+jwt", key = privateKey } = {}) {
  return new SignJWT({})
    .setProtectedHeader({ alg: "RS256", typ })
    .setIssuer("https://auth.example.org")
    .setAudience(audience)
    .setSubject("user-1")
    .setExpirationTime("5m")
    .sign(key)
}

beforeAll(async () => {
  const pair = await generateKeyPair("RS256")
  privateKey = pair.privateKey
  idp.key = pair.publicKey
  TOKEN = await sign()
})

function rpc(method: string, params: object, token = TOKEN) {
  return POST(
    new NextRequest("http://localhost:6111/api/mcp", {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        accept: "application/json, text/event-stream",
        "content-type": "application/json",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    })
  )
}

async function call(name: string, args: object = {}) {
  const response = await rpc("tools/call", { name, arguments: args })
  const { result } = await response.json()
  const text: string = result.content[0].text
  return { isError: Boolean(result.isError), text }
}

async function ok(name: string, args: object = {}) {
  const { isError, text } = await call(name, args)
  expect(isError, text).toBe(false)
  return text === "Done" ? null : text ? JSON.parse(text) : null
}

beforeEach(async () => {
  poolHolder.current = await resetDatabase()
  env.OIDC_URL = "https://auth.example.org"
  env.ALLOWED_SUBS = undefined
  idp.user = {
    email_verified: true,
    sub: "user-1",
    email: "me@example.org",
    groups: ["admins"],
  }
  vi.spyOn(console, "warn").mockImplementation(() => {})
})

describe("MCP endpoint", () => {
  it("points anonymous clients to the sign-in metadata", async () => {
    const response = await rpc("tools/list", {}, "")
    expect(response.status).toBe(401)
    expect(response.headers.get("www-authenticate")).toContain(
      "https://vigab.cc/.well-known/oauth-protected-resource/api/mcp"
    )
    expect(await (await metadata()).json()).toMatchObject({
      resource: RESOURCE,
      authorization_servers: ["https://auth.example.org"],
    })
  })

  it("rejects tokens not issued for this server", async () => {
    const other = (await generateKeyPair("RS256")).privateKey
    for (const token of [
      "garbage",
      await sign({ audience: "https://other.example.org" }),
      await sign({ typ: "JWT" }),
      await sign({ key: other }),
    ]) {
      expect((await rpc("tools/list", {}, token)).status).toBe(401)
    }
    env.OIDC_URL = undefined
    expect((await rpc("tools/list", {})).status).toBe(404)
  })

  it("applies the dashboard access policy", async () => {
    idp.user = {
      email_verified: true,
      email: "stranger@example.org",
      groups: ["admins"],
    }
    expect((await rpc("tools/list", {})).status).toBe(403)
    idp.user = {
      email_verified: true,
      email: "viewer@example.org",
      groups: ["viewers"],
    }
    await ok("list_links")
    const denied = await call("create_link", { url: "https://example.org" })
    expect(denied.isError).toBe(true)
    expect(denied.text).toContain("Insufficient permissions")
  })

  it("applies ALLOWED_SUBS", async () => {
    env.ALLOWED_SUBS = "user-2"
    expect((await rpc("tools/list", {})).status).toBe(403)
    env.ALLOWED_SUBS = "user-2,user-1"
    await ok("create_link", { url: "https://example.org", shortCode: "mine" })
  })

  it("does not let an MCP token open the REST API", async () => {
    const response = await restGet(
      new NextRequest("http://localhost:6111/api/urls", {
        headers: { authorization: `Bearer ${TOKEN}` },
      })
    )
    expect(response.status).toBe(401)
  })

  it("lists the tools", async () => {
    const { result } = await (await rpc("tools/list", {})).json()
    expect(result.tools).toHaveLength(57)
    expect(result.tools).toContainEqual(
      expect.objectContaining({ name: "upload_bio_image" })
    )
  })

  it("manages links", async () => {
    await ok("create_link", { url: "https://example.org", shortCode: "promo" })
    await ok("add_alias", { shortCode: "promo", aliasCode: "sale" })
    await ok("add_tag", { shortCode: "promo", tagName: "città 2026" })
    const found = await ok("list_links", { search: "promo" })
    expect(found.urls[0]).toMatchObject({
      aliases: ["sale"],
      tags: ["città 2026"],
    })
    await ok("remove_tag", { shortCode: "promo", tagName: "città 2026" })
    expect((await ok("get_link", { shortCode: "promo" })).tags).toEqual([])
    expect(
      (await call("remove_tag", { shortCode: "promo", tagName: ".." })).isError
    ).toBe(true)
    await ok("delete_link", { shortCode: "promo" })
    expect((await call("get_link", { shortCode: "promo" })).isError).toBe(true)
  })

  it("edits the bio page without resetting other fields", async () => {
    await ok("update_bio_page", {
      display_name: "Test",
      is_published: true,
      style: { share: true },
    })
    const page = await ok("update_bio_page", {
      bio: "Hello",
      style: { corners: "sharp" },
    })
    expect(page).toMatchObject({
      display_name: "Test",
      is_published: true,
      bio: "Hello",
      style: { share: true, corners: "sharp" },
    })
    // Clients may fill in an optional slug with "": still the main page.
    const main = await ok("update_bio_page", { page: "", bio: "Hi" })
    expect(main).toMatchObject({ slug: null, bio: "Hi" })

    const block = await ok("add_bio_block", {
      block_type: "link",
      direct_url: "https://example.org",
      title: "Site",
    })
    await ok("update_bio_block", { id: block.id, is_active: false })
    await ok("reorder_bio_blocks", { ids: [block.id] })
    expect((await ok("get_bio")).blocks[0]).toMatchObject({
      title: "Site",
      is_active: false,
    })
    await ok("delete_bio_block", { id: block.id })
  })

  it("reports which field failed and why when creating a bio page with an invalid terminal", async () => {
    await ok("update_bio_page", { display_name: "Main", is_published: true })
    const { page } = await ok("get_bio")
    const {
      id: _id,
      created_at: _c,
      updated_at: _u,
      is_root: _r,
      slug: _s,
      ...pageFields
    } = page
    const badPage = await call("create_bio_page", {
      slug: "bad-term",
      document: {
        page: pageFields,
        blocks: [
          {
            id: null,
            fields: { block_type: "terminal", content: "about=Hello" },
          },
        ],
      },
    })
    expect(badPage.isError).toBe(true)
    expect(badPage.text).toContain("blocks[0].fields.content")
    expect(badPage.text).toContain("help, projects, cv, contact")
    expect(badPage.text).not.toContain('"Invalid input"')

    const badBlock = await call("add_bio_block", {
      block_type: "terminal",
      content: "about=Hello",
    })
    expect(badBlock.isError).toBe(true)
    expect(badBlock.text).toContain('"content"')
    expect(badBlock.text).toContain("help, projects, cv, contact")
  })
})
