import type { Pool } from "pg"
import sharp from "sharp"
import { beforeEach, expect, it, vi } from "vitest"

const { entries, poolHolder } = vi.hoisted(() => ({
  entries: new Map<string, string>(),
  poolHolder: { current: null as Pool | null },
}))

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

import { sceneOf } from "@/components/bio/bio-presentation"
import { fromDocument, pageBody } from "@/components/bio/editor/model"
import { purgeUnusedAssets } from "./bio-assets"
import { getBioPageCached, revalidateBio, withShownPhoto } from "./bio-cache"
import { localizeBio } from "./bio-language"
import { withMainPhoto } from "./bio-photo"
import { previewVersion } from "./bio-seo"
import { bioService as bio } from "./bio-service"
import { resetDatabase } from "./test-postgres"
import { bioStyleSchema } from "./validations"

const MAIN = "/bio-assets/main.webp"
const CUTOUT = "/bio-assets/cutout.webp"
const OWN = "/bio-assets/own.webp"

/** What visitors get, after the change that is given. */
async function shown(change?: Promise<unknown>, slug = "cv") {
  await change
  revalidateBio()
  return (await getBioPageCached(slug))?.page
}
const none = { avatar_url: null, avatar_cutout_url: null, avatar_alt: "" }

beforeEach(async () => {
  poolHolder.current = await resetDatabase()
  entries.clear()
  await bio.upsertBioPage({
    display_name: "Ada",
    is_published: true,
    avatar_url: MAIN,
    avatar_cutout_url: CUTOUT,
    avatar_alt: "Ada che sorride",
  })
  await bio.createPage("cv", {
    document: {
      page: {
        ...pageBody({ display_name: "CV" }),
        avatar_url: OWN,
        avatar_alt: "At work",
        style: bioStyleSchema.parse({ avatar_shape: "square" }),
      },
      blocks: [],
    },
  })
  await bio.patchBioPage({ is_published: true }, "cv")
})

it("is off for the pages that are there, and gives their photo back", async () => {
  const own = { avatar_url: OWN, avatar_alt: "At work" }
  expect(await shown()).toMatchObject({ ...own, main_photo: false })
  expect(
    await shown(bio.patchBioPage({ main_photo: true }, "cv"))
  ).toMatchObject({
    avatar_url: MAIN,
    avatar_cutout_url: CUTOUT,
    avatar_alt: "Ada che sorride",
    // How it looks is still a choice of the page.
    style: { avatar_shape: "square" },
  })
  expect((await bio.getBioPage("cv"))?.page).toMatchObject(own)
  expect(
    await shown(bio.patchBioPage({ main_photo: false }, "cv"))
  ).toMatchObject(own)
})

it("follows the main page, with a new address for the preview", async () => {
  const before = await shown(bio.patchBioPage({ main_photo: true }, "cv"))
  const after = await shown(bio.patchBioPage({ avatar_url: CUTOUT }))
  expect(after).toMatchObject({ avatar_url: CUTOUT })
  expect(after?.updated_at).toEqual(before?.updated_at)
  if (!before || !after) throw Error("no page")
  expect(previewVersion(after)).not.toBe(previewVersion(before))
  const photo = { style: bioStyleSchema.parse({ background: "photo" }) }
  expect(sceneOf({ ...after, ...photo })).not.toBe(
    sceneOf({ ...before, ...photo })
  )
})

it("has no photo while visitors cannot see the main page", async () => {
  await bio.patchBioPage({ main_photo: true }, "cv")
  const open = await shown()
  const locked = await shown(bio.patchSettings({ password: "segreto123" }))
  expect(locked).toMatchObject(none)
  if (!open || !locked) throw Error("no page")
  expect(previewVersion(locked)).not.toBe(previewVersion(open))
  expect(await shown(bio.patchSettings({ password: null }))).toMatchObject({
    avatar_url: MAIN,
  })
  expect(await shown(bio.patchBioPage({ is_published: false }))).toMatchObject(
    none
  )
  expect(
    await shown(bio.patchBioPage({ is_published: true, avatar_url: null }))
  ).toMatchObject({ avatar_url: null })
})

it("follows schedules and private drafts", async () => {
  const draftOf = async (slug: string | null, change: object) => {
    const root = await bio.getBioPage(slug)
    return { page: { ...pageBody(root?.page), ...change }, blocks: [] }
  }
  const { draft_token } = await bio.putDraft(
    await draftOf("cv", { main_photo: true }),
    null,
    "cv"
  )
  const draft = await bio.getDraftByToken("cv", draft_token ?? "")
  if (!draft) throw Error("no draft")
  expect(await withShownPhoto("cv", draft.page)).toMatchObject({
    avatar_url: MAIN,
  })

  await bio.patchBioPage({ main_photo: true }, "cv")
  await bio.putDraft(
    await draftOf(null, { avatar_url: OWN }),
    new Date(Date.now() + 60_000).toISOString()
  )
  expect(await shown()).toMatchObject({ avatar_url: MAIN })
  // Its moment comes, and nothing has stored it yet.
  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 120_000 })
  try {
    expect(await shown()).toMatchObject({ avatar_url: OWN })
  } finally {
    vi.useRealTimers()
  }
})

it("describes the photo in the language of each page", async () => {
  const main = pageBody({
    display_name: "Ada",
    lang: "it",
    avatar_url: MAIN,
    avatar_alt: "Ada che sorride",
    translation: { lang: "en", avatar_alt: "Ada smiling" },
  })
  const page = withMainPhoto(
    pageBody({
      display_name: "CV",
      lang: "en-GB",
      main_photo: true,
      translation: { lang: "it", avatar_alt: "Al lavoro" },
    }),
    main
  )
  const alt = (lang: string) =>
    localizeBio({ page, blocks: [] }, lang).page.avatar_alt
  expect(alt("en-GB")).toBe("Ada smiling")
  expect(alt("it")).toBe("Ada che sorride")
})

it("starts on for new pages made from the main one only", async () => {
  await bio.createPage("new")
  await bio.createPage("copy", { from: null })
  await bio.createPage("other", { from: "cv" })
  const stored = async (slug: string) => (await bio.getBioPage(slug))?.page
  // A copy of the photo would be left behind by the next change.
  for (const slug of ["new", "copy"])
    expect(await stored(slug)).toMatchObject({ ...none, main_photo: true })
  expect(await stored("other")).toMatchObject({
    avatar_url: OWN,
    main_photo: false,
  })
})

it("changes many pages at once, and stops editors that are open", async () => {
  await bio.createPage("meet", { from: "cv", project: "Mine" })
  const before = await bio.getBioPage("cv")
  const all = (main_photo: boolean, slugs = ["cv", "meet"]) =>
    bio.changePages({ slugs, main_photo })
  await expect(all(true, ["cv", "gone"])).rejects.toMatchObject({ status: 404 })
  expect(await shown()).toMatchObject({ avatar_url: OWN })
  expect(await shown(all(true))).toMatchObject({ avatar_url: MAIN })
  expect(await bio.listPages()).toMatchObject([
    { slug: null, main_photo: false },
    { slug: "cv", main_photo: true, project: null },
    { slug: "meet", main_photo: true, project: "Mine" },
  ])

  const document = { page: pageBody(before?.page), blocks: [] }
  const revision = before?.page.updated_at.toISOString() ?? null
  await expect(
    bio.saveDocument({ ...document, revision }, "cv")
  ).rejects.toMatchObject({ status: 409 })
  const { updated_at } = (await bio.getBioPage("cv"))?.page ?? {}
  await all(true)
  expect((await bio.getBioPage("cv"))?.page.updated_at).toEqual(updated_at)
})

it("is not for the main page", async () => {
  await expect(bio.patchBioPage({ main_photo: true })).rejects.toMatchObject({
    status: 400,
  })
  const page = await bio.upsertBioPage({
    display_name: "Ada",
    main_photo: true,
  })
  expect(page.main_photo).toBe(false)
})

it("stays as it is when a save or an old version does not know it", async () => {
  await bio.patchBioPage({ main_photo: true }, "cv")
  const root = await bio.getBioPage("cv")
  const { main_photo: _, ...page } = pageBody(root?.page)
  await bio.saveDocument(
    { page, blocks: [], revision: root?.page.updated_at.toISOString() ?? null },
    "cv"
  )
  expect((await bio.getBioPage("cv"))?.page.main_photo).toBe(true)
  const current = { page: pageBody(root?.page), blocks: [] }
  expect(fromDocument({ page, blocks: [] }, current).page.main_photo).toBe(true)
})

it("keeps the file of the photo that is not shown", async () => {
  const file = await sharp({
    create: { width: 9, height: 9, channels: 3, background: "#456" },
  })
    .png()
    .toBuffer()
  const url = await bio.createAsset(file)
  await bio.patchBioPage({ avatar_url: url, main_photo: true }, "cv")
  const pool = poolHolder.current
  if (!pool) throw Error("no database")
  for (let day = 0; day < 2; day++) {
    await purgeUnusedAssets(pool)
    await pool.query(
      "UPDATE bio_assets SET unused_since = unused_since - interval '2 days'"
    )
  }
  await purgeUnusedAssets(pool)
  expect(await bio.getAsset(url.split("/").at(-1) ?? "")).toBeTruthy()
})
