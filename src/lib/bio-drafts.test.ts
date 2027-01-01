import type { Pool } from "pg"
import { beforeEach, describe, expect, it } from "vitest"
import { resolveBioLook } from "@/components/bio/bio-presentation"
import {
  readMessage,
  serviceHref,
  services,
  writeMessage,
} from "@/components/bio/editor/model"
import {
  fromTemplate,
  TEMPLATES,
  type TemplateName,
} from "@/components/bio/editor/templates"
import { accentOf, pageQrStyle } from "@/components/bio/page-qr"
import { type BioDocument, bioDocumentSchema } from "./bio-contract"
import { BioService } from "./bio-service"
import { contrast } from "./colors"
import { resetDatabase } from "./test-postgres"
import { BIO_THEMES, storedBioPageSchema } from "./validations"

let pool: Pool
let bio: BioService
beforeEach(async () => {
  pool = await resetDatabase()
  bio = new BioService({ pool })
  await bio.upsertBioPage({ display_name: "Ada", is_published: true })
  await bio.createBlock({ block_type: "text", title: "First" })
})

async function current(change: Partial<BioDocument["page"]> = {}) {
  const saved = await bio.getBioPage()
  if (!saved) throw Error("no page")
  const document: BioDocument = {
    page: storedBioPageSchema.parse({ ...saved.page, ...change }),
    blocks: saved.blocks.map(({ id, title }) => ({
      id,
      fields: { block_type: "text", title },
    })),
  }
  return { document, revision: saved.page.updated_at.toISOString() }
}
const publicPage = () => bio.getPublicPage(null)

describe("drafts", () => {
  it("stay apart from the page until they are published", async () => {
    const { document } = await current({ display_name: "Ada, new" })
    document.blocks.push({
      id: null,
      fields: { block_type: "text", title: "Second" },
    })
    const { draft_token, has_draft } = await bio.putDraft(document, null)
    expect(has_draft).toBe(true)
    expect((await publicPage())?.live?.page.display_name).toBe("Ada")

    const preview = await bio.getDraftByToken(null, draft_token ?? "")
    expect(preview?.page.display_name).toBe("Ada, new")
    expect(preview?.blocks.map((b) => b.title)).toEqual(["First", "Second"])
    expect(await bio.getDraftByToken(null, "wrong")).toBeNull()

    await bio.deleteDraft()
    expect(await bio.getDraft()).toBeNull()
    expect(await bio.getDraftByToken(null, draft_token ?? "")).toBeNull()
  })

  it("go online by themselves at their moment", async () => {
    const { document } = await current({ display_name: "Launched" })
    await expect(
      bio.putDraft(document, "2020-01-01T00:00:00Z")
    ).rejects.toThrow("future")
    const at = new Date(Date.now() + 3_600_000)
    await bio.putDraft(document, at.toISOString())
    // Known in advance, so a page in the cache changes on time.
    expect(await publicPage()).toMatchObject({
      live: { page: { display_name: "Ada" } },
      next: { at, page: { display_name: "Launched" } },
    })
    expect(await bio.publishDue()).toEqual([])

    await pool.query("UPDATE bio_pages SET publish_at = now()")
    expect(await bio.publishDue()).toEqual([null])
    expect(await publicPage()).toMatchObject({
      live: { page: { display_name: "Launched" } },
      next: null,
    })
    // The page it replaced can come back.
    const [version] = await bio.listVersions()
    expect((await bio.getVersion(version.id))?.page.display_name).toBe("Ada")
  })

  it("are replaced by a normal save", async () => {
    const { document, revision } = await current()
    await bio.putDraft(document, null)
    await bio.saveDocument({ ...document, revision })
    expect((await bio.getSettings())?.has_draft).toBe(false)
  })
})

describe("versions", () => {
  it("keep the page as it was before each save", async () => {
    const { document, revision } = await current()
    await bio.saveDocument({ ...document, blocks: [], revision })
    const [version] = await bio.listVersions()
    expect(version.blocks).toBe(1)
    const before = await bio.getVersion(version.id)
    expect(before?.blocks[0].fields.title).toBe("First")
    expect(await bio.getVersion(9999)).toBeNull()
  })

  it("keep only the newest 200", async () => {
    await pool.query(
      `INSERT INTO bio_versions (page_id, document)
       SELECT id, '{"page": {}, "blocks": []}' FROM bio_pages, generate_series(1, 205)`
    )
    const { document, revision } = await current()
    await bio.saveDocument({ ...document, revision })
    const versions = await bio.listVersions()
    expect(versions).toHaveLength(200)
    expect(versions[0].blocks).toBe(1)
  })
})

describe("who can open a page", () => {
  it("asks for a password without giving it away", async () => {
    expect((await publicPage())?.lock).toBeNull()
    await bio.patchSettings({ password: "segreto123" })
    const lock = (await publicPage())?.lock
    expect(lock).toBeTruthy()
    expect(lock).not.toContain("segreto")
    const { rows } = await pool.query("SELECT id FROM bio_pages")
    expect(await bio.checkPassword(rows[0].id, "wrong", "v")).toBe("wrong")
    expect(await bio.checkPassword(rows[0].id, "segreto123", "v")).toBe("ok")
    // Another password closes the browsers that knew the first.
    await bio.patchSettings({ password: "un-altro-123" })
    expect((await publicPage())?.lock).not.toBe(lock)
    await bio.patchSettings({ password: null })
    expect((await publicPage())?.lock).toBeNull()
  })

  it("keeps settings when the page is saved", async () => {
    await bio.patchSettings({
      visibility: "unlisted",
      project: "Launch",
      takeover: { url: "https://launch.example", until: null },
    })
    const { document, revision } = await current()
    await bio.saveDocument({ ...document, revision })
    expect(await bio.getSettings()).toMatchObject({
      visibility: "unlisted",
      project: "Launch",
      takeover: { url: "https://launch.example" },
    })
  })
})

it("keeps the public photo apart from drafts, and only for the main page", async () => {
  expect((await bio.getSettings())?.cutout_public).toBe(false)
  const { document, revision } = await current()
  await bio.patchSettings({ cutout_public: true })
  // Not a change of the page, so an open editor can still save.
  await bio.saveDocument({ ...document, revision })
  expect((await publicPage())?.cutout_public).toBe(true)

  await bio.createPage("copy", { from: null })
  expect((await bio.getSettings("copy"))?.cutout_public).toBe(false)
  await expect(
    bio.patchSettings({ cutout_public: true }, "copy")
  ).rejects.toMatchObject({ status: 400 })
})

describe("new pages", () => {
  it("copy another one", async () => {
    await bio.createPage("copy", { from: null })
    const copy = await bio.getBioPage("copy")
    expect(copy?.page.is_published).toBe(false)
    expect(copy?.blocks.map((b) => b.title)).toEqual(["First"])
    await expect(bio.createPage("x2", { from: "nothing" })).rejects.toThrow()
  })

  it.each(Object.keys(TEMPLATES) as TemplateName[])(
    "start from the template %s",
    async (name) => {
      const { document } = await current()
      const made = fromTemplate(name, document.page)
      expect(bioDocumentSchema.parse(made).blocks.length).toBeGreaterThan(2)
      await bio.createPage(name, { document: made })
      const page = await bio.getBioPage(name)
      expect(page?.blocks).toHaveLength(made.blocks.length)
      expect(page?.page.display_name).toBe("Ada")
    }
  )
})

it("gives every theme a QR code that cameras can read", () => {
  for (const theme_preset of BIO_THEMES) {
    const look = resolveBioLook(
      storedBioPageSchema.parse({ display_name: "Ada", theme_preset })
    )
    const { color, color_2 } = pageQrStyle({
      accent: accentOf(look.vars),
      corners: look.attributes["data-corners"],
      dots: "auto",
      name: "Ada",
    })
    for (const ink of [color, color_2 ?? color])
      expect(contrast(ink, "#ffffff")).toBeGreaterThanOrEqual(4.5)
  }
})

it("writes the first message of a chat", () => {
  const href = writeMessage("https://wa.me/391234567", "Ciao & a presto?")
  expect(href).toBe("https://wa.me/391234567?text=Ciao%20%26%20a%20presto%3F")
  expect(readMessage(href)).toBe("Ciao & a presto?")
  expect(writeMessage(href, "")).toBe("https://wa.me/391234567")
  expect(readMessage("https://example.com")).toBeNull()
  const sms = services.find(({ label }) => label === "SMS")
  expect(sms && serviceHref(sms, "+39 333 123")).toBe("sms:+39333123")
})
