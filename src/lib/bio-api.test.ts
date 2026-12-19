import { NextRequest } from "next/server"
import type { Pool } from "pg"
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
import { GET as getOpenApi } from "@/app/openapi.json/route"
import { BIO_CACHE_TAG } from "./bio-cache"
import { bioService } from "./bio-service"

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
  const init: RequestInit = { method }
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
  const page = await bioService.upsertRootBioPage(FULL_PAGE)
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
    await bioService.upsertRootBioPage(FULL_PAGE)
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
    expect(await patchRes.json()).toEqual({ error: "Bio page not found" })

    const deleteRes = await callApi("DELETE", "/bio/blocks/1")
    expect(deleteRes.status).toBe(404)
    expect(await deleteRes.json()).toEqual({ error: "Bio page not found" })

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
      .spyOn(bioService, "upsertRootBioPage")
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
    ])
    expect(Object.keys(doc.paths["/bio/blocks"].post.responses).sort()).toEqual(
      ["201", "400", "401", "403", "404"]
    )
    expect(
      Object.keys(doc.paths["/bio/blocks/{id}"].patch.responses).sort()
    ).toEqual(["200", "400", "401", "403", "404"])
    expect(
      Object.keys(doc.paths["/bio/blocks/{id}"].delete.responses).sort()
    ).toEqual(["204", "401", "403", "404"])
    expect(
      Object.keys(doc.paths["/bio/blocks/order"].put.responses).sort()
    ).toEqual(["204", "400", "401", "403", "404"])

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
