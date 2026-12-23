import type { Pool } from "pg"
import sharp from "sharp"
import { beforeEach, expect, it } from "vitest"
import { BioService } from "./bio-service"
import { DATABASE_BOOTSTRAP_SQL } from "./db-schema"
import { resetDatabase } from "./test-postgres"
import { UrlService } from "./url-service"
import {
  bioBlockLookSchema,
  bioBlockSchema,
  bioPageSchema,
} from "./validations"

let pool: Pool
let bio: BioService
let links: UrlService
beforeEach(async () => {
  pool = await resetDatabase()
  bio = new BioService({ pool })
  links = new UrlService({ pool })
})

const picture = await sharp({
  create: { width: 2, height: 2, channels: 3, background: "#123456" },
})
  .png()
  .toBuffer()
const upload = () => bio.createAsset(picture)
const exists = async (url: string) =>
  (await bio.getAsset(url.replace("/bio-assets/", ""))) !== null
const setAvatar = (avatar_url: string | null) =>
  bio.upsertBioPage({ display_name: "A", avatar_url })
const lastBlock = async () =>
  (await pool.query("SELECT max(id) AS id FROM bio_blocks")).rows[0].id
/** As if everything so far happened that many days earlier. */
const daysPass = (days: number) =>
  pool.query(
    `UPDATE bio_assets SET created_at = created_at - $1 * interval '1 day',
 unused_since = unused_since - $1 * interval '1 day'`,
    [days]
  )

it("keeps a replaced image for a day, so undo still finds it", async () => {
  const old = await upload()
  await setAvatar(old)
  await daysPass(7)

  const next = await upload()
  await setAvatar(next)
  await upload()
  expect(await exists(old)).toBe(true)

  await daysPass(0.9)
  await upload()
  expect(await exists(old)).toBe(true)
  await daysPass(0.2)
  await upload()
  expect(await exists(old)).toBe(false)
  expect(await exists(next)).toBe(true)
})

it("starts a new day of grace each time an image is used again", async () => {
  // Noted as unused when uploaded, saved days later, then replaced: without a
  // new start, the first note would delete it at once.
  await setAvatar(null)
  const link = await links.createShortUrl("https://example.org", "card")
  const saves: ((url: string | null) => Promise<unknown>)[] = [
    setAvatar,
    (avatar_url) => bio.patchBioPage({ avatar_url }),
    async (avatar_url) => {
      const current = await bio.getBioPage()
      return bio.saveDocument({
        revision: current?.page.updated_at.toISOString() ?? null,
        page: bioPageSchema.parse({ display_name: "A", avatar_url }),
        blocks: [],
      })
    },
    async (image_url) => {
      const current = await bio.getBioPage()
      const fields = { block_type: "image", image_url, image_alt: "Alt" }
      return bio.saveDocument({
        revision: current?.page.updated_at.toISOString() ?? null,
        page: bioPageSchema.parse({ display_name: "A" }),
        blocks: image_url
          ? [{ id: null, fields: bioBlockSchema.parse(fields) }]
          : [],
      })
    },
    async (image_url) => {
      if (!image_url) return bio.deleteBlock(await lastBlock())
      const other = { block_type: "image", image_url: "/bio-assets/avatar.png" }
      const { id } = await bio.createBlock(
        bioBlockSchema.parse({ ...other, image_alt: "Alt" })
      )
      return bio.updateBlock(id, { image_url })
    },
    async (image_url) =>
      image_url
        ? bio.createBlock(
            bioBlockSchema.parse({
              block_type: "image",
              image_url,
              image_alt: "Alt",
            })
          )
        : bio.deleteBlock(await lastBlock()),
    (og_image) => links.patchUrl("card", { og_image }),
    (og_image) => links.editUrl(link.id, { settings: { og_image } }),
    (og_image) =>
      og_image
        ? links.createShortUrl("https://a.it", "gone", [], [], false, {
            og_image,
          })
        : links.deleteUrl("gone"),
  ]
  for (const save of saves) {
    const image = await upload()
    await daysPass(3)
    await save(image)
    await save(null)
    await upload()
    expect(await exists(image)).toBe(true)
  }
})

it("sees a card image in use, by its path or its full address", async () => {
  const path = await upload()
  const full = await upload()
  const unused = await upload()
  await links.createShortUrl("https://a.it", "path", [], [], false, {
    og_image: path,
  })
  // Stored like this by older versions too, so the row is left as it is.
  await links.createShortUrl("https://b.it", "full", [], [], false, {
    og_image: `https://vigab.cc${full}`,
  })
  for (let i = 0; i < 3; i++) {
    await daysPass(2)
    await upload()
  }
  expect(await exists(path)).toBe(true)
  expect(await exists(full)).toBe(true)
  expect(await exists(unused)).toBe(false)
})

it("sees the other pictures of a card in use", async () => {
  await setAvatar(null)
  const [second, third, phone_image] = [
    await upload(),
    await upload(),
    await upload(),
  ]
  const unused = await upload()
  await bio.createBlock({
    block_type: "link",
    direct_url: "https://a.it",
    look: bioBlockLookSchema.parse({
      object: "stack",
      second,
      third,
      phone_image,
    }),
  })
  for (let i = 0; i < 3; i++) {
    await daysPass(2)
    await upload()
  }
  for (const url of [second, third, phone_image])
    expect(await exists(url)).toBe(true)
  expect(await exists(unused)).toBe(false)
})

it("only writes the rows whose state changes", async () => {
  await setAvatar(await upload())
  await upload()
  await upload()
  const versions = async () =>
    (await pool.query("SELECT name, xmin::text FROM bio_assets ORDER BY name"))
      .rows
  const before = await versions()
  const name = (await upload()).replace("/bio-assets/", "")
  expect((await versions()).filter((row) => row.name !== name)).toEqual(before)
})

it("upgrades an existing table and gives its images a new day", async () => {
  await pool.query("ALTER TABLE bio_assets DROP COLUMN unused_since")
  // What the release before this one writes.
  const insert = "INSERT INTO bio_assets(name,data,created_at) VALUES($1,$2,$3)"
  await pool.query(insert, ["u-old.png", picture, "2026-01-01"])
  await pool.query(DATABASE_BOOTSTRAP_SQL)
  await pool.query(DATABASE_BOOTSTRAP_SQL)
  await pool.query(insert, ["u-later.png", picture, "2026-01-01"])
  await upload()
  expect(await exists("u-old.png")).toBe(true)
  await daysPass(2)
  await upload()
  expect(await exists("u-old.png")).toBe(false)
  expect(await exists("u-later.png")).toBe(false)
})
