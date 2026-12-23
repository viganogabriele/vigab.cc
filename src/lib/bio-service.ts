import { nanoid } from "nanoid"
import type { Pool, PoolClient } from "pg"
import { ZodError } from "zod"
import {
  bioAssetType,
  keepAssets,
  MAX_IMAGE_SIDE,
  purgeUnusedAssets,
} from "./bio-assets"
import type { BioDocumentPutInput, BioPageSummary } from "./bio-contract"
import { sameLanguage } from "./bio-language"
import { getPool } from "./db"
import {
  type BioBlockInput,
  type BioBlockPatch,
  BioBlockRecord,
  type BioPage,
  type BioPageInput,
  BioPageRecord,
  type RootBioPage,
} from "./schemas"
import {
  BIO_MAX_BLOCKS,
  BIO_TOO_MANY_BLOCKS,
  type BioPagePatch,
  bioBlockPatchSchema,
  bioBlockSchema,
  bioIdSchema,
  bioOrderSchema,
  bioPagePatchSchema,
  bioPageSchema,
  bioSlugSchema,
  isSafeHref,
  storedBioBlockPatchSchema,
  storedBioBlockSchema,
  storedBioPageSchema,
} from "./validations"

export class BioError extends Error {
  constructor(
    public readonly status: 400 | 403 | 404 | 409,
    message: string
  ) {
    super(message)
  }
}

export function toBioError(
  error: unknown,
  operation: "write" | "deleteUrl" = "write"
): unknown {
  if (error instanceof ZodError)
    return new BioError(400, error.issues[0].message)
  const db = error as { code?: string; constraint?: string } | null
  if (db?.code === "23505" && db.constraint === "idx_bio_pages_slug")
    return new BioError(409, "Another page already has this address")
  if (db?.code === "23514")
    return new BioError(400, "Invalid bio page or block fields")
  if (
    db?.code === "23001" ||
    (db?.code === "23503" && db.constraint === "bio_blocks_url_fk")
  ) {
    return operation === "deleteUrl" || db.code === "23001"
      ? new BioError(409, "This short link is used by a bio block")
      : new BioError(400, "Short link does not exist")
  }
  return error
}

// Only pass strict Zod output here. Column names never come from request keys.
function columns(record: Record<string, unknown>) {
  const keys = Object.keys(record)
  return {
    names: keys.join(", "),
    params: keys.map((_, i) => `$${i + 1}`).join(", "),
    values: Object.values(record),
    updates: keys.map((k) => `${k} = EXCLUDED.${k}`).join(", "),
  }
}

type Db = Pick<PoolClient, "query">
/** Slug of a page; nothing means the main one. */
type Slug = string | null | undefined

// "IS NOT DISTINCT FROM" cannot use the index, but there are few pages.
const BY_SLUG = "slug IS NOT DISTINCT FROM"
const notFound = () => new BioError(404, "Bio page not found")
const stale = () =>
  new BioError(
    409,
    "The bio was changed somewhere else. Reload it before saving."
  )

/** Pages, short codes and aliases share one namespace: /<code>. */
async function assertFreeSlug(db: Db, slug: string) {
  const { rows } = await db.query(
    `SELECT 1 FROM urls WHERE short_code = $1
 UNION ALL SELECT 1 FROM url_aliases WHERE alias_code = $1 LIMIT 1`,
    [bioSlugSchema.parse(slug)]
  )
  if (rows.length)
    throw new BioError(409, "A short link already uses this address")
}

/**
 * A block `b` that is only its short link `u`: without a fallback it would lead
 * nowhere while the link is offline, so visitors do not see it.
 */
export const LINK_ONLY =
  "b.block_type IN ('link','social') AND u.fallback_url IS NULL"

async function readPage(
  db: Db,
  slug: Slug,
  publicOnly: boolean
): Promise<RootBioPage | null> {
  const { rows } = await db.query(
    `
 SELECT row_to_json(p) AS page, row_to_json(b) AS block,u.short_code,
 CASE WHEN $1 AND ${LINK_ONLY} THEN json_build_object('from',u.active_from,'until',u.expires_at) END AS link_window
 FROM bio_pages p LEFT JOIN bio_blocks b ON b.page_id=p.id AND (NOT $1 OR b.is_active)
 LEFT JOIN urls u ON u.id=b.url_id
 WHERE p.${BY_SLUG} $2 AND (NOT $1 OR p.is_published) ORDER BY b.position`,
    [publicOnly, slug ?? null]
  )
  if (!rows.length) return null
  const page = BioPageRecord.parse(rows[0].page)
  const blocks = rows.flatMap(({ block, short_code, link_window }) => {
    if (
      !block ||
      (publicOnly && block.direct_url !== null && !isSafeHref(block.direct_url))
    )
      return []
    return [
      BioBlockRecord.parse({
        ...block,
        short_code,
        ...(link_window && { link_window }),
      }),
    ]
  })
  return { page, blocks }
}

function assertTwoLanguages({
  lang,
  translation,
}: Pick<BioPage, "lang" | "translation">) {
  if (translation && sameLanguage(lang, translation.lang))
    throw new BioError(
      400,
      "The second language must be different from the page language"
    )
}

/** With `isNew`, a main page that appeared meanwhile is not replaced. */
async function upsertPage(
  db: Db,
  input: BioPageInput,
  slug?: Slug,
  isNew = false
) {
  const page = bioPageSchema.parse(input)
  assertTwoLanguages(page)
  const c = columns(page)
  if (slug != null) {
    const { rows } = await db.query(
      `UPDATE bio_pages SET (${c.names}) = (${c.params}), updated_at=clock_timestamp()
 WHERE slug = $${c.values.length + 1} RETURNING *`,
      [...c.values, slug]
    )
    if (!rows.length) throw notFound()
    return BioPageRecord.parse(rows[0])
  }
  const { rows } = await db.query(
    `INSERT INTO bio_pages(is_root,${c.names}) VALUES(TRUE,${c.params})
 ON CONFLICT (is_root) WHERE is_root DO ${
   isNew ? "NOTHING" : `UPDATE SET ${c.updates}, updated_at=clock_timestamp()`
 } RETURNING *`,
    c.values
  )
  if (!rows.length) throw stale()
  return BioPageRecord.parse(rows[0])
}

function images({ image_url, look }: BioBlockPatch) {
  return [image_url, look?.second, look?.third, look?.phone_image]
}

/** What the person who saves is allowed to do. */
type Rights = { publishClicks: boolean }
const allRights: Rights = { publishClicks: true }

/**
 * Showing the clicks of all links to everyone needs the right to see them. A
 * block that does already can still be saved without it, so `row` must be the
 * block as the locked page has it: someone may have just turned it off.
 */
function checkPublishing(
  { look }: BioBlockPatch,
  { publishClicks }: Rights,
  row?: BlockRow
) {
  if (look?.publish_clicks && !publishClicks && !row?.look?.publish_clicks)
    throw new BioError(403, "Insufficient permissions for this operation")
}

async function insertBlock(
  db: Db,
  pageId: number,
  input: BioBlockInput,
  position: number,
  rights: Rights
) {
  checkPublishing(input, rights)
  const c = columns({
    ...bioBlockSchema.parse(input),
    page_id: pageId,
    position,
  })
  const { rows } = await db.query(
    `INSERT INTO bio_blocks (${c.names}) VALUES (${c.params}) RETURNING *`,
    c.values
  )
  return BioBlockRecord.parse(rows[0])
}

type BlockRow = {
  id: number
  page_id: number
  position: number
  look: { publish_clicks?: boolean } | null
}

/** `row` is the block as the locked page has it now, if it has it. */
async function patchBlock(
  db: Db,
  row: BlockRow | undefined,
  patch: BioBlockPatch,
  rights: Rights,
  position?: number
) {
  if (!row) throw new BioError(404, "Bio block not found")
  checkPublishing(patch, rights, row)
  const current = storedBioBlockPatchSchema.parse(row)
  const c = columns({
    ...storedBioBlockSchema.parse({
      ...current,
      ...bioBlockPatchSchema.parse(patch),
    }),
    position: position ?? row.position,
  })
  const result = await db.query(
    `UPDATE bio_blocks SET (${c.names})=(${c.params})
 WHERE page_id=$${c.values.length + 1} AND id=$${c.values.length + 2} RETURNING *`,
    [...c.values, row.page_id, row.id]
  )
  // Saving the page writes every block, but only a real change moves the date
  // that a "now" card shows.
  const content = (block: BlockRow) =>
    JSON.stringify({ ...block, position: 0, updated_at: null })
  if (content(result.rows[0]) === content(row))
    return BioBlockRecord.parse(result.rows[0])
  const dated = await db.query(
    "UPDATE bio_blocks SET updated_at=clock_timestamp() WHERE id=$1 RETURNING *",
    [row.id]
  )
  return BioBlockRecord.parse(dated.rows[0])
}

export class BioService {
  private pool: Pool
  constructor(opts?: { pool?: Pool }) {
    this.pool = opts?.pool ?? getPool()
  }

  private async transaction<T>(fn: (client: PoolClient) => Promise<T>) {
    const client = await this.pool.connect()
    try {
      await client.query("BEGIN")
      const result = await fn(client)
      await client.query("COMMIT")
      return result
    } catch (error) {
      await client.query("ROLLBACK")
      throw toBioError(error)
    } finally {
      client.release()
    }
  }

  getBioPage(slug?: Slug, publicOnly = false) {
    return readPage(this.pool, slug, publicOnly)
  }

  async upsertBioPage(input: BioPageInput, slug?: Slug) {
    try {
      await keepAssets(this.pool, [input.avatar_url])
      return await upsertPage(this.pool, input, slug)
    } catch (error) {
      throw toBioError(error)
    }
  }

  /** Every page with its views over the last 30 days, the main one first. */
  async listPages(): Promise<BioPageSummary[]> {
    const { rows } = await this.pool.query(
      `SELECT id, slug, display_name, is_published, updated_at,
 (SELECT COALESCE(SUM(views_count), 0)::int FROM bio_page_views v
 WHERE v.page_id = p.id AND bucket_date > (now() AT TIME ZONE 'UTC')::date - 30) AS views
 FROM bio_pages p ORDER BY NOT is_root, slug`
    )
    return rows
  }

  /** Whether a page has this address, published or not. */
  async hasPage(slug: string): Promise<boolean> {
    const { rows } = await this.pool.query(
      "SELECT 1 FROM bio_pages WHERE slug=$1",
      [slug]
    )
    return rows.length > 0
  }

  /** A new draft that already looks like the main page. */
  async createPage(slug: string) {
    try {
      await assertFreeSlug(this.pool, slug)
      const main = await readPage(this.pool, null, false)
      const c = columns({
        ...storedBioPageSchema.parse(
          main?.page ?? { display_name: "Your name" }
        ),
        is_published: false,
        slug,
      })
      const { rows } = await this.pool.query(
        `INSERT INTO bio_pages (${c.names}) VALUES (${c.params}) RETURNING *`,
        c.values
      )
      return BioPageRecord.parse(rows[0])
    } catch (error) {
      throw toBioError(error)
    }
  }

  async renamePage(slug: string, next: string) {
    try {
      await assertFreeSlug(this.pool, next)
      const { rows } = await this.pool.query(
        "UPDATE bio_pages SET slug=$2, updated_at=clock_timestamp() WHERE slug=$1 RETURNING *",
        [slug, next]
      )
      if (!rows.length) throw notFound()
      return BioPageRecord.parse(rows[0])
    } catch (error) {
      throw toBioError(error)
    }
  }

  async deletePage(slug: string) {
    const { rowCount } = await this.pool.query(
      "DELETE FROM bio_pages WHERE slug=$1",
      [slug]
    )
    if (!rowCount) throw notFound()
  }

  /** One update, so overlapping patches keep each other's fields. */
  async patchBioPage(input: BioPagePatch, slug?: Slug) {
    return this.transaction(async (client) => {
      const patch = bioPagePatchSchema.parse(input)
      await keepAssets(this.pool, [patch.avatar_url])
      // Column names come from the strict schema, never from request keys.
      const set = Object.keys(patch).map((key, i) =>
        key === "style"
          ? `style = style || $${i + 1}::jsonb`
          : `${key} = $${i + 1}`
      )
      set.push("updated_at = clock_timestamp()")
      const { rows } = await client.query(
        `UPDATE bio_pages SET ${set.join(", ")} WHERE ${BY_SLUG} $${set.length} RETURNING *`,
        [...Object.values(patch), slug ?? null]
      )
      if (rows.length) {
        const page = BioPageRecord.parse(rows[0])
        // A patch can change only one of the two, so check what came out. Pages
        // that were stored with one language twice can still change the rest.
        if (patch.lang !== undefined || patch.translation !== undefined)
          assertTwoLanguages(page)
        return page
      }
      if (slug != null) throw notFound()
      return upsertPage(client, bioPageSchema.parse(patch))
    })
  }

  /** Lock a page, found by its slug or by one of its blocks, and change it. */
  private mutate<T>(
    where: { slug: Slug } | { blockId: number },
    fn: (client: PoolClient, pageId: number) => Promise<T>
  ) {
    return this.transaction(async (client) => {
      const { rows } = await client.query(
        "blockId" in where
          ? "SELECT p.id FROM bio_pages p JOIN bio_blocks b ON b.page_id=p.id WHERE b.id=$1 FOR UPDATE OF p"
          : `SELECT id FROM bio_pages WHERE ${BY_SLUG} $1 FOR UPDATE`,
        ["blockId" in where ? where.blockId : (where.slug ?? null)]
      )
      if (!rows.length)
        throw "blockId" in where
          ? new BioError(404, "Bio block not found")
          : notFound()
      const result = await fn(client, rows[0].id)
      await client.query(
        "UPDATE bio_pages SET updated_at=clock_timestamp() WHERE id=$1",
        [rows[0].id]
      )
      return result
    })
  }

  createBlock(input: BioBlockInput, slug?: Slug, rights = allRights) {
    return this.mutate({ slug }, async (client, pageId) => {
      const { rows } = await client.query(
        "SELECT COALESCE(MAX(position),-1)+1 AS next, COUNT(*)::int AS total FROM bio_blocks WHERE page_id=$1",
        [pageId]
      )
      if (rows[0].total >= BIO_MAX_BLOCKS)
        throw new BioError(400, BIO_TOO_MANY_BLOCKS)
      await keepAssets(client, images(input))
      return insertBlock(client, pageId, input, rows[0].next, rights)
    })
  }

  updateBlock(id: number, patch: BioBlockPatch, rights = allRights) {
    return this.mutate({ blockId: id }, async (client, pageId) => {
      await keepAssets(client, images(patch))
      const { rows } = await client.query<BlockRow>(
        "SELECT * FROM bio_blocks WHERE page_id=$1 AND id=$2",
        [pageId, bioIdSchema.parse(id)]
      )
      return patchBlock(client, rows[0], patch, rights)
    })
  }

  /** Replace the page and its whole block list, or change nothing at all. */
  saveDocument(
    input: BioDocumentPutInput,
    slug?: Slug,
    rights = allRights
  ): Promise<RootBioPage> {
    return this.transaction(async (client) => {
      const { rows } = await client.query(
        `SELECT id, updated_at FROM bio_pages WHERE ${BY_SLUG} $1 FOR UPDATE`,
        [slug ?? null]
      )
      if (slug != null && !rows.length) throw notFound()
      const current = rows.length ? +new Date(rows[0].updated_at) : null
      const expected = input.revision ? +new Date(input.revision) : null
      if (current !== expected) throw stale()

      await keepAssets(client, [
        input.page.avatar_url,
        ...input.blocks.flatMap(({ fields }) => images(fields)),
      ])
      const page = await upsertPage(client, input.page, slug, !rows.length)
      const keep = input.blocks.flatMap(({ id }) => (id ? [id] : []))
      if (new Set(keep).size !== keep.length)
        throw new BioError(400, "Include each block at most once")
      await client.query(
        "DELETE FROM bio_blocks WHERE page_id=$1 AND NOT (id = ANY($2::int[]))",
        [page.id, keep]
      )
      const stored = await client.query<BlockRow>(
        "SELECT * FROM bio_blocks WHERE page_id=$1",
        [page.id]
      )
      const byId = new Map(stored.rows.map((row) => [row.id, row]))
      for (const [position, { id, fields }] of input.blocks.entries()) {
        if (id) await patchBlock(client, byId.get(id), fields, rights, position)
        else
          await insertBlock(
            client,
            page.id,
            bioBlockSchema.parse(fields),
            position,
            rights
          )
      }
      const root = await readPage(client, slug, false)
      if (!root) throw notFound()
      return root
    })
  }

  /** Store an uploaded image and return the path it is served from. */
  async createAsset(data: Buffer) {
    const type = bioAssetType(data)
    if (!type) throw new BioError(400, "Upload a WebP, PNG or JPEG image")
    if (data.length > 1024 * 1024)
      throw new BioError(400, "The image is larger than 1 MB")
    // Loaded here because this module is also behind every redirect.
    const { default: sharp } = await import("sharp")
    // Reads the header only, so the size of the picture does not matter.
    const { width, height } = await sharp(data, { limitInputPixels: false })
      .metadata()
      .catch(() => {
        throw new BioError(400, "The image cannot be read")
      })
    if (Math.max(width, height) > MAX_IMAGE_SIDE)
      throw new BioError(
        400,
        `The image is larger than ${MAX_IMAGE_SIDE} pixels per side`
      )
    await purgeUnusedAssets(this.pool)
    const name = `u-${nanoid()}.${type}`
    await this.pool.query(
      "INSERT INTO bio_assets(name,data,unused_since) VALUES($1,$2,now())",
      [name, data]
    )
    return `/bio-assets/${name}`
  }

  async getAsset(name: string): Promise<Uint8Array | null> {
    const { rows } = await this.pool.query(
      "SELECT data FROM bio_assets WHERE name=$1",
      [name]
    )
    return rows[0]?.data ?? null
  }

  deleteBlock(id: number) {
    return this.mutate(
      { blockId: bioIdSchema.parse(id) },
      async (client, pageId) => {
        const result = await client.query(
          "DELETE FROM bio_blocks WHERE page_id=$1 AND id=$2",
          [pageId, id]
        )
        if (!result.rowCount) throw new BioError(404, "Bio block not found")
      }
    )
  }

  reorderBlocks(input: { ids: number[] }, slug?: Slug) {
    return this.mutate({ slug }, async (client, pageId) => {
      const { ids } = bioOrderSchema.parse(input)
      const set = new Set(ids)
      const { rows } = await client.query(
        "SELECT id FROM bio_blocks WHERE page_id=$1",
        [pageId]
      )
      if (
        set.size !== ids.length ||
        rows.length !== ids.length ||
        rows.some((r) => !set.has(r.id))
      )
        throw new BioError(400, "Include each block of this page exactly once")
      await client.query(
        `UPDATE bio_blocks b SET position=seq.n-1
 FROM unnest($2::int[]) WITH ORDINALITY AS seq(id,n) WHERE b.page_id=$1 AND b.id=seq.id`,
        [pageId, ids]
      )
    })
  }
}
export const bioService = new BioService()
