import { NextRequest } from "next/server"
import type { Pool } from "pg"
import sharp from "sharp"
import { beforeEach, describe, expect, it, vi } from "vitest"
import type { AuthContext, Role } from "./auth"
import { resetDatabase } from "./test-postgres"

const { revalidateTagMock, unstableCacheMock, getAuthContextMock, poolHolder } =
  vi.hoisted(() => ({
    revalidateTagMock: vi.fn(),
    unstableCacheMock: vi.fn(
      <T extends (...args: unknown[]) => unknown>(cb: T) => cb
    ),
    getAuthContextMock: vi.fn<() => Promise<AuthContext>>(async () => ({
      authenticated: true,
      role: "admin",
      roles: ["admin"],
    })),
    poolHolder: { current: null as Pool | null },
  }))

vi.mock("next/cache", () => ({
  revalidateTag: revalidateTagMock,
  unstable_cache: unstableCacheMock,
}))

vi.mock("./auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./auth")>()),
  getAuthContext: getAuthContextMock,
}))

vi.mock("./db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./db")>()),
  getPool: () =>
    ({
      query: (...args: Parameters<Pool["query"]>) => {
        if (!poolHolder.current) throw new Error("Test pool not initialized")
        return poolHolder.current.query(...args)
      },
      connect: () => {
        if (!poolHolder.current) throw new Error("Test pool not initialized")
        return poolHolder.current.connect()
      },
    }) as unknown as Pool,
}))

import { DELETE, GET, PATCH, POST, PUT } from "@/app/api/[...ts-rest]/route"
import { GET as getAsset } from "@/app/bio-assets/[name]/route"
import { GET as getOpenApi } from "@/app/openapi.json/route"
import sitemap from "@/app/sitemap"
import { BIO_CACHE_TAG } from "./bio-cache"
import { BioPageWithBlocksResponse } from "./bio-contract"
import { bioService } from "./bio-service"
import { DEFAULT_QR_STYLE } from "./qr-config"
import {
  BIO_MAX_BLOCKS,
  BIO_MAX_ITEMS,
  bioBlockSchema,
  bioPageSchema,
  bioStyleSchema,
} from "./validations"

const FULL_PAGE = {
  display_name: "Gabriele",
  is_published: true,
  layout_mode: "bento" as const,
  theme_preset: "minimal-dark" as const,
  accent_color: "#112233",
  lang: "it",
  badge_text: "Available",
  bio: "Short bio",
  avatar_url: "/bio-assets/me.png",
  avatar_alt: "Portrait",
  style: bioStyleSchema.parse({}),
  vcard: null,
  translation: null,
}

function setCaller(roles: Role[] | null) {
  if (roles === null) {
    getAuthContextMock.mockResolvedValue({
      authenticated: false,
      reason: "unauthenticated",
    })
    return
  }
  getAuthContextMock.mockResolvedValue({
    authenticated: true,
    role: roles[0] ?? null,
    roles,
    userInfo: {
      sub: "user-1",
      name: "Test User",
      email: "user@example.org",
    },
  })
}

async function callApi(
  method: "GET" | "PUT" | "POST" | "PATCH" | "DELETE",
  path: string,
  body?: unknown
) {
  const init: NonNullable<ConstructorParameters<typeof NextRequest>[1]> = {
    method,
  }
  if (body !== undefined) {
    init.headers = { "content-type": "application/json" }
    init.body = JSON.stringify(body)
  }
  const request = new NextRequest(`http://localhost:6111/api${path}`, init)
  switch (method) {
    case "GET":
      return GET(request)
    case "PUT":
      return PUT(request)
    case "POST":
      return POST(request)
    case "PATCH":
      return PATCH(request)
    case "DELETE":
      return DELETE(request)
  }
}

async function seedShortUrl(pool: Pool, shortCode = "promo") {
  const { rows } = await pool.query<{ id: number }>(
    "INSERT INTO urls (original_url, short_code) VALUES ($1, $2) RETURNING id",
    ["https://example.org/target", shortCode]
  )
  return rows[0].id
}

async function seedPageWithBlocks(pool: Pool) {
  const urlId = await seedShortUrl(pool, "short1")
  const page = await bioService.upsertBioPage(FULL_PAGE)
  const shortBlock = await bioService.createBlock({
    block_type: "link",
    url_id: urlId,
    title: "My short link",
  })
  const directBlock = await bioService.createBlock({
    block_type: "link",
    direct_url: "https://example.org/direct",
    title: "My direct link",
    is_active: false,
  })
  const imageBlock = await bioService.createBlock({
    block_type: "image",
    image_url: "/bio-assets/banner.webp",
    image_alt: "Banner",
    url_id: urlId,
    title: "Linked banner",
  })
  return { urlId, page, shortBlock, directBlock, imageBlock }
}

beforeEach(async () => {
  poolHolder.current = await resetDatabase()
  revalidateTagMock.mockClear()
  setCaller(["admin"])
})

describe("bio API permission matrix", () => {
  it("returns 401 for anonymous callers on all bio endpoints without mutating or revalidating", async () => {
    const { shortBlock, directBlock } = await seedPageWithBlocks(
      poolHolder.current as Pool
    )
    setCaller(null)

    const responses = await Promise.all([
      callApi("GET", "/bio/page"),
      callApi("PUT", "/bio/page", FULL_PAGE),
      callApi("PUT", "/bio/page", { display_name: "partial" }),
      callApi("POST", "/bio/blocks", { block_type: "text", content: "Hi" }),
      callApi("PATCH", `/bio/blocks/${shortBlock.id}`, { title: "Blocked" }),
      callApi("DELETE", `/bio/blocks/${shortBlock.id}`),
      callApi("PUT", "/bio/blocks/order", {
        ids: [directBlock.id, shortBlock.id],
      }),
    ])

    for (const response of responses) {
      expect(response.status).toBe(401)
    }
    expect(revalidateTagMock).not.toHaveBeenCalled()
  })

  it("returns 403 for urls-only callers on all bio endpoints", async () => {
    const { shortBlock, directBlock, imageBlock } = await seedPageWithBlocks(
      poolHolder.current as Pool
    )
    setCaller(["urls"])

    const responses = await Promise.all([
      callApi("GET", "/bio/page"),
      callApi("PUT", "/bio/page", FULL_PAGE),
      callApi("POST", "/bio/blocks", { block_type: "text", content: "Hi" }),
      callApi("PATCH", `/bio/blocks/${shortBlock.id}`, { title: "Denied" }),
      callApi("DELETE", `/bio/blocks/${shortBlock.id}`),
      callApi("PUT", "/bio/blocks/order", {
        ids: [imageBlock.id, directBlock.id, shortBlock.id],
      }),
    ])

    for (const response of responses) {
      expect(response.status).toBe(403)
    }
    expect(revalidateTagMock).not.toHaveBeenCalled()
  })

  it("allows viewer callers to read full bio details and rejects all mutations with 403", async () => {
    const { urlId, shortBlock, directBlock, imageBlock } =
      await seedPageWithBlocks(poolHolder.current as Pool)
    setCaller(["viewer"])

    const getRes = await callApi("GET", "/bio/page")
    expect(getRes.status).toBe(200)
    const body = await getRes.json()
    expect(body.page.display_name).toBe("Gabriele")
    // Viewer includes inactive blocks and sees short-link details (has urls:read)
    expect(body.blocks).toHaveLength(3)
    expect(body.blocks[0]).toMatchObject({
      id: shortBlock.id,
      url_id: urlId,
      short_code: "short1",
    })
    expect(body.blocks[1]).toMatchObject({
      id: directBlock.id,
      is_active: false,
      direct_url: "https://example.org/direct",
    })

    const mutations = await Promise.all([
      callApi("PUT", "/bio/page", FULL_PAGE),
      callApi("POST", "/bio/blocks", { block_type: "text", content: "Nope" }),
      callApi("PATCH", `/bio/blocks/${shortBlock.id}`, { title: "Nope" }),
      callApi("DELETE", `/bio/blocks/${shortBlock.id}`),
      callApi("PUT", "/bio/blocks/order", {
        ids: [imageBlock.id, directBlock.id, shortBlock.id],
      }),
    ])

    for (const response of mutations) {
      expect(response.status).toBe(403)
    }
    expect(revalidateTagMock).not.toHaveBeenCalled()
  })

  it("saves all widget types through the API and rounds coordinates", async () => {
    setCaller(["admin"])
    await bioService.upsertBioPage(FULL_PAGE)
    for (const input of [
      {
        block_type: "location",
        title: "Milano",
        subtitle: "45.464,9.190",
        content: "Europe/Rome",
      },
      { block_type: "contributions", title: "example", subtitle: "skyline" },
      { block_type: "stats", content: "One=1\nTwo=2" },
      { block_type: "now", content: "Building" },
      { block_type: "tech", content: "React, Docker" },
      { block_type: "activity", content: "org/repo" },
      { block_type: "terminal", content: "projects=Hello" },
    ]) {
      const res = await callApi("POST", "/bio/blocks", input)
      expect(res.status, input.block_type).toBe(201)
      if (input.block_type === "location")
        expect((await res.json()).subtitle).toBe("45.5,9.2")
    }
    setCaller(["bio"])
    expect(
      (
        await callApi("POST", "/bio/blocks", {
          block_type: "stats",
          content: "Total=clicks\nTwo=2",
          look: { publish_clicks: true },
        })
      ).status
    ).toBe(403)
  })

  it("lets a bio editor save a page that already publishes clicks", async () => {
    setCaller(["admin"])
    await bioService.upsertBioPage(FULL_PAGE)
    const stats = {
      block_type: "stats",
      content: "Total=clicks\nTwo=2",
      look: { publish_clicks: true },
    }
    const { id } = await (await callApi("POST", "/bio/blocks", stats)).json()

    setCaller(["bio"])
    const save = async (blocks: unknown[]) => {
      const { page } = await (await callApi("GET", "/bio/page")).json()
      const { slug: _, updated_at, ...rest } = page
      return callApi("PUT", "/bio/document", {
        revision: updated_at,
        page: bioPageSchema.strip().parse(rest),
        blocks,
      })
    }
    expect((await save([{ id, fields: stats }])).status).toBe(200)
    expect(
      (await callApi("PATCH", `/bio/blocks/${id}`, { look: stats.look })).status
    ).toBe(200)
    expect(
      (
        await save([
          { id, fields: stats },
          { id: null, fields: stats },
        ])
      ).status
    ).toBe(403)
  })

  it("asks the same permission to publish clicks from a draft or a copy", async () => {
    setCaller(["admin"])
    await bioService.upsertBioPage(FULL_PAGE)
    const stats = {
      block_type: "stats",
      content: "Total=clicks\nTwo=2",
      look: { publish_clicks: true },
    }
    const page = bioPageSchema.strip().parse(FULL_PAGE)
    const draft = (blocks: unknown[]) =>
      callApi("PUT", "/bio/draft", { page, blocks, publish_at: null })

    setCaller(["bio"])
    expect((await draft([{ id: null, fields: stats }])).status).toBe(403)
    expect(
      (
        await callApi("POST", "/bio/pages", {
          slug: "copy",
          document: { page, blocks: [{ id: null, fields: stats }] },
        })
      ).status
    ).toBe(403)

    setCaller(["admin"])
    const { id } = await (await callApi("POST", "/bio/blocks", stats)).json()
    setCaller(["bio"])
    expect((await draft([{ id, fields: stats }])).status).toBe(200)
    const { status } = await callApi("POST", "/bio/pages", {
      slug: "copy",
      from: null,
    })
    expect(status).toBe(403)
  })

  it("checks the right to publish clicks on the locked page", async () => {
    await bioService.upsertBioPage(FULL_PAGE)
    const look = { publish_clicks: true }
    const { id } = await bioService.createBlock({
      block_type: "stats",
      content: "Total=clicks\nTwo=2",
      look,
    })
    // Someone turns it off just before the save of a bio editor gets the lock.
    const save = bioService.updateBlock.bind(bioService)
    const spy = vi
      .spyOn(bioService, "updateBlock")
      .mockImplementationOnce(async (...args) => {
        await save(id, { look: null })
        return save(...args)
      })
    setCaller(["bio"])
    const response = await callApi("PATCH", `/bio/blocks/${id}`, { look })
    spy.mockRestore()
    expect(response.status).toBe(403)
    const root = await bioService.getBioPage(null, false)
    expect(root?.blocks[0].look?.publish_clicks).toBeFalsy()
  })

  it("saves a QR code with its options and hides its short link from others", async () => {
    setCaller(["admin"])
    await bioService.upsertBioPage(FULL_PAGE)
    const send = async (body: object) =>
      callApi("POST", "/bio/blocks", { block_type: "qr", ...body })
    const extra = { qr_style: "ink", qr_photo: true }
    const created = await send({
      title: "Inquadrami",
      bento_size: "1x1",
      look: { show: "desktop" },
      extra,
      translation: { title: "Scan me" },
    })
    expect(created.status).toBe(201)
    const { id, ...saved } = await created.json()
    expect(saved).toMatchObject({ url_id: null, direct_url: null, extra })

    expect((await send({ bento_size: "4x1" })).status).toBe(400)
    expect(
      (await send({ direct_url: `https://a.test/${"x".repeat(400)}` })).status
    ).toBe(400)

    const { rows } = await (poolHolder.current as Pool).query(
      "INSERT INTO urls (original_url, short_code) VALUES ('https://a.test', 'talk') RETURNING id"
    )
    const patch = { url_id: Number(rows[0].id) }
    expect((await callApi("PATCH", `/bio/blocks/${id}`, patch)).status).toBe(
      200
    )
    setCaller(["bio"])
    const { blocks } = await (await callApi("GET", "/bio/page")).json()
    const seen = blocks.find((block: { id: number }) => block.id === id)
    expect(seen).toMatchObject({ block_type: "qr", hasShortLink: true, extra })
    expect(seen).not.toHaveProperty("url_id")
  })

  it("stores the cards to play with and the change of page", async () => {
    setCaller(["admin"])
    await bioService.upsertBioPage(FULL_PAGE)
    const items = [{ title: "A", image_url: "/bio-assets/avatar.png" }]
    for (const card of [
      { block_type: "carousel", extra: { items } },
      { block_type: "compare", extra: { items } },
      { block_type: "scratch", content: "Secret" },
      { block_type: "marquee", content: "One\nTwo", subtitle: "right" },
    ])
      expect((await callApi("POST", "/bio/blocks", card)).status).toBe(201)
    expect(
      (await callApi("POST", "/bio/blocks", { block_type: "scratch" })).status
    ).toBe(400)
    const patch = { theme_preset: "arcade", style: { transition: "cube" } }
    const changed = await callApi("PATCH", "/bio/page", patch)
    expect(changed.status).toBe(200)
    expect(await changed.json()).toMatchObject(patch)
  })

  it("keeps the commands of a terminal in its translation", async () => {
    setCaller(["admin"])
    await bioService.upsertBioPage(FULL_PAGE)
    const create = async (content: string) =>
      (
        await callApi("POST", "/bio/blocks", {
          block_type: "terminal",
          content: "projects=Hello",
          translation: { content },
        })
      ).status
    expect(await create("projects=Ciao")).toBe(201)
    expect(await create("")).toBe(201)
    expect(await create("Progetti=Ciao")).toBe(400)
  })

  it("explains which field failed and why for widget validation errors", async () => {
    setCaller(["admin"])
    await bioService.upsertBioPage(FULL_PAGE)

    // POST /bio/pages with a document holding a terminal with custom commands
    const pageRes = await callApi("POST", "/bio/pages", {
      slug: "bad-term",
      document: {
        page: FULL_PAGE,
        blocks: [
          {
            id: null,
            fields: { block_type: "terminal", content: "about=Hello" },
          },
        ],
      },
    })
    expect(pageRes.status).toBe(400)
    const pageErr = (await pageRes.json()).error
    expect(pageErr).toContain("blocks[0].fields.content")
    expect(pageErr).toContain("help, projects, cv, contact")
    expect(pageErr).not.toBe("Invalid input")

    // POST /bio/blocks reports field path and clear reason in bodyErrors
    for (const [body, field, pattern] of [
      [
        { block_type: "terminal", content: "whoami=Gabriele" },
        "content",
        /help, projects, cv, contact/,
      ],
      [{ block_type: "stats", content: "OnlyOne=1" }, "content", /2 to 4/],
      [{ block_type: "tech", content: "COBOL" }, "content", /React/],
      [
        {
          block_type: "location",
          title: "Milano",
          subtitle: "nowhere",
          content: "Europe/Rome",
        },
        "subtitle",
        /latitude and longitude/,
      ],
      [
        {
          block_type: "location",
          title: "Milano",
          subtitle: "45.5,9.2",
          content: "Mars/Olympus",
        },
        "content",
        /time zone/,
      ],
      [
        { block_type: "activity", content: "not-a-repo" },
        "content",
        /owner\/repository/,
      ],
      [
        { block_type: "contributions", title: "bad login!" },
        "title",
        /GitHub username/,
      ],
      [{ block_type: "marquee", content: "   " }, "content", /1 to 20/],
      [
        { block_type: "section", title: "S", content: "nope" },
        "content",
        /Not allowed/,
      ],
    ] as const) {
      const res = await callApi("POST", "/bio/blocks", body)
      expect(res.status, body.block_type).toBe(400)
      const issue = (await res.json()).bodyErrors.issues[0]
      expect(issue.path).toEqual([field])
      expect(issue.message).toMatch(pattern)
      expect(issue.message).not.toBe("Invalid input")
    }

    // PATCH /bio/blocks/:id includes the field name and reason
    const created = await (
      await callApi("POST", "/bio/blocks", {
        block_type: "terminal",
        content: "help=Hi",
      })
    ).json()
    const patched = await callApi("PATCH", `/bio/blocks/${created.id}`, {
      content: "custom=Hi",
    })
    expect(patched.status).toBe(400)
    expect((await patched.json()).error).toMatch(
      /^content:.*help, projects, cv, contact/
    )

    // PUT /bio/document pinpoints the offending block and field
    const root = await bioService.getBioPage()
    const docRes = await callApi("PUT", "/bio/document", {
      revision: root?.page.updated_at,
      page: FULL_PAGE,
      blocks: [
        { id: null, fields: { block_type: "text", content: "Ok" } },
        { id: null, fields: { block_type: "terminal", content: "foo=bar" } },
      ],
    })
    expect(docRes.status).toBe(400)
    expect((await docRes.json()).error).toMatch(
      /^blocks\[1\]\.fields\.content:.*help, projects, cv, contact/
    )
  })

  it("moves the date of a block only when the block changes", async () => {
    setCaller(["admin"])
    await bioService.upsertBioPage(FULL_PAGE)
    const now = { block_type: "now" as const, content: "Building" }
    const { id, updated_at } = await bioService.createBlock(now)
    const other = await bioService.createBlock({ ...now, content: "Other" })
    const date = async (blockId: number) =>
      (await bioService.getBioPage(null, false))?.blocks.find(
        (block) => block.id === blockId
      )?.updated_at

    await bioService.updateBlock(id, now)
    await bioService.reorderBlocks({ ids: [other.id, id] })
    expect(await date(id)).toEqual(updated_at)
    await bioService.updateBlock(id, { content: "Shipping" })
    expect(+((await date(id)) ?? 0)).toBeGreaterThan(+updated_at)
  })

  it("enforces url_id restrictions and opaque short-link references for bio-only callers", async () => {
    const pool = poolHolder.current as Pool
    // Check 403 BEFORE any DB lookup even when no root page exists
    setCaller(["bio"])
    const createSpy = vi.spyOn(bioService, "createBlock")
    const updateSpy = vi.spyOn(bioService, "updateBlock")

    const postNoRoot = await callApi("POST", "/bio/blocks", {
      block_type: "link",
      url_id: 999999,
      title: "Fake URL",
    })
    expect(postNoRoot.status).toBe(403)
    expect(createSpy).not.toHaveBeenCalled()

    const patchNoRoot = await callApi("PATCH", "/bio/blocks/999", {
      url_id: 999999,
    })
    expect(patchNoRoot.status).toBe(403)
    expect(updateSpy).not.toHaveBeenCalled()

    createSpy.mockRestore()
    updateSpy.mockRestore()

    // Seed page and short-link blocks
    const { urlId, shortBlock, directBlock, imageBlock } =
      await seedPageWithBlocks(pool)
    setCaller(["bio"])

    // Rejects existing and fabricated url_id on POST and PATCH
    for (const targetUrlId of [urlId, 424242]) {
      const postRes = await callApi("POST", "/bio/blocks", {
        block_type: "link",
        url_id: targetUrlId,
      })
      expect(postRes.status).toBe(403)

      const patchRes = await callApi("PATCH", `/bio/blocks/${directBlock.id}`, {
        url_id: targetUrlId,
        direct_url: null,
      })
      expect(patchRes.status).toBe(403)
    }
    expect(revalidateTagMock).not.toHaveBeenCalled()

    // GET returns opaque reference for short-link blocks without leaking url_id/short_code
    const getRes = await callApi("GET", "/bio/page")
    expect(getRes.status).toBe(200)
    const getBody = await getRes.json()
    expect(getBody.blocks).toHaveLength(3)

    for (const opaque of [getBody.blocks[0], getBody.blocks[2]]) {
      expect(opaque.hasShortLink).toBe(true)
      expect(opaque.direct_url).toBeNull()
      expect(Object.hasOwn(opaque, "url_id")).toBe(false)
      expect(Object.hasOwn(opaque, "short_code")).toBe(false)
    }
    expect(getBody.blocks[1]).toMatchObject({
      id: directBlock.id,
      direct_url: "https://example.org/direct",
      url_id: null,
    })
    expect(Object.hasOwn(getBody.blocks[1], "hasShortLink")).toBe(false)

    // PATCH omitting url_id preserves it in DB and still redacts response
    const patchTitle = await callApi("PATCH", `/bio/blocks/${shortBlock.id}`, {
      title: "Renamed by bio role",
    })
    expect(patchTitle.status).toBe(200)
    const patchedBody = await patchTitle.json()
    expect(patchedBody.title).toBe("Renamed by bio role")
    expect(patchedBody.hasShortLink).toBe(true)
    expect(Object.hasOwn(patchedBody, "url_id")).toBe(false)
    expect(Object.hasOwn(patchedBody, "short_code")).toBe(false)
    expect(revalidateTagMock).toHaveBeenCalledWith(BIO_CACHE_TAG)

    // Verify admin still sees the preserved url_id and short_code
    setCaller(["admin"])
    const adminGet = await callApi("GET", "/bio/page")
    const adminBody = await adminGet.json()
    expect(adminBody.blocks[0]).toMatchObject({
      id: shortBlock.id,
      title: "Renamed by bio role",
      url_id: urlId,
      short_code: "short1",
    })

    // bio-only can still mutate direct links, detach a short link (url_id: null), reorder, and delete
    setCaller(["bio"])
    revalidateTagMock.mockClear()

    const putPageRes = await callApi("PUT", "/bio/page", {
      ...FULL_PAGE,
      bio: "Edited by bio role",
    })
    expect(putPageRes.status).toBe(200)

    const createDirectRes = await callApi("POST", "/bio/blocks", {
      block_type: "text",
      title: "Note",
      content: "Hello",
    })
    expect(createDirectRes.status).toBe(201)
    const createdText = await createDirectRes.json()

    const detachRes = await callApi("PATCH", `/bio/blocks/${shortBlock.id}`, {
      url_id: null,
      direct_url: "https://example.org/replaced",
    })
    expect(detachRes.status).toBe(200)
    expect(await detachRes.json()).toMatchObject({
      id: shortBlock.id,
      url_id: null,
      direct_url: "https://example.org/replaced",
    })

    const reorderRes = await callApi("PUT", "/bio/blocks/order", {
      ids: [createdText.id, imageBlock.id, directBlock.id, shortBlock.id],
    })
    expect(reorderRes.status).toBe(204)

    const deleteRes = await callApi("DELETE", `/bio/blocks/${createdText.id}`)
    expect(deleteRes.status).toBe(204)

    expect(revalidateTagMock).toHaveBeenCalledTimes(5)
  })

  it("allows bio + viewer callers to associate existing url_id without granting urls:write", async () => {
    const pool = poolHolder.current as Pool
    const urlId = await seedShortUrl(pool, "linked")
    await bioService.upsertBioPage(FULL_PAGE)
    setCaller(["bio", "viewer"])

    const postBlock = await callApi("POST", "/bio/blocks", {
      block_type: "link",
      url_id: urlId,
      title: "Associated",
    })
    expect(postBlock.status).toBe(201)
    const created = await postBlock.json()
    expect(created.url_id).toBe(urlId)

    const getRes = await callApi("GET", "/bio/page")
    expect(getRes.status).toBe(200)
    const body = await getRes.json()
    expect(body.blocks[0]).toMatchObject({
      id: created.id,
      url_id: urlId,
      short_code: "linked",
    })

    const patchRes = await callApi("PATCH", `/bio/blocks/${created.id}`, {
      url_id: urlId,
      title: "Still associated",
    })
    expect(patchRes.status).toBe(200)
    expect(await patchRes.json()).toMatchObject({
      id: created.id,
      url_id: urlId,
      title: "Still associated",
    })

    // Non-existent url_id reaches the service and maps FK error to 400 (not 403)
    const missingUrlRes = await callApi("POST", "/bio/blocks", {
      block_type: "link",
      url_id: 987654,
    })
    expect(missingUrlRes.status).toBe(400)
    expect(await missingUrlRes.json()).toEqual({
      error: "Short link does not exist",
    })

    // Still cannot create short URLs
    const createUrlRes = await callApi("POST", "/urls", {
      url: "https://example.org",
    })
    expect(createUrlRes.status).toBe(403)
  })

  it("grants admin full access and invalidates cache only on mutations", async () => {
    const pool = poolHolder.current as Pool
    const urlId = await seedShortUrl(pool, "adm")
    setCaller(["admin"])

    const putRes = await callApi("PUT", "/bio/page", FULL_PAGE)
    expect(putRes.status).toBe(200)
    expect(revalidateTagMock).toHaveBeenCalledTimes(1)

    const postRes = await callApi("POST", "/bio/blocks", {
      block_type: "social",
      url_id: urlId,
      title: "GitHub",
    })
    expect(postRes.status).toBe(201)
    const block = await postRes.json()
    expect(revalidateTagMock).toHaveBeenCalledTimes(2)

    const getRes = await callApi("GET", "/bio/page")
    expect(getRes.status).toBe(200)
    const getBody = await getRes.json()
    expect(getBody.blocks[0]).toMatchObject({
      id: block.id,
      url_id: urlId,
      short_code: "adm",
    })
    expect(revalidateTagMock).toHaveBeenCalledTimes(2)

    const patchRes = await callApi("PATCH", `/bio/blocks/${block.id}`, {
      title: "GitHub Profile",
    })
    expect(patchRes.status).toBe(200)
    expect(revalidateTagMock).toHaveBeenCalledTimes(3)

    const orderRes = await callApi("PUT", "/bio/blocks/order", {
      ids: [block.id],
    })
    expect(orderRes.status).toBe(204)
    expect(revalidateTagMock).toHaveBeenCalledTimes(4)

    const delRes = await callApi("DELETE", `/bio/blocks/${block.id}`)
    expect(delRes.status).toBe(204)
    expect(revalidateTagMock).toHaveBeenCalledTimes(5)
  })
})

describe("bio API validation, 404s, and service error mapping", () => {
  it("rejects partial PUT /bio/page payloads with 400 and preserves existing page", async () => {
    const initialRes = await callApi("PUT", "/bio/page", FULL_PAGE)
    expect(initialRes.status).toBe(200)
    const initialPage = await initialRes.json()
    revalidateTagMock.mockClear()

    // Partial payload with only display_name must fail with 400
    const onlyName = await callApi("PUT", "/bio/page", {
      display_name: "Overwritten",
    })
    expect(onlyName.status).toBe(400)

    // Omitting any single field must fail with 400
    for (const key of Object.keys(FULL_PAGE) as Array<keyof typeof FULL_PAGE>) {
      const { [key]: _omitted, ...partial } = FULL_PAGE
      const res = await callApi("PUT", "/bio/page", partial)
      expect(res.status).toBe(400)
    }

    // Extra unknown field must fail with 400
    const extraField = await callApi("PUT", "/bio/page", {
      ...FULL_PAGE,
      unexpected: true,
    })
    expect(extraField.status).toBe(400)
    expect(revalidateTagMock).not.toHaveBeenCalled()

    // Existing published page remains untouched
    const getRes = await callApi("GET", "/bio/page")
    expect(getRes.status).toBe(200)
    const { page } = await getRes.json()
    expect(page.id).toBe(initialPage.id)
    expect(page.is_published).toBe(true)
    expect(page.display_name).toBe("Gabriele")
    expect(page.accent_color).toBe("#112233")
  })

  it("patches only the given page fields", async () => {
    const missingName = await callApi("PATCH", "/bio/page", { bio: "x" })
    expect(missingName.status).toBe(400)
    expect(
      (await callApi("PATCH", "/bio/page", { display_name: "New" })).status
    ).toBe(200)

    await callApi("PUT", "/bio/page", FULL_PAGE)
    // A read-merge-write would let overlapping patches undo each other.
    const patches = [
      { is_published: false },
      { bio: "Patched" },
      { style: { corners: "sharp" } },
      { style: { share: true } },
    ]
    const results = await Promise.all(
      patches.map((patch) => callApi("PATCH", "/bio/page", patch))
    )
    expect(results.map((r) => r.status)).toEqual([200, 200, 200, 200])
    const { page } = await (await callApi("GET", "/bio/page")).json()
    expect(page).toMatchObject({
      ...FULL_PAGE,
      is_published: false,
      bio: "Patched",
      style: { ...FULL_PAGE.style, corners: "sharp", share: true },
    })

    const unknown = await callApi("PATCH", "/bio/page", { unexpected: true })
    expect(unknown.status).toBe(400)
    setCaller(["viewer"])
    expect((await callApi("PATCH", "/bio/page", { bio: "x" })).status).toBe(403)
  })

  it("refuses an empty page address instead of changing the main page", async () => {
    await callApi("PUT", "/bio/page", FULL_PAGE)
    const before = await bioService.getBioPage()
    for (const [method, path, body] of [
      ["PATCH", "/bio/page", { display_name: "CV" }],
      ["PUT", "/bio/page", { ...FULL_PAGE, display_name: "CV" }],
      [
        "PUT",
        "/bio/document",
        { revision: before?.page.updated_at, page: FULL_PAGE, blocks: [] },
      ],
    ] as const)
      expect((await callApi(method, `${path}?page=`, body)).status).toBe(400)
    // The service itself does not take "" for the main page either.
    await expect(
      bioService.patchBioPage({ display_name: "CV" }, "")
    ).rejects.toMatchObject({ status: 404 })
    await expect(
      bioService.upsertBioPage({ display_name: "CV" }, "")
    ).rejects.toMatchObject({ status: 404 })
    expect(await bioService.getBioPage()).toEqual(before)
  })

  it("refuses languages browsers do not know, and still reads stored ones", async () => {
    await callApi("PUT", "/bio/page", FULL_PAGE)
    const words = { bio: "Hi", badge_text: "", avatar_alt: "" }
    for (const lang of ["en_US", "it-", "x", "a&b", 'a"b<c>']) {
      for (const body of [{ lang }, { translation: { lang, ...words } }]) {
        const refused = await callApi("PATCH", "/bio/page", body)
        expect(refused.status).toBe(400)
        expect((await refused.json()).bodyErrors.issues[0].message).toMatch(
          /language code/
        )
      }
      const page = { ...FULL_PAGE, lang }
      expect((await callApi("PUT", "/bio/page", page)).status).toBe(400)
    }
    for (const lang of ["en", "pt-BR", "zh-Hant"])
      expect((await callApi("PATCH", "/bio/page", { lang })).status).toBe(200)

    const pool = poolHolder.current as Pool
    await pool.query(
      `UPDATE bio_pages SET lang = 'en_US', translation = '{"lang":"a&b","bio":"Hi"}'`
    )
    expect(await sitemap()).toEqual([
      expect.not.objectContaining({ alternates: expect.anything() }),
    ])
    expect((await callApi("GET", "/bio/page")).status).toBe(200)
    expect((await callApi("POST", "/bio/pages", { slug: "cv" })).status).toBe(
      201
    )
    expect((await callApi("PATCH", "/bio/page", { bio: "x" })).status).toBe(200)
    const fixed = { lang: "it", translation: { lang: "en", ...words } }
    expect((await callApi("PATCH", "/bio/page", fixed)).status).toBe(200)
    expect((await sitemap())[0].alternates?.languages).toEqual({
      it: expect.stringMatching(/\?lang=it$/),
      en: expect.stringMatching(/\?lang=en$/),
    })
  })

  it("refuses a second language that is the first one again", async () => {
    const words = { bio: "Hi", badge_text: "", avatar_alt: "" }
    const second = (lang: string) => ({ translation: { lang, ...words } })
    const patch = async (body: object) =>
      (await callApi("PATCH", "/bio/page", body)).status
    // Also in the patch that creates the page.
    expect(
      await patch({ display_name: "A", lang: "en", ...second("en-US") })
    ).toBe(400)
    await callApi("PUT", "/bio/page", FULL_PAGE)
    expect(await patch(second("it"))).toBe(400)
    expect(await patch(second("IT-CH"))).toBe(400)
    expect(await patch(second("en"))).toBe(200)
    expect(await patch({ lang: "en-GB" })).toBe(400)
    // Together they are fine, and nothing of the refused ones was saved.
    expect(await bioService.getBioPage()).toMatchObject({
      page: { lang: "it", translation: { lang: "en" } },
    })
    expect(await patch({ lang: "en", ...second("it") })).toBe(200)

    const page = { ...FULL_PAGE, lang: "en", ...second("en-US") }
    const saved = await callApi("PUT", "/bio/document", {
      revision: (await bioService.getBioPage())?.page.updated_at,
      page,
      blocks: [],
    })
    expect(saved.status).toBe(400)
    expect((await saved.json()).error).toMatch(/second language/)
    expect((await callApi("PUT", "/bio/page", page)).status).toBe(400)

    // A page stored like this before can still be published or renamed.
    const pool = poolHolder.current as Pool
    await pool.query("UPDATE bio_pages SET lang = 'it'")
    expect(await patch({ is_published: false })).toBe(200)
    expect(await patch({ translation: null })).toBe(200)
  })

  it("returns 404 across endpoints when the root bio page does not exist", async () => {
    const getRes = await callApi("GET", "/bio/page")
    expect(getRes.status).toBe(404)
    expect(await getRes.json()).toEqual({ error: "Bio page not found" })

    const postRes = await callApi("POST", "/bio/blocks", {
      block_type: "text",
      content: "Orphan",
    })
    expect(postRes.status).toBe(404)
    expect(await postRes.json()).toEqual({ error: "Bio page not found" })

    const patchRes = await callApi("PATCH", "/bio/blocks/1", {
      title: "Orphan",
    })
    expect(patchRes.status).toBe(404)
    expect(await patchRes.json()).toEqual({ error: "Bio block not found" })

    const deleteRes = await callApi("DELETE", "/bio/blocks/1")
    expect(deleteRes.status).toBe(404)
    expect(await deleteRes.json()).toEqual({ error: "Bio block not found" })

    const orderRes = await callApi("PUT", "/bio/blocks/order", { ids: [] })
    expect(orderRes.status).toBe(404)
    expect(await orderRes.json()).toEqual({ error: "Bio page not found" })

    expect(revalidateTagMock).not.toHaveBeenCalled()
  })

  it("maps BioError 400/404 responses and does not swallow unknown errors", async () => {
    const pool = poolHolder.current as Pool
    const { urlId, shortBlock, directBlock } = await seedPageWithBlocks(pool)
    revalidateTagMock.mockClear()

    // FK violation on createBlock -> 400
    const badFkCreate = await callApi("POST", "/bio/blocks", {
      block_type: "link",
      url_id: 999999,
    })
    expect(badFkCreate.status).toBe(400)
    expect(await badFkCreate.json()).toEqual({
      error: "Short link does not exist",
    })

    // Invalid merged patch (both url_id and direct_url set) -> 400
    const dualTarget = await callApi("PATCH", `/bio/blocks/${directBlock.id}`, {
      url_id: urlId,
    })
    expect(dualTarget.status).toBe(400)
    expect(await dualTarget.json()).toEqual({
      error: "Invalid block destination",
    })

    // Non-existent block id -> 404
    const missingPatch = await callApi("PATCH", "/bio/blocks/9999", {
      title: "Missing",
    })
    expect(missingPatch.status).toBe(404)
    expect(await missingPatch.json()).toEqual({ error: "Bio block not found" })

    const missingDelete = await callApi("DELETE", "/bio/blocks/9999")
    expect(missingDelete.status).toBe(404)
    expect(await missingDelete.json()).toEqual({ error: "Bio block not found" })

    // Invalid block id path parameter -> 400
    for (const badId of ["abc", "0", "-5"]) {
      expect((await callApi("PATCH", `/bio/blocks/${badId}`, {})).status).toBe(
        400
      )
      expect((await callApi("DELETE", `/bio/blocks/${badId}`)).status).toBe(400)
    }

    // Invalid reorder sets -> 400
    for (const ids of [
      [shortBlock.id],
      [shortBlock.id, shortBlock.id],
      [shortBlock.id, directBlock.id, 9999],
    ]) {
      const orderRes = await callApi("PUT", "/bio/blocks/order", { ids })
      expect(orderRes.status).toBe(400)
      expect(await orderRes.json()).toEqual({
        error: "Include each block of this page exactly once",
      })
    }

    // Unknown errors must not be swallowed into 400
    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {})
    const upsertSpy = vi
      .spyOn(bioService, "upsertBioPage")
      .mockRejectedValueOnce(new Error("database offline"))
    try {
      const crashRes = await callApi("PUT", "/bio/page", FULL_PAGE)
      expect(crashRes.status).toBe(500)
    } finally {
      upsertSpy.mockRestore()
      consoleErrorSpy.mockRestore()
    }

    expect(revalidateTagMock).not.toHaveBeenCalled()
  })
})

describe("OpenAPI document generation", () => {
  it("exposes all bio routes with inherited 401/403 responses and strict PUT /bio/page body", async () => {
    const res = await getOpenApi()
    expect(res.status).toBe(200)
    const doc = (await res.json()) as {
      paths: Record<
        string,
        Record<
          string,
          {
            responses: Record<string, unknown>
            requestBody?: {
              content: {
                "application/json": {
                  schema: {
                    required?: string[]
                    properties?: Record<string, { default?: unknown }>
                  }
                }
              }
            }
          }
        >
      >
    }

    expect(Object.keys(doc.paths["/bio/page"].get.responses).sort()).toEqual([
      "200",
      "401",
      "403",
      "404",
    ])
    expect(Object.keys(doc.paths["/bio/page"].put.responses).sort()).toEqual([
      "200",
      "400",
      "401",
      "403",
      "404",
      "413",
    ])
    expect(Object.keys(doc.paths["/bio/blocks"].post.responses).sort()).toEqual(
      ["201", "400", "401", "403", "404", "413"]
    )
    expect(
      Object.keys(doc.paths["/bio/blocks/{id}"].patch.responses).sort()
    ).toEqual(["200", "400", "401", "403", "404", "413"])
    expect(
      Object.keys(doc.paths["/bio/blocks/{id}"].delete.responses).sort()
    ).toEqual(["204", "401", "403", "404"])
    expect(
      Object.keys(doc.paths["/bio/blocks/order"].put.responses).sort()
    ).toEqual(["204", "400", "401", "403", "404", "413"])

    const putSchema =
      doc.paths["/bio/page"].put.requestBody?.content["application/json"].schema
    expect(putSchema?.required?.slice().sort()).toEqual(
      Object.keys(FULL_PAGE).sort()
    )
    for (const prop of Object.values(putSchema?.properties ?? {})) {
      expect(prop.default).toBeUndefined()
    }
  })
})

it("restricts batched bio counts to URL readers", async () => {
  const id = await seedShortUrl(poolHolder.current as Pool)
  const counts = () => callApi("POST", "/bio/clicks", { ids: [id, id] })
  setCaller(null)
  expect((await counts()).status).toBe(401)
  setCaller(["bio"])
  expect((await counts()).status).toBe(403)
  setCaller(["viewer"])
  const response = await counts()
  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({})
})

describe("PUT /bio/document", () => {
  const text = (title: string) => ({ block_type: "text" as const, title })

  it("takes a page with every block, item and option there can be", async () => {
    poolHolder.current = await resetDatabase()
    setCaller(["admin"])
    const fields = bioBlockSchema.parse({
      block_type: "faq",
      title: "Questions",
      look: { phone: {}, tablet: {}, publish_clicks: false },
      translation: {},
      extra: {
        contexts: Array.from({ length: 10 }, (_, i) => `c${i}`),
        lang: "en",
        keywords: "words",
        phone_order: "first",
        collapse: false,
        sticky: false,
        count: 1,
        ends_at: null,
        location: "Milan",
        time_zone: "Europe/Rome",
        qr_style: DEFAULT_QR_STYLE,
        qr_photo: false,
        items: Array.from({ length: BIO_MAX_ITEMS }, () => ({ title: "Q" })),
      },
    })
    const blocks = Array(BIO_MAX_BLOCKS).fill({ id: null, fields })
    const saved = await callApi("PUT", "/bio/document", {
      revision: null,
      page: FULL_PAGE,
      blocks,
    })
    expect(saved.status).toBe(200)
    const { blocks: stored } = await saved.json()
    expect(stored).toHaveLength(BIO_MAX_BLOCKS)
    expect(stored.at(-1).extra.items).toHaveLength(BIO_MAX_ITEMS)
    const draft = { page: FULL_PAGE, blocks, publish_at: null }
    expect((await callApi("PUT", "/bio/draft", draft)).status).toBe(200)
  })

  it("creates the page, then patches, adds, reorders and deletes in one save", async () => {
    poolHolder.current = await resetDatabase()
    setCaller(["admin"])
    const first = await callApi("PUT", "/bio/document", {
      revision: null,
      page: FULL_PAGE,
      blocks: ["A", "B"].map((title) => ({ id: null, fields: text(title) })),
    })
    expect(first.status).toBe(200)
    const saved = await first.json()
    const [a, b] = saved.blocks
    expect(saved.page.style).toEqual(FULL_PAGE.style)

    const body = {
      revision: saved.page.updated_at,
      page: {
        ...FULL_PAGE,
        theme_preset: "neo-brutal",
        style: { ...FULL_PAGE.style, corners: "sharp" },
      },
      blocks: [
        { id: null, fields: text("C") },
        {
          id: b.id,
          fields: { title: "B2", color: "#ff8800", look: { object: "cube" } },
        },
      ],
    }
    const second = await callApi("PUT", "/bio/document", body)
    const next = await second.json()
    expect(second.status).toBe(200)
    expect(next.page).toMatchObject({
      theme_preset: "neo-brutal",
      style: { corners: "sharp" },
    })
    expect(next.blocks).toMatchObject([
      { title: "C", position: 0 },
      {
        id: b.id,
        title: "B2",
        color: "#ff8800",
        look: { cards: "auto", corners: "auto", object: "cube" },
        position: 1,
      },
    ])

    // The same revision again is stale, and a bad block saves nothing.
    expect((await callApi("PUT", "/bio/document", body)).status).toBe(409)
    const bad = await callApi("PUT", "/bio/document", {
      ...body,
      revision: next.page.updated_at,
      page: { ...FULL_PAGE, display_name: "Lost" },
      blocks: [{ id: a.id, fields: text("Deleted before") }],
    })
    expect(bad.status).toBe(404)
    const root = await bioService.getBioPage()
    expect(root?.page.display_name).toBe(FULL_PAGE.display_name)
    expect(root?.blocks).toHaveLength(2)
  })

  it("answers 409 to the second of two first saves", async () => {
    const pool = await resetDatabase()
    poolHolder.current = pool
    setCaller(["admin"])
    // The first save commits right after the second one found no page.
    const client = await pool.connect()
    const run = client.query.bind(client)
    const query = vi.spyOn(client, "query")
    query.mockImplementation((async (sql: string, params?: unknown[]) => {
      const result = await run(sql, params)
      if (/FOR UPDATE$/.test(sql))
        await run(
          "INSERT INTO bio_pages(is_root,display_name) VALUES(TRUE,'First')"
        )
      return result
    }) as never)
    const second = await callApi("PUT", "/bio/document", {
      revision: null,
      page: FULL_PAGE,
      blocks: [],
    })
    query.mockRestore()
    expect(second.status).toBe(409)
  })

  it("moves pages to a project only for those who can edit", async () => {
    poolHolder.current = await resetDatabase()
    await bioService.createPage("cv")
    const move = (slugs: string[]) =>
      callApi("PATCH", "/bio/pages", { slugs, project: "Mine" })
    setCaller(["viewer"])
    expect((await move(["cv"])).status).toBe(403)
    setCaller(["bio"])
    expect((await move([])).status).toBe(400)
    expect((await move(["gone"])).status).toBe(404)
    expect((await move(["cv"])).status).toBe(204)
    expect(await bioService.listPages()).toMatchObject([
      { slug: "cv", project: "Mine" },
    ])
  })

  it("chooses the photo of many pages without moving them", async () => {
    poolHolder.current = await resetDatabase()
    await bioService.createPage("cv", { project: "Mine" })
    const change = (body: object) =>
      callApi("PATCH", "/bio/pages", { slugs: ["cv"], ...body })
    setCaller(["viewer"])
    expect((await change({ main_photo: true })).status).toBe(403)
    setCaller(["bio"])
    expect((await change({})).status).toBe(400)
    expect((await change({ main_photo: true, before: null })).status).toBe(400)
    expect((await change({ main_photo: true })).status).toBe(204)
    expect(await bioService.listPages()).toMatchObject([
      { slug: "cv", project: "Mine", main_photo: true },
    ])
  })

  it("changes folders only for those who can edit", async () => {
    poolHolder.current = await resetDatabase()
    const { id } = await bioService.createPage("cv")
    const calls = [
      ["POST", "/bio/folders", { name: "A", slugs: ["cv"] }, 204],
      ["POST", "/bio/folders", { name: "B" }, 204],
      ["POST", "/bio/folders", { name: "C", slugs: ["gone"] }, 404],
      ["PATCH", "/bio/folders", { name: "B", before: "A" }, 204],
      ["PATCH", "/bio/folders", { name: "C", before: null }, 404],
      ["POST", "/bio/folders/sort", { name: "A" }, 204],
      ["POST", "/bio/folders/remove", { name: "A" }, 200],
      ["POST", "/bio/folders/remove", { name: "A" }, 404],
      [
        "POST",
        "/bio/folders/restore",
        { name: "A", before: null, pages: [id] },
        204,
      ],
    ] as const
    for (const [method, path, body, status] of calls) {
      setCaller(["viewer"])
      expect((await callApi(method, path, body)).status).toBe(403)
      setCaller(["bio"])
      expect((await callApi(method, path, body)).status).toBe(status)
    }
    expect(await bioService.listFolders()).toEqual(["B", "A"])
    setCaller(["admin"])
    const rename = (merge?: boolean) =>
      callApi("POST", "/projects/rename", { from: "A", to: "B", merge })
    expect((await rename(false)).status).toBe(409)
    expect((await rename()).status).toBe(204)
    expect(await bioService.listFolders()).toEqual(["B"])
  })

  it("puts back a folder with more pages than other arrays may have", async () => {
    const pool = await resetDatabase()
    poolHolder.current = pool
    setCaller(["admin"])
    await bioService.createFolder("Big")
    // Places run against ids and addresses, so only the sent order fits.
    await pool.query(
      `INSERT INTO bio_pages (slug, display_name, project, position)
       SELECT 'p' || n, 'P', 'Big', 5001 - n FROM generate_series(1, 5000) n`
    )
    const inside = async (project: string | null) =>
      (
        await pool.query<{ slug: string }>(
          `SELECT slug FROM bio_pages WHERE slug IS NOT NULL
           AND project IS NOT DISTINCT FROM $1 ORDER BY position, slug`,
          [project]
        )
      ).rows.map(({ slug }) => slug)
    const before = await inside("Big")
    const removed = await callApi("POST", "/bio/folders/remove", {
      name: "Big",
    })
    const body = await removed.json()
    expect(body.pages).toHaveLength(5000)
    expect(await inside("Big")).toEqual([])
    const restored = await callApi("POST", "/bio/folders/restore", body)
    expect(restored.status).toBe(204)
    expect(await inside("Big")).toEqual(before)
  })

  it("reads the blocks once, and refuses a block of another page", async () => {
    const pool = await resetDatabase()
    poolHolder.current = pool
    setCaller(["admin"])
    await bioService.upsertBioPage(FULL_PAGE)
    await bioService.createPage("cv")
    const foreign = await bioService.createBlock(text("Other"), "cv")
    for (const title of ["A", "B", "C"])
      await bioService.createBlock(text(title))
    const before = await bioService.getBioPage()
    const ids = before?.blocks.map((b) => b.id) ?? []
    const save = (blocks: number[]) =>
      callApi("PUT", "/bio/document", {
        revision: before?.page.updated_at,
        page: { ...FULL_PAGE, display_name: "Changed" },
        blocks: blocks.map((id) => ({ id, fields: { title: `T${id}` } })),
      })

    const refused = await save([...ids, foreign.id])
    expect(refused.status).toBe(404)
    expect(await refused.json()).toEqual({ error: "Bio block not found" })
    expect(await bioService.getBioPage()).toEqual(before)
    expect((await bioService.getBioPage("cv"))?.blocks[0].title).toBe("Other")

    const query = vi.spyOn(await pool.connect(), "query")
    const saved = await (await save(ids.toReversed())).json()
    const reads = query.mock.calls.filter(([sql]) =>
      /^SELECT \* FROM bio_blocks/.test(String(sql))
    )
    query.mockRestore()
    expect(reads).toHaveLength(1)
    expect(saved.blocks.map((b: { title: string }) => b.title)).toEqual(
      ids.toReversed().map((id) => `T${id}`)
    )
  })

  it("answers 409 when a merge moved one of its links meanwhile", async () => {
    const pool = await resetDatabase()
    poolHolder.current = pool
    setCaller(["admin"])
    const kept = await seedShortUrl(pool, "keep")
    const { urlId, shortBlock } = await seedPageWithBlocks(pool)
    const other = await bioService.createPage("cv")
    await pool.query(
      "UPDATE bio_pages SET updated_at = now() - interval '1 minute'"
    )
    const revision = async () =>
      (await bioService.getBioPage())?.page.updated_at.toISOString()
    const before = await revision()
    const save = (url_id: number, from?: string) =>
      callApi("PUT", "/bio/document", {
        revision: from,
        page: FULL_PAGE,
        blocks: [{ id: shortBlock.id, fields: { url_id } }],
      })

    const merged = await callApi("POST", "/urls/keep/aliases", {
      aliasCode: "short1",
    })
    expect(merged.status).toBeLessThan(300)
    expect((await save(urlId, before)).status).toBe(409)
    expect((await save(kept, await revision())).status).toBe(200)
    // A page that does not use the link keeps its revision.
    const { rows } = await pool.query(
      "SELECT updated_at < now() - interval '30 seconds' AS same FROM bio_pages WHERE id = $1",
      [other.id]
    )
    expect(rows[0].same).toBe(true)
  })

  it("keeps a short link the caller cannot see and refuses a new one", async () => {
    const pool = await resetDatabase()
    poolHolder.current = pool
    const { page, urlId, shortBlock } = await seedPageWithBlocks(pool)
    setCaller(["bio"])
    const save = (fields: object) =>
      callApi("PUT", "/bio/document", {
        revision: page.updated_at,
        page: FULL_PAGE,
        blocks: [{ id: shortBlock.id, fields }],
      })
    expect((await save({ url_id: urlId })).status).toBe(403)
    const { rows } = await pool.query("SELECT updated_at FROM bio_pages")
    page.updated_at = new Date(rows[0].updated_at)
    const response = await save({ title: "Renamed" })
    expect(response.status).toBe(200)
    expect((await response.json()).blocks[0]).toMatchObject({
      title: "Renamed",
      hasShortLink: true,
    })
    expect((await bioService.getBioPage())?.blocks[0].url_id).toBe(urlId)
  })
})

it("keeps working on a database that a newer release already changed", async () => {
  const pool = await resetDatabase()
  poolHolder.current = pool
  setCaller(["admin"])
  const { directBlock, imageBlock } = await seedPageWithBlocks(pool)
  await pool.query(
    `ALTER TABLE bio_pages ADD COLUMN newer TEXT NOT NULL DEFAULT 'x'`
  )
  await pool.query(
    `ALTER TABLE bio_blocks ADD COLUMN newer TEXT NOT NULL DEFAULT 'x'`
  )
  await pool.query(
    `UPDATE bio_pages SET vcard = '{"email":"a@b.it","newer":1}',
 translation = '{"lang":"en","bio":"Hi","newer":1}'`
  )
  await pool.query(
    `UPDATE bio_blocks SET translation = '{"title":"T","newer":1}'`
  )
  revalidateTagMock.mockClear()

  expect((await bioService.getBioPage(null, true))?.blocks).toHaveLength(2)
  const patched = await callApi("PATCH", "/bio/page", { bio: "New" })
  expect(patched.status).toBe(200)
  expect(await patched.json()).not.toHaveProperty("newer")
  const title = { title: "New" }
  for (const [method, path, body, status] of [
    ["PATCH", `/bio/blocks/${directBlock.id}`, title, 200],
    ["POST", "/bio/blocks", { block_type: "text", ...title }, 201],
    ["PUT", "/bio/page", FULL_PAGE, 200],
    ["POST", "/bio/pages", { slug: "cv" }, 201],
    ["PATCH", "/bio/pages/cv", { slug: "me" }, 200],
  ] as const)
    expect((await callApi(method, path, body)).status).toBe(status)
  // Every change must reach the cached page, whatever else is invalidated.
  expect(
    revalidateTagMock.mock.calls.filter(([tag]) => tag === BIO_CACHE_TAG)
  ).toHaveLength(6)

  // What people send is still checked.
  for (const [path, body] of [
    ["/bio/page", { newer: "x" }],
    ["/bio/page", { vcard: { newer: 1 } }],
    [`/bio/blocks/${directBlock.id}`, { newer: "x" }],
    [`/bio/blocks/${directBlock.id}`, { translation: { newer: 1 } }],
  ] as const)
    expect((await callApi("PATCH", path, body)).status).toBe(400)

  // An editor opened before the release reads the answers of the new one.
  setCaller(["bio"])
  const answer = await (await callApi("GET", "/bio/page")).json()
  const { page, blocks } = BioPageWithBlocksResponse.parse({
    page: { ...answer.page, newer: "x" },
    blocks: answer.blocks.map((b: object) => ({ ...b, newer: "x" })),
  })
  expect(page).not.toHaveProperty("newer")
  // Without the flag, the next save would drop the link it hides.
  expect(blocks.find((b) => b.id === imageBlock.id)).toMatchObject({
    hasShortLink: true,
  })
})

it("refuses the block that would make a page impossible to save", async () => {
  const pool = await resetDatabase()
  poolHolder.current = pool
  setCaller(["admin"])
  const { id } = await bioService.upsertBioPage(FULL_PAGE)
  await pool.query(
    `INSERT INTO bio_blocks (page_id, block_type, position)
 SELECT $1, 'text', n FROM generate_series(0, 198) AS n`,
    [id]
  )
  const add = () => callApi("POST", "/bio/blocks", { block_type: "text" })
  expect((await add()).status).toBe(201)
  const refused = await add()
  expect(refused.status).toBe(400)
  expect((await refused.json()).error).toMatch(/at most 200 blocks/)

  const root = await bioService.getBioPage()
  const saved = await callApi("PUT", "/bio/document", {
    revision: root?.page.updated_at,
    page: FULL_PAGE,
    blocks: root?.blocks.map((b) => ({ id: b.id, fields: {} })),
  })
  expect(saved.status).toBe(200)
})

const picture = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: "#123456" } })
    .png()
    .toBuffer()

it("accepts uploads up to 4096 pixels per side", async () => {
  poolHolder.current = await resetDatabase()
  await expect(bioService.createAsset(await picture(4096, 1))).resolves.toMatch(
    /\.png$/
  )
  for (const [width, height] of [
    [4097, 1],
    [1, 4097],
  ])
    await expect(
      bioService.createAsset(await picture(width, height))
    ).rejects.toMatchObject({ status: 400, message: /4096 pixels/ })
  // The first bytes are right, the rest is not an image.
  await expect(
    bioService.createAsset(Buffer.from("\x89PNG\r\n\x1a\nrest", "latin1"))
  ).rejects.toMatchObject({ status: 400, message: /cannot be read/ })
  const { rows } = await poolHolder.current.query("SELECT 1 FROM bio_assets")
  expect(rows).toHaveLength(1)
})

it("stores uploads by content, serves them and drops old unused ones", async () => {
  const pool = await resetDatabase()
  poolHolder.current = pool
  const png = await picture(2, 2)
  const upload = (data: Buffer) =>
    callApi("POST", "/bio/assets", { data: data.toString("base64") })
  const read = (url: string) =>
    getAsset(new Request("http://localhost"), {
      params: Promise.resolve({ name: url.split("/").at(-1) ?? "" }),
    })

  setCaller(["viewer"])
  expect((await upload(png)).status).toBe(403)
  setCaller(["bio"])
  expect((await upload(Buffer.from("<svg/>"))).status).toBe(400)

  const { url } = await (await upload(png)).json()
  expect(url).toMatch(/^\/bio-assets\/u-.*\.png$/)
  const served = await read(url)
  expect(served.headers.get("content-type")).toBe("image/png")
  expect(Buffer.from(await served.arrayBuffer())).toEqual(png)

  await bioService.upsertBioPage({ ...FULL_PAGE, avatar_url: url })
  const unused = (await (await upload(png)).json()).url
  await pool.query(
    "UPDATE bio_assets SET unused_since = unused_since - interval '2 day'"
  )
  await upload(png)
  expect((await read(url)).status).toBe(200)
  expect((await read(unused)).status).toBe(404)
})

it("manages other pages, only for people who can write the bio", async () => {
  await callApi("PUT", "/bio/page", FULL_PAGE)
  expect((await callApi("POST", "/bio/pages", { slug: "cv" })).status).toBe(201)
  expect((await callApi("POST", "/bio/pages", { slug: "cv" })).status).toBe(409)
  const block = { block_type: "text", content: "Hi" }
  expect((await callApi("POST", "/bio/blocks?page=cv", block)).status).toBe(201)
  expect((await callApi("POST", "/bio/blocks?page=no", block)).status).toBe(404)
  const read = async (query: string) =>
    (await (await callApi("GET", `/bio/page${query}`)).json()).blocks.length
  expect([await read(""), await read("?page=cv")]).toEqual([0, 1])

  setCaller(["viewer"])
  expect((await callApi("GET", "/bio/pages")).status).toBe(200)
  for (const response of await Promise.all([
    callApi("POST", "/bio/pages", { slug: "x1" }),
    callApi("PATCH", "/bio/pages/cv", { slug: "x1" }),
    callApi("DELETE", "/bio/pages/cv"),
    callApi("GET", "/bio/feed?url=https://example.invalid/feed"),
  ]))
    expect(response.status).toBe(403)

  setCaller(["bio"])
  const feed = await callApi("GET", "/bio/feed?url=http://127.0.0.1/feed")
  expect(feed.status).toBe(400)
  expect((await callApi("PATCH", "/bio/pages/cv", { slug: "me" })).status).toBe(
    200
  )
  expect((await callApi("DELETE", "/bio/pages/me")).status).toBe(204)
})
