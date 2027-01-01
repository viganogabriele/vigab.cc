import { createHash } from "node:crypto"
import { nanoid } from "nanoid"
import type { Pool, PoolClient } from "pg"
import { ZodError } from "zod"
import { actor } from "./actor"
import {
  BIO_ASSET_TYPES,
  bioAssetType,
  keepAssets,
  MAX_ASSET_BYTES,
  MAX_IMAGE_SIDE,
  purgeUnusedAssets,
} from "./bio-assets"
import {
  type BioDocument,
  type BioDocumentPutInput,
  type BioPageSettings,
  type BioPageSummary,
  type BioVersion,
  StoredBioDocument,
} from "./bio-contract"
import {
  keepFolders,
  lockFolders,
  orderFolders,
  placeFolder,
  placePages,
  readFolderPages,
  readFolders,
} from "./bio-folders"
import { sameLanguage } from "./bio-language"
import { getPool } from "./db"
import { hashPassword } from "./password"
import { checkPassword } from "./password-gate"
import {
  type BioBlock,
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
  type BioPagesPatch,
  type BioSettingsPatch,
  bioBlockPatchSchema,
  bioBlockSchema,
  bioIdSchema,
  bioOrderSchema,
  bioPagePatchSchema,
  bioPageSchema,
  bioSlugSchema,
  isSafeHref,
  type RemovedFolder,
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

function formatZodPath(path: (string | number)[]) {
  return path.reduce<string>(
    (out, part) =>
      typeof part === "number"
        ? `${out}[${part}]`
        : out
          ? `${out}.${part}`
          : part,
    ""
  )
}

function formatZodError(error: ZodError) {
  const issue = error.issues[0]
  if (!issue) return "Invalid input"
  const path = formatZodPath(issue.path)
  return path ? `${path}: ${issue.message}` : issue.message
}

function withZodPathPrefix<T>(prefix: (string | number)[], fn: () => T): T {
  try {
    return fn()
  } catch (error) {
    if (error instanceof ZodError) {
      throw new ZodError(
        error.issues.map((issue) => ({
          ...issue,
          path: [...prefix, ...issue.path],
        }))
      )
    }
    throw error
  }
}

export function toBioError(
  error: unknown,
  operation: "write" | "deleteUrl" = "write"
): unknown {
  if (error instanceof ZodError) return new BioError(400, formatZodError(error))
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
  "b.block_type IN ('link','social','qr') AND u.fallback_url IS NULL"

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
  // It is the main page that the others follow.
  if (slug == null && page.main_photo) page.main_photo = false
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

/** What the person who saves is allowed to do. */
type Rights = { publishClicks: boolean }
const allRights: Rights = { publishClicks: true }

/**
 * Showing the clicks of all links to everyone needs the right to see them. A
 * block that does already can still be saved without it, so `row` must be the
 * block as the locked page has it: someone may have just turned it off.
 */
function checkPublishing(
  { look }: { look?: { publish_clicks?: boolean } | null },
  { publishClicks }: Rights,
  row?: Pick<BlockRow, "look">
) {
  if (look?.publish_clicks && !publishClicks && !row?.look?.publish_clicks)
    throw new BioError(403, "Insufficient permissions for this operation")
}

async function insertBlock(
  db: Db,
  pageId: number,
  fields: ReturnType<typeof storedBioBlockSchema.parse>,
  position: number,
  rights: Rights
) {
  checkPublishing(fields, rights)
  const c = columns({
    ...fields,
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
  patch: StoredBioDocument["blocks"][number]["fields"],
  rights: Rights,
  position?: number
) {
  if (!row) throw new BioError(404, "Bio block not found")
  checkPublishing(patch, rights, row)
  const current = storedBioBlockPatchSchema.parse(row)
  const c = columns({
    ...storedBioBlockSchema.parse({ ...current, ...patch }),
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

/** The page on its own, as versions and copies keep it. */
export function toDocument({ page, blocks }: RootBioPage): StoredBioDocument {
  return {
    page: storedBioPageSchema.parse(page),
    blocks: blocks.map((block) => ({
      id: block.id,
      fields: storedBioBlockPatchSchema.parse(block),
    })),
  }
}

/** The pictures of a document must survive while it is kept. */
const picturesOf = (value: unknown) => [JSON.stringify(value)]

const NO_DRAFT = { draft: null, publish_at: null, draft_token: null }

const changed = () =>
  new BioError(404, "The folders have changed in the meantime. Try again.")

async function assertFolder(client: PoolClient, name: string) {
  if (!(await readFolders(client)).includes(name)) throw changed()
}

async function assertPages(client: PoolClient, slugs: string[]) {
  const { rows } = await client.query(
    "SELECT 1 FROM bio_pages WHERE slug = ANY($1::text[]) ORDER BY id FOR UPDATE",
    [slugs]
  )
  if (rows.length !== slugs.length) throw notFound()
}

/** Versions kept for each page. */
const MAX_VERSIONS = 200

/**
 * Keep the page as it is now, before a change. Small changes that follow each
 * other, like those of an assistant, share one version.
 */
async function keepVersion(db: Db, pageId: number, always: boolean) {
  if (!always) {
    const { rows } = await db.query(
      `SELECT 1 FROM bio_versions
       WHERE page_id = $1 AND saved_at > now() - interval '10 minutes' LIMIT 1`,
      [pageId]
    )
    if (rows.length) return
  }
  const { rows } = await db.query("SELECT slug FROM bio_pages WHERE id = $1", [
    pageId,
  ])
  const root = rows[0] && (await readPage(db, rows[0].slug, false))
  if (!root?.blocks.length) return
  await db.query(
    "INSERT INTO bio_versions (page_id, actor, document) VALUES ($1, $2, $3)",
    [pageId, actor.getStore() || null, JSON.stringify(toDocument(root))]
  )
  await db.query(
    `DELETE FROM bio_versions WHERE page_id = $1 AND id <= (
       SELECT id FROM bio_versions WHERE page_id = $1
       ORDER BY id DESC OFFSET ${MAX_VERSIONS} LIMIT 1)`,
    [pageId]
  )
}

/** Write a document over the page and its blocks. */
async function writeBlocks(
  db: Db,
  pageId: number,
  blocks: StoredBioDocument["blocks"],
  rights = allRights
) {
  const keep = blocks.flatMap(({ id }) => (id ? [id] : []))
  if (new Set(keep).size !== keep.length)
    throw new BioError(400, "Include each block at most once")
  await db.query(
    "DELETE FROM bio_blocks WHERE page_id=$1 AND NOT (id = ANY($2::int[]))",
    [pageId, keep]
  )
  const stored = await db.query<BlockRow>(
    "SELECT * FROM bio_blocks WHERE page_id=$1",
    [pageId]
  )
  const byId = new Map(stored.rows.map((row) => [row.id, row]))
  for (const [position, { id, fields }] of blocks.entries()) {
    try {
      if (id) await patchBlock(db, byId.get(id), fields, rights, position)
      else
        await insertBlock(
          db,
          pageId,
          storedBioBlockSchema.parse(fields),
          position,
          rights
        )
    } catch (error) {
      if (error instanceof ZodError) {
        throw new ZodError(
          error.issues.map((issue) => ({
            ...issue,
            path: ["blocks", position, "fields", ...issue.path],
          }))
        )
      }
      throw error
    }
  }
}

/** Blocks of a draft have no id until they are saved. */
const DRAFT_IDS = 2_000_000_000

/** The page as it would be if this document were saved now. */
async function renderDocument(
  db: Db,
  page: BioPage,
  document: StoredBioDocument
): Promise<RootBioPage> {
  const { rows } = await db.query<BlockRow>(
    "SELECT * FROM bio_blocks WHERE page_id = $1",
    [page.id]
  )
  const byId = new Map(rows.map((row) => [row.id, row]))
  const merged = document.blocks.flatMap(({ id, fields }, position) => {
    const before = id ? byId.get(id) : undefined
    const block = storedBioBlockSchema.safeParse({
      ...(before && storedBioBlockPatchSchema.parse(before)),
      ...fields,
    })
    // A link that was deleted since then takes its card with it.
    if (!block.success) return []
    return [{ ...block.data, id: before?.id ?? DRAFT_IDS + position, position }]
  })
  const links = await db.query(
    `SELECT u.id, u.short_code, u.active_from, u.expires_at, u.fallback_url
     FROM urls u WHERE u.id = ANY($1::int[])`,
    [merged.flatMap(({ url_id }) => url_id ?? [])]
  )
  const linkOf = new Map(links.rows.map((row) => [row.id, row]))
  const now = new Date()
  return {
    page: { ...page, ...document.page },
    blocks: merged.flatMap((block) => {
      const link = block.url_id === null ? null : linkOf.get(block.url_id)
      if (link === undefined) return []
      const onlyLink =
        link &&
        link.fallback_url === null &&
        ["link", "social", "qr"].includes(block.block_type)
      return [
        {
          ...block,
          page_id: page.id,
          created_at: now,
          updated_at: now,
          short_code: link?.short_code ?? null,
          link_window: onlyLink
            ? { from: link.active_from, until: link.expires_at }
            : null,
        } as BioBlock,
      ]
    }),
  }
}

type SettingsRow = Omit<BioPageSettings, "has_password" | "has_draft"> & {
  id: number
  password_hash: string | null
  draft: unknown
}
const SETTINGS =
  "id, visibility, password_hash, takeover, project, cutout_public, draft, publish_at, draft_token"

const toSettings = ({
  id: _id,
  password_hash,
  draft,
  takeover,
  ...row
}: SettingsRow): BioPageSettings => ({
  ...row,
  takeover: takeover && {
    url: takeover.url,
    until: takeover.until && new Date(takeover.until),
  },
  has_password: password_hash !== null,
  has_draft: draft !== null,
})

/** What the browser keeps after the right password; it changes with it. */
const lockOf = (hash: string | null) =>
  hash && createHash("sha256").update(`bio-page:${hash}`).digest("base64url")

/** Everything the public address of a page needs to answer. */
export type PublicBio = {
  /** Null while only the scheduled version exists. */
  live: RootBioPage | null
  /** Replaces the page at a moment that no deployment has to be awake for. */
  next: (RootBioPage & { at: Date }) | null
  visibility: BioPageSettings["visibility"]
  lock: string | null
  takeover: BioPageSettings["takeover"]
  cutout_public: boolean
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
      await keepAssets(this.pool, [input.avatar_url, input.avatar_cutout_url])
      return await upsertPage(this.pool, input, slug)
    } catch (error) {
      throw toBioError(error)
    }
  }

  /** What visitors get, also after a scheduled change. */
  async getPublicPage(slug: Slug): Promise<PublicBio | null> {
    const { rows } = await this.pool.query<SettingsRow>(
      `SELECT ${SETTINGS} FROM bio_pages WHERE ${BY_SLUG} $1
         AND (is_published OR (publish_at IS NOT NULL AND draft IS NOT NULL))`,
      [slug ?? null]
    )
    if (!rows[0]) return null
    const { takeover, visibility, cutout_public } = toSettings(rows[0])
    const { draft, publish_at, password_hash } = rows[0]
    const document = publish_at && StoredBioDocument.safeParse(draft)
    let next: PublicBio["next"] = null
    let live: RootBioPage | null
    if (document?.success) {
      const [current, livePage] = await Promise.all([
        readPage(this.pool, slug, false),
        readPage(this.pool, slug, true),
      ])
      live = livePage
      if (current)
        next = {
          at: publish_at as Date,
          ...(await renderDocument(
            this.pool,
            // Its preview image has to be drawn again at that moment.
            { ...current.page, updated_at: publish_at as Date },
            document.data
          )),
        }
    } else {
      live = await readPage(this.pool, slug, true)
    }
    return {
      live,
      next,
      visibility,
      lock: lockOf(password_hash),
      takeover,
      cutout_public,
    }
  }

  /** The draft behind its secret address, or null. */
  async getDraftByToken(
    slug: Slug,
    token: string
  ): Promise<RootBioPage | null> {
    const { rows } = await this.pool.query(
      `SELECT draft FROM bio_pages
       WHERE ${BY_SLUG} $1 AND draft_token = $2 AND draft IS NOT NULL`,
      [slug ?? null, token]
    )
    const document = StoredBioDocument.safeParse(rows[0]?.draft)
    const root = document.success && (await readPage(this.pool, slug, false))
    return root && document.success
      ? renderDocument(this.pool, root.page, document.data)
      : null
  }

  checkPassword(pageId: number, password: string, visitor: string) {
    return checkPassword(this.pool, "page", pageId, password, visitor)
  }

  async getSettings(slug?: Slug): Promise<BioPageSettings | null> {
    const { rows } = await this.pool.query<SettingsRow>(
      `SELECT ${SETTINGS} FROM bio_pages WHERE ${BY_SLUG} $1`,
      [slug ?? null]
    )
    return rows[0] ? toSettings(rows[0]) : null
  }

  private async updateSettings(slug: Slug, values: Record<string, unknown>) {
    const c = columns(values)
    // Not a change of the page itself, so an open editor stays valid.
    return this.transaction(async (client) => {
      if (slug && "project" in values) {
        await lockFolders(client)
        await keepFolders(client, [slug])
      }
      const { rows } = await client.query<SettingsRow>(
        `UPDATE bio_pages SET (${c.names}) = ROW(${c.params})
         WHERE ${BY_SLUG} $${c.values.length + 1} RETURNING ${SETTINGS}`,
        [...c.values, slug ?? null]
      )
      if (!rows[0]) throw notFound()
      return toSettings(rows[0])
    })
  }

  async patchSettings({ password, ...patch }: BioSettingsPatch, slug?: Slug) {
    if (slug && patch.cutout_public)
      throw new BioError(400, "Only the main page has a public photo address")
    const values = {
      ...patch,
      ...(password !== undefined && {
        password_hash: password && (await hashPassword(password)),
      }),
    }
    if (!Object.keys(values).length)
      throw new BioError(400, "Nothing to change")
    return this.updateSettings(slug, values)
  }

  async getDraft(slug?: Slug): Promise<StoredBioDocument | null> {
    const { rows } = await this.pool.query(
      `SELECT draft FROM bio_pages WHERE ${BY_SLUG} $1`,
      [slug ?? null]
    )
    return rows[0]?.draft ? StoredBioDocument.parse(rows[0].draft) : null
  }

  async putDraft(
    document: BioDocument,
    publishAt: string | null,
    slug?: Slug,
    rights = allRights
  ): Promise<BioPageSettings> {
    assertTwoLanguages(document.page)
    if (publishAt && +new Date(publishAt) <= Date.now())
      throw new BioError(400, "Choose a moment in the future")
    if (!rights.publishClicks) {
      const now = await readPage(this.pool, slug, false)
      const looks = new Map(now?.blocks.map((block) => [block.id, block]))
      for (const { id, fields } of document.blocks)
        checkPublishing(fields, rights, looks.get(id ?? 0))
    }
    await keepAssets(this.pool, picturesOf(document))
    const { draft_token } = (await this.getSettings(slug)) ?? {}
    return this.updateSettings(slug, {
      draft: JSON.stringify({
        ...document,
        // A schedule is a promise to go online.
        page: {
          ...document.page,
          is_published: document.page.is_published || publishAt !== null,
        },
      }),
      publish_at: publishAt,
      draft_token: draft_token ?? nanoid(24),
    })
  }

  async deleteDraft(slug?: Slug): Promise<void> {
    await this.updateSettings(slug, NO_DRAFT)
  }

  /**
   * Save the scheduled drafts whose moment has come. Visitors already see
   * them: this only makes the page what they see. Returns their slugs.
   */
  async publishDue(): Promise<(string | null)[]> {
    const { rows } = await this.pool.query(
      "SELECT id, slug FROM bio_pages WHERE publish_at <= now() AND draft IS NOT NULL"
    )
    const done: (string | null)[] = []
    for (const { id, slug } of rows)
      await this.transaction(async (client) => {
        const { rows: due } = await client.query(
          "SELECT draft FROM bio_pages WHERE id = $1 AND publish_at <= now() FOR UPDATE",
          [id]
        )
        const document = StoredBioDocument.safeParse(due[0]?.draft)
        if (!document.success) return
        const current = await readPage(client, slug, false)
        if (!current) return
        await keepVersion(client, id, true)
        // The same blocks that visitors got, without what no longer works.
        const shown = await renderDocument(client, current.page, document.data)
        const blocks = toDocument(shown).blocks.map(({ id, fields }) => ({
          id: id && id >= DRAFT_IDS ? null : id,
          fields,
        }))
        await upsertPage(client, document.data.page, slug)
        await writeBlocks(client, id, blocks)
        const c = columns(NO_DRAFT)
        await client.query(
          `UPDATE bio_pages SET (${c.names}) = ROW(${c.params}) WHERE id = $${c.values.length + 1}`,
          [...c.values, id]
        )
        done.push(slug)
      })
    return done
  }

  async listVersions(slug?: Slug): Promise<BioVersion[]> {
    const { rows } = await this.pool.query(
      `SELECT v.id, v.saved_at, v.actor,
         jsonb_array_length(v.document->'blocks') AS blocks
       FROM bio_versions v JOIN bio_pages p ON p.id = v.page_id
       WHERE p.${BY_SLUG} $1 ORDER BY v.id DESC`,
      [slug ?? null]
    )
    return rows
  }

  async getVersion(id: number): Promise<StoredBioDocument | null> {
    const { rows } = await this.pool.query(
      "SELECT document FROM bio_versions WHERE id = $1",
      [id]
    )
    return rows[0] ? StoredBioDocument.parse(rows[0].document) : null
  }

  /** Every page with its views over the last 30 days, the main one first. */
  async listPages(): Promise<BioPageSummary[]> {
    const { rows } = await this.pool.query(
      `SELECT id, slug, display_name, is_published, updated_at, visibility, project,
 password_hash IS NOT NULL AS has_password, draft IS NOT NULL AS has_draft,
 publish_at, main_photo, COALESCE(style->>'menu', '') AS menu,
 (SELECT COALESCE(SUM(views_count), 0)::int FROM bio_page_views v
 WHERE v.page_id = p.id AND bucket_date > (now() AT TIME ZONE 'UTC')::date - 30) AS views
 FROM bio_pages p ORDER BY NOT is_root, position, slug`
    )
    return rows
  }

  /** Whether visitors can open the page, before a change. */
  async isOnline(slug?: Slug): Promise<boolean> {
    const { rows } = await this.pool.query(
      `SELECT is_published FROM bio_pages WHERE ${BY_SLUG} $1`,
      [slug ?? null]
    )
    return !!rows[0]?.is_published
  }

  /** Whether a page has this address, published or not. */
  async hasPage(slug: string): Promise<boolean> {
    const { rows } = await this.pool.query(
      "SELECT 1 FROM bio_pages WHERE slug=$1",
      [slug]
    )
    return rows.length > 0
  }

  /**
   * A new page, offline: with the look of the main one and nothing on it, a
   * copy of another page, or what a document says. What comes from the main
   * page follows its photo, where a copy of it would be left behind.
   */
  createPage(
    slug: string,
    {
      from,
      document,
      project = null,
    }: {
      from?: string | null
      document?: BioDocument
      project?: string | null
    } = {},
    rights = allRights
  ): Promise<BioPage> {
    return this.transaction(async (client) => {
      await assertFreeSlug(client, slug)
      const source = await readPage(client, from, false)
      if (from && !source) throw notFound()
      const { page, blocks } = document ??
        (source && toDocument(source)) ?? {
          page: { display_name: "Your name" },
          blocks: [],
        }
      const c = columns({
        ...storedBioPageSchema.parse(page),
        ...(!document &&
          source?.page.is_root && {
            main_photo: true,
            avatar_url: null,
            avatar_cutout_url: null,
            avatar_alt: "",
          }),
        is_published: false,
        slug,
        project,
      })
      const { rows } = await client.query(
        `INSERT INTO bio_pages (${c.names}) VALUES (${c.params}) RETURNING *`,
        c.values
      )
      const created = BioPageRecord.parse(rows[0])
      if (document || from !== undefined) {
        await keepAssets(client, picturesOf([page, blocks]))
        await writeBlocks(
          client,
          created.id,
          blocks.map(({ fields }) => ({ id: null, fields })),
          rights
        )
      }
      return created
    })
  }

  /** All of them or none, whatever is asked for. */
  changePages({ slugs, project, before, main_photo }: BioPagesPatch) {
    return this.changeFolders(async (client) => {
      const pages = [...new Set(slugs)]
      await assertPages(client, pages)
      if (project !== undefined)
        await this.placeIn(client, pages, project, before)
      // A change of the pages, unlike a move: an editor still open must not
      // put the old choice back. No version, because their photo is kept.
      if (main_photo !== undefined)
        await client.query(
          `UPDATE bio_pages SET main_photo = $2, updated_at = clock_timestamp()
           WHERE slug = ANY($1::text[]) AND main_photo <> $2`,
          [pages, main_photo]
        )
    })
  }

  /**
   * All of them or none: a page that does not exist stops the others. They go
   * before another page of the project, or last with `null`. Without `before`
   * they have no place of their own, and are sorted by address.
   */
  private async placeIn(
    client: PoolClient,
    moved: string[],
    project: string | null,
    before?: string | null
  ) {
    // Not a change of the pages themselves, so an open editor stays valid.
    if (before === undefined) {
      await keepFolders(client, moved, project)
      await client.query(
        "UPDATE bio_pages SET project = $2, position = 0 WHERE slug = ANY($1::text[])",
        [moved, project]
      )
      return
    }
    // A place was chosen in a folder that someone else renamed or removed.
    if (project !== null) await assertFolder(client, project)
    const others = (await readFolderPages(client, project)).filter(
      (slug) => !moved.includes(slug)
    )
    const index = before === null ? others.length : others.indexOf(before)
    if (index < 0) throw changed()
    await keepFolders(client, moved)
    await placePages(client, moved, project, others, index)
  }

  listFolders(): Promise<string[]> {
    return readFolders(this.pool)
  }

  /** The order of the folders. Empty ones that are not in it are removed. */
  setFolders(names: string[]) {
    return this.changeFolders(async (client) => {
      await client.query(
        "DELETE FROM bio_folders WHERE name <> ALL($1::text[])",
        [names]
      )
      await orderFolders(client, names)
    })
  }

  /** A folder after the others, or the one with that name, with pages in it. */
  createFolder(name: string, slugs: string[] = []) {
    const moved = [...new Set(slugs)]
    return this.changeFolders(async (client) => {
      await assertPages(client, moved)
      if (!(await readFolders(client)).includes(name))
        await placeFolder(client, name, null)
      await keepFolders(client, moved)
      const others = (await readFolderPages(client, name)).filter(
        (slug) => !moved.includes(slug)
      )
      if (moved.length) await placePages(client, moved, name, others)
    })
  }

  /** Before another folder, or last with `null`. */
  moveFolder(name: string, before: string | null) {
    return this.changeFolders(async (client) => {
      await assertFolder(client, name)
      if (before !== null) await assertFolder(client, before)
      if (before !== name) await placeFolder(client, name, before)
    })
  }

  /** Its pages lose the place they were given, and go by address again. */
  sortFolder(name: string) {
    return this.changeFolders(async (client) => {
      await assertFolder(client, name)
      await client.query(
        "UPDATE bio_pages SET position = 0 WHERE project = $1",
        [name]
      )
    })
  }

  /** Its pages stay, without a folder. The answer is what puts it back. */
  removeFolder(name: string): Promise<RemovedFolder> {
    return this.changeFolders(async (client) => {
      const names = await readFolders(client)
      const index = names.indexOf(name)
      if (index < 0) throw changed()
      const { rows } = await client.query<{ id: number; slug: string }>(
        `SELECT id, slug FROM bio_pages WHERE slug IS NOT NULL AND project = $1
         ORDER BY position, slug`,
        [name]
      )
      const slugs = rows.map(({ slug }) => slug)
      if (slugs.length)
        await placePages(
          client,
          slugs,
          null,
          await readFolderPages(client, null)
        )
      await client.query("DELETE FROM bio_folders WHERE name = $1", [name])
      return {
        name,
        before: names[index + 1] ?? null,
        pages: rows.map(({ id }) => id),
      }
    })
  }

  /** Undoes a removal, but leaves alone the pages that went elsewhere since. */
  restoreFolder({ name, before, pages }: RemovedFolder) {
    return this.changeFolders(async (client) => {
      if (!(await readFolders(client)).includes(name))
        await placeFolder(client, name, before)
      const { rows } = await client.query<{ slug: string }>(
        `SELECT p.slug FROM unnest($1::int[]) WITH ORDINALITY o(id, place)
         JOIN bio_pages p USING (id)
         WHERE p.slug IS NOT NULL AND p.project IS NULL
         GROUP BY p.slug ORDER BY MIN(o.place)`,
        [pages]
      )
      if (rows.length)
        await placePages(
          client,
          rows.map(({ slug }) => slug),
          name,
          await readFolderPages(client, name)
        )
    })
  }

  private changeFolders<T>(change: (client: PoolClient) => Promise<T>) {
    return this.transaction(async (client) => {
      await lockFolders(client)
      return change(client)
    })
  }

  renamePage(slug: string, next: string) {
    // A move that is going on finds the pages by address.
    return this.changeFolders(async (client) => {
      await assertFreeSlug(client, next)
      const { rows } = await client.query(
        "UPDATE bio_pages SET slug=$2, updated_at=clock_timestamp() WHERE slug=$1 RETURNING *",
        [slug, next]
      )
      if (!rows.length) throw notFound()
      return BioPageRecord.parse(rows[0])
    })
  }

  deletePage(slug: string) {
    return this.changeFolders(async (client) => {
      await keepFolders(client, [slug])
      const { rowCount } = await client.query(
        "DELETE FROM bio_pages WHERE slug=$1",
        [slug]
      )
      if (!rowCount) throw notFound()
    })
  }

  /** One update, so overlapping patches keep each other's fields. */
  async patchBioPage(input: BioPagePatch, slug?: Slug) {
    return this.transaction(async (client) => {
      const patch = bioPagePatchSchema.parse(input)
      if (slug == null && patch.main_photo)
        throw new BioError(400, "The main page has its own photo")
      await keepAssets(client, [patch.avatar_url, patch.avatar_cutout_url])
      const { rows: before } = await client.query(
        `SELECT id FROM bio_pages WHERE ${BY_SLUG} $1 FOR UPDATE`,
        [slug ?? null]
      )
      if (before[0]) await keepVersion(client, before[0].id, false)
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
      await keepVersion(client, rows[0].id, false)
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
      await keepAssets(client, picturesOf(input))
      return insertBlock(
        client,
        pageId,
        bioBlockSchema.parse(input),
        rows[0].next,
        rights
      )
    })
  }

  updateBlock(id: number, patch: BioBlockPatch, rights = allRights) {
    return this.mutate({ blockId: id }, async (client, pageId) => {
      await keepAssets(client, picturesOf(patch))
      const { rows } = await client.query<BlockRow>(
        "SELECT * FROM bio_blocks WHERE page_id=$1 AND id=$2",
        [pageId, bioIdSchema.parse(id)]
      )
      return patchBlock(
        client,
        rows[0],
        bioBlockPatchSchema.parse(patch),
        rights
      )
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

      await keepAssets(client, picturesOf([input.page, input.blocks]))
      if (rows.length) await keepVersion(client, rows[0].id, true)
      const page = await upsertPage(client, input.page, slug, !rows.length)
      await writeBlocks(
        client,
        page.id,
        input.blocks.map(({ id, fields }, position) => ({
          id,
          fields: withZodPathPrefix(["blocks", position, "fields"], () =>
            id
              ? bioBlockPatchSchema.parse(fields)
              : bioBlockSchema.parse(fields)
          ),
        })),
        rights
      )
      // What was put aside is either in here or no longer wanted.
      const c = columns(NO_DRAFT)
      await client.query(
        `UPDATE bio_pages SET (${c.names}) = ROW(${c.params}) WHERE id = $${c.values.length + 1}`,
        [...c.values, page.id]
      )
      const root = await readPage(client, slug, false)
      if (!root) throw notFound()
      return root
    })
  }

  /** Refuse an upload permission whose image is already here. */
  async checkUnusedUpload(id: string, db: Pool | PoolClient = this.pool) {
    const { rows } = await db.query(
      "SELECT 1 FROM bio_assets WHERE name = ANY($1::text[])",
      [Object.keys(BIO_ASSET_TYPES).map((type) => `u-${id}.${type}`)]
    )
    if (rows.length)
      throw new BioError(
        409,
        "This upload permission was already used. Ask for another one."
      )
  }

  /**
   * Store an uploaded image and return the path it is served from. With the id
   * of an upload permission, only the first image is stored. Images nobody uses
   * stay for a day, longer than a permission lasts.
   */
  async createAsset(data: Buffer, uploadId?: string) {
    const type = bioAssetType(data)
    if (!type) throw new BioError(400, "Upload a WebP, PNG or JPEG image")
    if (data.length > MAX_ASSET_BYTES)
      throw new BioError(400, "The image is larger than 1 MB")
    // Loaded here because this module is also behind every redirect.
    const { default: sharp } = await import("sharp")
    // Reads the header only, so the size of the picture does not matter.
    const { width, height } = await sharp(data, { limitInputPixels: false })
      .metadata()
      .catch(() => {
        throw new BioError(400, "The image cannot be read")
      })
    if (!width || !height || Math.max(width, height) > MAX_IMAGE_SIDE)
      throw new BioError(
        400,
        !width || !height
          ? "The image cannot be read"
          : `The image is larger than ${MAX_IMAGE_SIDE} pixels per side`
      )
    await purgeUnusedAssets(this.pool)
    const name = `u-${uploadId ?? nanoid()}.${type}`
    const insert = (db: Pool | PoolClient) =>
      db.query(
        "INSERT INTO bio_assets(name,data,unused_since) VALUES($1,$2,now())",
        [name, data]
      )
    if (uploadId)
      await this.transaction(async (client) => {
        // The name has the type in it, so its uniqueness is not enough.
        await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [
          `bio_upload:${uploadId}`,
        ])
        await this.checkUnusedUpload(uploadId, client)
        await insert(client)
      })
    else await insert(this.pool)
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
