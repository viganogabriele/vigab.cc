import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { DELETE } from "@/app/api/[...ts-rest]/route"
import { contract } from "./contract"
import { isLookupableShortCode, isSafeHttpUrl } from "./validations"

const { revalidateTagMock, unstableCacheMock } = vi.hoisted(() => ({
  revalidateTagMock: vi.fn(),
  unstableCacheMock: vi.fn(
    <T extends (...args: unknown[]) => unknown>(
      cb: T,
      _keyParts?: string[],
      _options?: { revalidate?: number | false; tags?: string[] }
    ) => cb
  ),
}))

vi.mock("next/cache", () => ({
  revalidateTag: revalidateTagMock,
  unstable_cache: unstableCacheMock,
}))

// Server actions require an authorized session; sign in as admin by default.
const { getAuthContextMock } = vi.hoisted(() => ({
  getAuthContextMock: vi.fn(async () => ({
    authenticated: true,
    role: "admin",
    roles: ["admin"],
  })),
}))

vi.mock("./auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./auth")>()),
  getAuthContext: getAuthContextMock,
}))

import {
  addAliasDirect,
  deleteUrlAction,
  promoteAliasAction,
  removeAlias,
  renameShortCodeAction,
} from "./actions"
import { BIO_CACHE_TAG } from "./bio-cache"
import { BioError } from "./bio-service"
import {
  resolveClickTargetCached,
  revalidateAllUrlTargets,
  revalidateUrlCodes,
  URL_CACHE_REVALIDATE_SECONDS,
  URL_CACHE_TAG_ALL,
  urlCodeCacheTag,
} from "./url-cache"
import { urlService } from "./url-service"

describe("redirect safety & lookup guards", () => {
  it("rejects unreachable API inputs", () => {
    expect(
      contract.addAlias.body.safeParse({ aliasCode: "v1.2" }).success
    ).toBe(false)
    for (const route of [contract.createUrl, contract.updateUrl]) {
      expect(route.body.safeParse({ url: "ftp://example.org" }).success).toBe(
        false
      )
    }
  })

  it("accepts only http/https redirect URLs", () => {
    expect(isSafeHttpUrl("https://vigab.cc/path?a=1#top")).toBe(true)
    expect(isSafeHttpUrl("http://example.com")).toBe(true)
    expect(isSafeHttpUrl("javascript:alert(1)")).toBe(false)
    expect(isSafeHttpUrl("data:text/html,<script>alert(1)</script>")).toBe(
      false
    )
    expect(isSafeHttpUrl("ftp://files.example.com")).toBe(false)
    expect(isSafeHttpUrl("file:///etc/passwd")).toBe(false)
    expect(isSafeHttpUrl("not a url")).toBe(false)
    expect(isSafeHttpUrl("")).toBe(false)
  })

  it("rejects impossible short codes before hitting cache or Postgres", () => {
    expect(isLookupableShortCode("abc123")).toBe(true)
    expect(isLookupableShortCode("my_link-2")).toBe(true)
    expect(isLookupableShortCode("a")).toBe(true)
    expect(isLookupableShortCode("wp-login.php")).toBe(false)
    expect(isLookupableShortCode("robots.txt")).toBe(false)
    expect(isLookupableShortCode(".env")).toBe(false)
    expect(isLookupableShortCode("a".repeat(26))).toBe(false)
    expect(isLookupableShortCode("")).toBe(false)
    expect(isLookupableShortCode("bad code")).toBe(false)
  })
})

describe("url-cache helpers", () => {
  beforeEach(() => {
    revalidateTagMock.mockClear()
    unstableCacheMock.mockClear()
  })

  it("caches resolveClickTarget with granular + global tags and TTL", async () => {
    const spy = vi.spyOn(urlService, "resolveClickTarget").mockResolvedValue({
      urlId: 42,
      aliasId: null,
      originalUrl: "https://example.com",
    })

    const target = await resolveClickTargetCached("mycode")
    expect(target).toEqual({
      urlId: 42,
      aliasId: null,
      originalUrl: "https://example.com",
    })
    expect(unstableCacheMock).toHaveBeenCalledWith(
      expect.any(Function),
      ["url-target-v2", "mycode"],
      {
        tags: [URL_CACHE_TAG_ALL, urlCodeCacheTag("mycode")],
        revalidate: URL_CACHE_REVALIDATE_SECONDS,
      }
    )
    expect(spy).toHaveBeenCalledWith("mycode")
    spy.mockRestore()
  })

  it("distinguishes misses from database failures and retries both", async () => {
    const target = {
      urlId: 1,
      aliasId: null,
      originalUrl: "https://example.org",
    }
    const spy = vi
      .spyOn(urlService, "resolveClickTarget")
      .mockResolvedValueOnce(null)
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(target)
    try {
      expect(await resolveClickTargetCached("fresh")).toBeNull()
      await expect(resolveClickTargetCached("fresh")).rejects.toThrow("offline")
      expect(await resolveClickTargetCached("fresh")).toEqual(target)
    } finally {
      spy.mockRestore()
    }
  })

  it("deduplicates and invalidates granular per-code tags without flushing all links", () => {
    revalidateUrlCodes(["primary", "alias1", "primary", "", null, undefined])
    expect(revalidateTagMock).toHaveBeenCalledTimes(2)
    expect(revalidateTagMock).toHaveBeenCalledWith("url-code:primary")
    expect(revalidateTagMock).toHaveBeenCalledWith("url-code:alias1")
    expect(revalidateTagMock).not.toHaveBeenCalledWith(URL_CACHE_TAG_ALL)
  })

  it("supports explicit global cache invalidation", () => {
    revalidateAllUrlTargets()
    expect(revalidateTagMock).toHaveBeenCalledTimes(1)
    expect(revalidateTagMock).toHaveBeenCalledWith(URL_CACHE_TAG_ALL)
  })

  it("invalidates affected cache tags from server action mutations", async () => {
    const addSpy = vi
      .spyOn(urlService, "addAlias")
      .mockResolvedValue(["merged", "reparented"])
    await addAliasDirect(1, "merged")
    expect(revalidateTagMock).toHaveBeenCalledWith("url-code:merged")
    expect(revalidateTagMock).toHaveBeenCalledWith("url-code:reparented")
    expect(revalidateTagMock).toHaveBeenCalledWith(BIO_CACHE_TAG)
    addSpy.mockRestore()

    revalidateTagMock.mockClear()
    const removeSpy = vi
      .spyOn(urlService, "removeAlias")
      .mockResolvedValue(true)
    await removeAlias(1, "old-alias")
    expect(revalidateTagMock).toHaveBeenCalledWith("url-code:old-alias")
    expect(revalidateTagMock).not.toHaveBeenCalledWith(BIO_CACHE_TAG)
    removeSpy.mockRestore()

    revalidateTagMock.mockClear()
    const renameSpy = vi
      .spyOn(urlService, "renameShortCode")
      .mockResolvedValue({
        id: 1,
        is_custom: true,
        is_starred: false,
        tags: [],
        original_url: "https://example.com",
        short_code: "newcode",
        created_at: new Date(),
        updated_at: new Date(),
        click_count: 0,
        last_clicked_at: null,
        aliases: [],
      })
    await renameShortCodeAction("oldcode", "newcode")
    expect(revalidateTagMock).toHaveBeenCalledWith("url-code:oldcode")
    expect(revalidateTagMock).toHaveBeenCalledWith("url-code:newcode")
    expect(revalidateTagMock).toHaveBeenCalledWith(BIO_CACHE_TAG)
    renameSpy.mockRestore()

    revalidateTagMock.mockClear()
    const promoteSpy = vi.spyOn(urlService, "promoteAlias").mockResolvedValue({
      id: 1,
      is_custom: true,
      is_starred: false,
      tags: [],
      original_url: "https://example.com",
      short_code: "promoted",
      created_at: new Date(),
      updated_at: new Date(),
      click_count: 0,
      last_clicked_at: null,
      aliases: ["demoted"],
    })
    await promoteAliasAction(1, "promoted")
    expect(revalidateTagMock).toHaveBeenCalledWith("url-code:promoted")
    expect(revalidateTagMock).toHaveBeenCalledWith("url-code:demoted")
    expect(revalidateTagMock).toHaveBeenCalledWith(BIO_CACHE_TAG)
    promoteSpy.mockRestore()
  })

  it("reports blocked and missing deletions through REST and the server action", async () => {
    const message = "This short link is used by a bio block"
    const deleteSpy = vi.spyOn(urlService, "deleteUrlWithCodes")
    const request = (code: string) =>
      new NextRequest(`https://example.org/api/urls/${code}`, {
        method: "DELETE",
      })
    try {
      deleteSpy.mockRejectedValue(new BioError(409, message))
      const blocked = await DELETE(request("used"))
      expect(blocked.status).toBe(409)
      expect(await blocked.json()).toEqual({ error: message })
      expect(await deleteUrlAction("used")).toEqual({ error: message })

      deleteSpy.mockResolvedValue(null)
      const missing = await DELETE(request("missing"))
      expect(missing.status).toBe(404)
      expect(await deleteUrlAction("missing")).toEqual({
        error: "URL not found",
      })
      expect(revalidateTagMock).not.toHaveBeenCalled()
    } finally {
      deleteSpy.mockRestore()
    }
  })

  it("neither mutates nor invalidates when the caller is not authorized", async () => {
    revalidateTagMock.mockClear()
    getAuthContextMock.mockResolvedValueOnce({
      authenticated: false,
      reason: "unauthenticated",
    } as never)
    const addSpy = vi.spyOn(urlService, "addAlias")
    await expect(addAliasDirect(1, "blocked")).rejects.toThrow(
      /Authentication required/
    )
    expect(addSpy).not.toHaveBeenCalled()
    expect(revalidateTagMock).not.toHaveBeenCalled()
    addSpy.mockRestore()
  })
})
