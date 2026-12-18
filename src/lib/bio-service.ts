import type { Pool, PoolClient } from "pg"
import { ZodError } from "zod"
import { getPool } from "./db"
import {
  type BioBlockInput,
  type BioBlockPatch,
  BioBlockRecord,
  type BioPageInput,
  BioPageRecord,
  type RootBioPage,
} from "./schemas"
import {
  bioBlockPatchSchema,
  bioBlockSchema,
  bioIdSchema,
  bioOrderSchema,
  bioPageSchema,
  isSafeHref,
  storedBioBlockPatchSchema,
  storedBioBlockSchema,
} from "./validations"

export class BioError extends Error {
  constructor(
    public readonly status: 400 | 404 | 409,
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

export class BioService {
  private pool: Pool
  constructor(opts?: { pool?: Pool }) {
    this.pool = opts?.pool ?? getPool()
  }

  async getRootBioPage(publicOnly = false): Promise<RootBioPage | null> {
    const { rows } = await this.pool.query(
      `
 SELECT row_to_json(p) AS page, row_to_json(b) AS block,u.short_code
 FROM bio_pages p LEFT JOIN bio_blocks b ON b.page_id=p.id AND (NOT $1 OR b.is_active)
 LEFT JOIN urls u ON u.id=b.url_id
 WHERE p.is_root AND (NOT $1 OR p.is_published) ORDER BY b.position`,
      [publicOnly]
    )
    if (!rows.length) return null
    const page = BioPageRecord.parse(rows[0].page)
    const blocks = rows.flatMap(({ block, short_code }) => {
      if (
        !block ||
        (publicOnly &&
          block.direct_url !== null &&
          !isSafeHref(block.direct_url))
      )
        return []
      return [BioBlockRecord.parse({ ...block, short_code })]
    })
    return { page, blocks }
  }

  async upsertRootBioPage(input: BioPageInput) {
    try {
      const c = columns(bioPageSchema.parse(input))
      const { rows } = await this.pool.query(
        `INSERT INTO bio_pages(is_root,${c.names}) VALUES(TRUE,${c.params})
 ON CONFLICT (is_root) WHERE is_root DO UPDATE SET ${c.updates}, updated_at=clock_timestamp() RETURNING *`,
        c.values
      )
      return BioPageRecord.parse(rows[0])
    } catch (error) {
      throw toBioError(error)
    }
  }

  private async mutate<T>(
    fn: (client: PoolClient, pageId: number) => Promise<T>
  ) {
    const client = await this.pool.connect()
    try {
      await client.query("BEGIN")
      const { rows } = await client.query(
        "SELECT id FROM bio_pages WHERE is_root FOR UPDATE"
      )
      if (!rows.length) throw new BioError(404, "Bio page not found")
      const result = await fn(client, rows[0].id)
      await client.query(
        "UPDATE bio_pages SET updated_at=clock_timestamp() WHERE id=$1",
        [rows[0].id]
      )
      await client.query("COMMIT")
      return result
    } catch (error) {
      await client.query("ROLLBACK")
      throw toBioError(error)
    } finally {
      client.release()
    }
  }

  createBlock(input: BioBlockInput) {
    return this.mutate(async (client, pageId) => {
      const c = columns(bioBlockSchema.parse(input))
      const page = `$${c.values.length + 1}`
      const { rows } = await client.query(
        `INSERT INTO bio_blocks (${c.names},page_id,position)
 SELECT ${c.params},${page},COALESCE(MAX(position),-1)+1 FROM bio_blocks WHERE page_id=${page} RETURNING *`,
        [...c.values, pageId]
      )
      return BioBlockRecord.parse(rows[0])
    })
  }

  updateBlock(id: number, patch: BioBlockPatch) {
    return this.mutate(async (client, pageId) => {
      const where = [pageId, bioIdSchema.parse(id)]
      const { rows } = await client.query(
        "SELECT * FROM bio_blocks WHERE page_id=$1 AND id=$2",
        where
      )
      if (!rows.length) throw new BioError(404, "Bio block not found")
      const current = storedBioBlockPatchSchema.strip().parse(rows[0])
      const c = columns(
        storedBioBlockSchema.parse({
          ...current,
          ...bioBlockPatchSchema.parse(patch),
        })
      )
      const result = await client.query(
        `UPDATE bio_blocks SET (${c.names})=(${c.params}),updated_at=clock_timestamp()
 WHERE page_id=$${c.values.length + 1} AND id=$${c.values.length + 2} RETURNING *`,
        [...c.values, ...where]
      )
      return BioBlockRecord.parse(result.rows[0])
    })
  }

  deleteBlock(id: number) {
    return this.mutate(async (client, pageId) => {
      const result = await client.query(
        "DELETE FROM bio_blocks WHERE page_id=$1 AND id=$2",
        [pageId, bioIdSchema.parse(id)]
      )
      if (!result.rowCount) throw new BioError(404, "Bio block not found")
    })
  }

  reorderBlocks(input: { ids: number[] }) {
    return this.mutate(async (client, pageId) => {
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
        `UPDATE bio_blocks b SET position=seq.n-1,updated_at=clock_timestamp()
 FROM unnest($2::int[]) WITH ORDINALITY AS seq(id,n) WHERE b.page_id=$1 AND b.id=seq.id`,
        [pageId, ids]
      )
    })
  }
}
export const bioService = new BioService()
