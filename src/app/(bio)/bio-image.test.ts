import type { Pool } from "pg"
import sharp from "sharp"
import { beforeEach, expect, it, vi } from "vitest"

const { entries, poolHolder } = vi.hoisted(() => ({
  entries: new Map<string, string>(),
  poolHolder: { current: null as Pool | null },
}))

// Like the Data Cache: JSON only, and a callback that throws stores nothing.
vi.mock("next/cache", () => ({
  revalidateTag: () => entries.clear(),
  unstable_cache:
    (cb: (...args: unknown[]) => Promise<unknown>, parts: string[]) =>
    async (...args: unknown[]) => {
      const key = JSON.stringify([parts, args])
      const hit = entries.get(key)
      if (hit) return JSON.parse(hit)
      const value = await cb(...args)
      entries.set(key, JSON.stringify(value))
      return value
    },
}))

vi.mock("@/lib/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/db")>()),
  getPool: () => ({
    query: (sql: string, params?: unknown[]) =>
      poolHolder.current?.query(sql, params),
    connect: () => poolHolder.current?.connect(),
  }),
}))

import { revalidateBio } from "@/lib/bio-cache"
import { previewVersion } from "@/lib/bio-seo"
import { bioService } from "@/lib/bio-service"
import { resetDatabase } from "@/lib/test-postgres"
import { GET as getSlugPreview } from "./p/[slug]/preview.png/route"
import { GET as getPreview } from "./preview.png/route"

const preview = (query = "") =>
  getPreview(new Request(`https://vigab.cc/preview.png${query}`))
const bytes = async (response: Response) =>
  Buffer.from(await response.arrayBuffer())

const readPhoto = vi.spyOn(bioService, "getAsset")

/** A published page with a photo, so every drawing reads the photo once. */
async function publish(fields: object = {}) {
  const noise = await sharp({
    create: {
      width: 500,
      height: 500,
      channels: 3,
      background: "#808080",
      noise: { type: "gaussian", mean: 128, sigma: 60 },
    },
  })
    .jpeg()
    .toBuffer()
  const page = await bioService.upsertBioPage({
    display_name: "Ada",
    is_published: true,
    avatar_url: await bioService.createAsset(noise),
    ...fields,
  })
  revalidateBio()
  return page
}

beforeEach(async () => {
  poolHolder.current = await resetDatabase()
  entries.clear()
  readPhoto.mockClear()
})

it("draws the preview once for every address of a page", async () => {
  await publish({
    lang: "it",
    translation: { lang: "en", bio: "Hello", badge_text: "" },
  })
  const first = await preview()
  expect(first.headers.get("content-type")).toBe("image/png")
  const png = await bytes(first)
  expect(await sharp(png).metadata()).toMatchObject({
    format: "png",
    width: 1200,
    height: 630,
  })
  for (const query of ["", "?v=1", "?v=2&x=3", "?lang=it", "?lang=zz"])
    expect((await bytes(await preview(query))).equals(png)).toBe(true)
  expect(readPhoto).toHaveBeenCalledTimes(1)

  // The other language has its own drawing.
  expect((await bytes(await preview("?lang=en"))).equals(png)).toBe(false)
  await preview("?lang=en-GB")
  expect(readPhoto).toHaveBeenCalledTimes(2)
  // The Data Cache refuses entries over 2 MB; noise is the worst photo.
  for (const entry of entries.values())
    expect(entry.length).toBeLessThan(1024 * 1024)
})

it("draws again after a save, and nothing for a page that is offline", async () => {
  await publish()
  const before = await bytes(await preview())
  await bioService.patchBioPage({ display_name: "Grace" })
  revalidateBio()
  expect((await bytes(await preview())).equals(before)).toBe(false)
  await bioService.patchBioPage({ is_published: false })
  revalidateBio()
  expect((await preview()).status).toBe(404)
  const other = await getSlugPreview(new Request("https://vigab.cc/p/x"), {
    params: Promise.resolve({ slug: "x" }),
  })
  expect(other.status).toBe(404)
})

it("does not keep a drawing whose photo could not be read", async () => {
  await publish()
  readPhoto.mockRejectedValueOnce(new Error("connection lost"))
  const without = await preview()
  expect(without.status).toBe(200)
  const png = await bytes(await preview())
  expect((await bytes(without)).equals(png)).toBe(false)
  await preview()
  expect(readPhoto).toHaveBeenCalledTimes(2)
})

it("leaves out photos over the size limit, and keeps that drawing", async () => {
  // Uploaded before the limit existed.
  const large = await sharp({
    create: { width: 5000, height: 4000, channels: 3, background: "#123456" },
  })
    .png()
    .toBuffer()
  await publish()
  const normal = await bytes(await preview())
  await poolHolder.current?.query("UPDATE bio_assets SET data = $1", [large])
  revalidateBio()
  readPhoto.mockClear()
  const without = await bytes(await preview())
  expect(without.equals(normal)).toBe(false)
  await preview()
  expect(readPhoto).toHaveBeenCalledTimes(1)
})

it("lets browsers keep only the address of the current version", async () => {
  const kept = async (query: string) =>
    (await preview(query)).headers.get("cache-control")?.includes("immutable")
  const old = previewVersion(await publish())
  expect(await kept(`?v=${old}`)).toBe(true)
  expect(await kept(`?lang=it&v=${old}`)).toBe(true)
  expect(await kept("")).toBe(false)
  expect(await kept("?v=1")).toBe(false)
  expect((await preview()).headers.get("cache-control")).toBe(
    "public, no-transform, max-age=0, s-maxage=300"
  )

  const page = await bioService.patchBioPage({ display_name: "Grace" })
  revalidateBio()
  // The photo is missing from this one, so it can still change.
  readPhoto.mockRejectedValueOnce(new Error("connection lost"))
  expect(await kept(`?v=${previewVersion(page)}`)).toBe(false)
  expect(await kept(`?v=${previewVersion(page)}`)).toBe(true)
  expect(await kept(`?v=${old}`)).toBe(false)
})
