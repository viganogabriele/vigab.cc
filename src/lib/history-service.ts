import type { Pool } from "pg"
import { beginAsActor } from "./actor"
import { getPool } from "./db"
import { TRACKED_LINK_COLUMNS } from "./platform-schema"
import type { LinkChange } from "./schemas"
import { LinkEditError } from "./url-service"

/** Unknown addresses kept at once: scanners try thousands of them. */
const MAX_MISSING = 500
const PAGE_SIZE = 50

const UNDOABLE: ReadonlySet<string> = new Set(
  TRACKED_LINK_COLUMNS.filter((name) => name !== "short_code")
)

/** What happened to links, and the addresses that lead nowhere. */
export class HistoryService {
  private pool: Pool
  constructor(opts?: { pool?: Pool }) {
    this.pool = opts?.pool ?? getPool()
  }

  /** Newest first. `before` is the id of the last change already seen. */
  async list({
    shortCode,
    before,
  }: {
    shortCode?: string
    before?: number
  }): Promise<LinkChange[]> {
    const { rows } = await this.pool.query(
      `WITH target AS (
         SELECT id FROM urls WHERE short_code = $1
         UNION ALL SELECT url_id FROM url_aliases WHERE alias_code = $1
       )
       SELECT c.*, u.id IS NOT NULL AS exists FROM link_changes c
       LEFT JOIN urls u ON u.id = c.url_id
       WHERE ($1::text IS NULL
         OR c.url_id IN (SELECT id FROM target)
         OR (NOT EXISTS (SELECT 1 FROM target) AND c.short_code = $1 AND u.id IS NULL))
         AND ($2::int IS NULL OR c.id < $2)
       ORDER BY c.id DESC LIMIT ${PAGE_SIZE}`,
      [shortCode ?? null, before ?? null]
    )
    return rows.map((row) => {
      const deleted = row.kind === "deleted"
      return {
        id: row.id,
        short_code: row.short_code,
        kind: row.kind,
        actor: row.actor,
        changed_at: row.changed_at,
        can_undo: deleted
          ? !row.exists
          : row.exists &&
            Object.keys(row.before).some((name) => UNDOABLE.has(name)),
        // A deleted link holds its whole row, with the hash of its password.
        fields: deleted
          ? [
              {
                name: "original_url",
                before: row.before.original_url,
                after: null,
              },
            ]
          : Object.keys(row.before)
              .sort()
              .map((name) => ({
                name,
                before: row.before[name] ?? null,
                after: row.after[name] ?? null,
              })),
      }
    })
  }

  /**
   * Take back one change. Returns the codes that lead somewhere else now, or
   * null if the change does not exist.
   */
  async undo(id: number): Promise<string[] | null> {
    const client = await this.pool.connect()
    try {
      await beginAsActor(client)
      const {
        rows: [change],
      } = await client.query("SELECT * FROM link_changes WHERE id = $1", [id])
      if (!change) {
        await client.query("ROLLBACK")
        return null
      }
      if (change.kind === "deleted") await this.restore(client, change)
      else {
        const names = Object.keys(change.before).filter((n) => UNDOABLE.has(n))
        if (!names.length)
          throw new LinkEditError("This change cannot be undone.")
        const { rows: updated } = await client.query<{
          active_from: Date | null
          expires_at: Date | null
        }>(
          `UPDATE urls u SET ${names.map((name) => `${name} = r.${name}`).join(", ")},
             ${names.includes("original_url") ? "checked_at = NULL, check_status = NULL, check_error = NULL, check_failures = 0," : ""}
             updated_at = CURRENT_TIMESTAMP
           FROM jsonb_populate_record(NULL::urls, $2) r WHERE u.id = $1
           RETURNING u.active_from, u.expires_at`,
          [change.url_id, JSON.stringify(change.before)]
        )
        if (!updated.length)
          throw new LinkEditError(
            "This link was deleted. Bring it back first, then undo the change."
          )
        const { active_from, expires_at } = updated[0]
        if (active_from && expires_at && expires_at <= active_from)
          throw new LinkEditError(
            "These settings do not fit the link as it is now."
          )
      }
      const { rows } = await client.query(
        `SELECT short_code AS code FROM urls WHERE id = $1
         UNION ALL SELECT alias_code FROM url_aliases WHERE url_id = $1`,
        [change.url_id]
      )
      await client.query("COMMIT")
      return rows.map(({ code }) => code)
    } catch (error) {
      await client.query("ROLLBACK")
      // check_violation
      if ((error as { code?: string }).code === "23514")
        throw new LinkEditError(
          "These settings do not fit the link as it is now."
        )
      throw error
    } finally {
      client.release()
    }
  }

  private async restore(
    client: { query: Pool["query"] },
    {
      url_id,
      short_code,
      before,
    }: { url_id: number; short_code: string; before: Record<string, unknown> }
  ) {
    const { rows: taken } = await client.query(
      `SELECT 1 FROM urls WHERE id = $1 OR short_code = $2
       UNION ALL SELECT 1 FROM url_aliases WHERE alias_code = $2
       UNION ALL SELECT 1 FROM bio_pages WHERE slug = $2 LIMIT 1`,
      [url_id, short_code]
    )
    if (taken.length)
      throw new LinkEditError(`"${short_code}" is in use again.`)
    const { rows: columns } = await client.query<{ name: string }>(
      `SELECT attname::text AS name FROM pg_attribute
       WHERE attrelid = 'urls'::regclass AND attnum > 0 AND NOT attisdropped`
    )
    // Columns added since then keep their default.
    const names = columns
      .map(({ name }) => name)
      .filter((name) => name in before)
      .join(", ")
    await client.query(
      `INSERT INTO urls (${names}) SELECT ${names} FROM jsonb_populate_record(NULL::urls, $1)`,
      [JSON.stringify(before)]
    )
    await client.query(
      `INSERT INTO url_tags (url_id, tag_name)
       SELECT $1::int, jsonb_array_elements_text($2) ON CONFLICT DO NOTHING`,
      [url_id, JSON.stringify(before.tags ?? [])]
    )
    // An alias that another link took in the meantime stays there.
    await client.query(
      `INSERT INTO url_aliases (url_id, alias_code)
       SELECT $1::int, code FROM jsonb_array_elements_text($2) code
       WHERE NOT EXISTS (SELECT 1 FROM urls WHERE short_code = code)
         AND NOT EXISTS (SELECT 1 FROM bio_pages WHERE slug = code)
       ON CONFLICT DO NOTHING`,
      [url_id, JSON.stringify(before.aliases ?? [])]
    )
  }

  // ── Addresses that lead nowhere ────────────────────────────────────────────

  async recordMissing(code: string): Promise<void> {
    await this.pool.query(
      `INSERT INTO missing_codes (code, last_day)
       SELECT $1::text, (now() AT TIME ZONE 'UTC')::date
       WHERE (SELECT COUNT(*) FROM missing_codes) < ${MAX_MISSING}
          OR EXISTS (SELECT 1 FROM missing_codes WHERE code = $1::text)
       ON CONFLICT (code) DO UPDATE SET hits = missing_codes.hits + 1,
         last_day = EXCLUDED.last_day`,
      [code]
    )
  }

  /** Most wanted first, without the ones that a link has taken since then. */
  async listMissing(): Promise<
    { code: string; hits: number; last_day: string }[]
  > {
    const { rows } = await this.pool.query(
      `SELECT code, hits, last_day::text FROM missing_codes m
       WHERE NOT EXISTS (SELECT 1 FROM urls WHERE short_code = m.code)
         AND NOT EXISTS (SELECT 1 FROM url_aliases WHERE alias_code = m.code)
         AND NOT EXISTS (SELECT 1 FROM bio_pages WHERE slug = m.code)
       ORDER BY hits DESC, last_day DESC, code LIMIT 100`
    )
    return rows
  }

  async dismissMissing(code: string): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      "DELETE FROM missing_codes WHERE code = $1",
      [code]
    )
    return (rowCount ?? 0) > 0
  }

  /** One typo is noise after a week; everything else is old after a season. */
  async purge() {
    await this.pool.query(
      `DELETE FROM missing_codes WHERE last_day < current_date - 90
         OR (hits < 3 AND last_day < current_date - 7)`
    )
    await this.pool.query(
      "DELETE FROM link_changes WHERE changed_at < now() - interval '1 year'"
    )
  }
}

export const historyService = new HistoryService()
