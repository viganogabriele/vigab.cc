import { expect, it } from "vitest"
import { selectVisibleBlocks } from "./bio-cache"
import { BioError, BioService, toBioError } from "./bio-service"
import { DATABASE_BOOTSTRAP_SQL } from "./db-schema"
import { resetDatabase } from "./test-postgres"
import {
  bioBlockPatchSchema,
  bioBlockSchema,
  isAllowedImageUrl,
  isSafeHref,
} from "./validations"

it("bootstraps twice and enforces root, target, schedule and position constraints", async () => {
  const pool = await resetDatabase()
  await pool.query(DATABASE_BOOTSTRAP_SQL)
  const root = "INSERT INTO bio_pages(is_root,display_name) VALUES(true,'Root')"
  await pool.query(root)
  await expect(pool.query(root)).rejects.toMatchObject({ code: "23505" })
  await pool.query(
    "INSERT INTO urls(original_url,short_code) VALUES('https://example.org','abc')"
  )
  const insert =
    "INSERT INTO bio_blocks(page_id,position,block_type,url_id,direct_url,starts_at,ends_at) VALUES(1,0,"
  for (const [values, name] of [
    ["'link',null,null,null,null", "target_required"],
    ["'section',1,null,null,null", "target_forbidden"],
    ["'social',1,'https://example.org',null,null", "single_target"],
    ["'text',null,null,now(),now()", "schedule"],
  ]) {
    await expect(pool.query(`${insert}${values})`)).rejects.toMatchObject({
      constraint: `bio_blocks_${name}_chk`,
    })
  }
  const text = `${insert}'text',null,null,null,null)`
  await pool.query(text)
  await expect(pool.query(text)).rejects.toMatchObject({
    constraint: "bio_blocks_position_uq",
  })
})

it("locks root mutations, validates merged patches and swaps only complete orders", async () => {
  const pool = await resetDatabase()
  const service = new BioService({ pool })
  expect(await service.getRootBioPage()).toBeNull()
  await expect(
    service.createBlock({ block_type: "text" })
  ).rejects.toMatchObject({ status: 404 })
  const page = await service.upsertRootBioPage({
    display_name: "Draft",
    avatar_url: "/bio-assets/me.png",
  })
  const a = await service.createBlock({
    block_type: "link",
    direct_url: "https://example.org",
  })
  const b = await service.createBlock({ block_type: "text", is_active: false })
  await expect(service.updateBlock(a.id, { url_id: 1 })).rejects.toMatchObject({
    status: 400,
  })
  await service.updateBlock(a.id, { title: "Updated" })
  await service.reorderBlocks({ ids: [b.id, a.id] })
  for (const ids of [[a.id, a.id], [b.id], [a.id, 999]])
    await expect(service.reorderBlocks({ ids })).rejects.toMatchObject({
      status: 400,
    })
  expect((await service.getRootBioPage())?.blocks).toMatchObject([
    { id: b.id, position: 0 },
    { id: a.id, position: 1, title: "Updated" },
  ])
  expect(await service.getRootBioPage(true)).toBeNull()
  expect(
    (
      await service.upsertRootBioPage({
        display_name: "Live",
        is_published: true,
      })
    ).id
  ).toBe(page.id)
  expect((await service.getRootBioPage(true))?.blocks).toHaveLength(1)
  await service.deleteBlock(a.id)
  await expect(service.deleteBlock(a.id)).rejects.toMatchObject({ status: 404 })
})

it("resolves scheduled short links and translates both sides of the FK", async () => {
  const pool = await resetDatabase()
  const service = new BioService({ pool })
  await service.upsertRootBioPage({ display_name: "Live", is_published: true })
  const input = {
    block_type: "social",
    url_id: 1,
    starts_at: "2099-01-01T00:00:00Z",
  } as const
  await expect(service.createBlock(input)).rejects.toMatchObject({
    status: 400,
  })
  await pool.query(
    "INSERT INTO urls(original_url,short_code) VALUES('https://example.org','abc')"
  )
  await service.createBlock(input)
  expect((await service.getRootBioPage(true))?.blocks[0].short_code).toBe("abc")
  const error = await pool
    .query("DELETE FROM urls WHERE id=1")
    .catch((e) => toBioError(e, "deleteUrl"))
  expect(error).toBeInstanceOf(BioError)
  expect(error).toMatchObject({ status: 409 })
})

it("validates links, static assets and per-type fields", () => {
  for (const value of [
    "javascript:alert(1)",
    "data:,x",
    "file:///tmp",
    "https://",
    "http:bad",
    "tel:",
    "mailto:bad",
    "//example.org",
  ])
    expect(isSafeHref(value)).toBe(false)
  for (const value of [
    "https://example.org",
    "http://example.org",
    "mailto:a@example.org",
    "tel:+39123",
  ])
    expect(isSafeHref(value)).toBe(true)
  for (const value of [
    "/admin",
    "/code",
    "/api/img",
    "//evil",
    "/bio-assets/../admin",
    "/bio-assets/%2e%2e/api/a.png",
    "/bio-assets/\\a.png",
    "https://example.org/a.png",
  ])
    expect(isAllowedImageUrl(value)).toBe(false)
  expect(isAllowedImageUrl("/bio-assets/team/me.webp")).toBe(true)
  expect(
    bioBlockSchema.safeParse({ block_type: "section", content: "x" }).success
  ).toBe(false)
})

it("uses a half-open window after JSON serialization", () => {
  const now = new Date()
  const base = { is_active: true, starts_at: null, ends_at: null }
  const start = { ...base, starts_at: now.toISOString() }
  expect(
    selectVisibleBlocks(
      [
        base,
        start,
        { ...base, ends_at: now.toISOString() },
        { ...base, is_active: false },
        { ...base, direct_url: "javascript:x" },
        { ...base, starts_at: new Date(+now + 1) },
      ],
      now
    )
  ).toEqual([base, start])
})

it("validates new icon keys and preserves legacy keys when editing other fields", async () => {
  const pool = await resetDatabase()
  const service = new BioService({ pool })
  await service.upsertRootBioPage({ display_name: "Live", is_published: true })
  const block = await service.createBlock({
    block_type: "text",
    icon_key: "mail",
  })
  await pool.query("UPDATE bio_blocks SET icon_key = 'unknown' WHERE id = $1", [
    block.id,
  ])

  expect(
    bioBlockSchema.safeParse({ block_type: "text", icon_key: "unknown" })
      .success
  ).toBe(false)
  expect(bioBlockPatchSchema.safeParse({ icon_key: "unknown" }).success).toBe(
    false
  )
  expect((await service.getRootBioPage(true))?.blocks[0].icon_key).toBe(
    "unknown"
  )
  expect(
    await service.updateBlock(block.id, { title: "Edited" })
  ).toMatchObject({
    title: "Edited",
    icon_key: "unknown",
  })
  expect(await service.updateBlock(block.id, { icon_key: null })).toMatchObject(
    {
      icon_key: null,
    }
  )
})
