import { nanoid } from "nanoid"
import type { Pool } from "pg"
import { keepAssets } from "./bio-assets"
import { getPool } from "./db"
import { type QrStyle, qrStyleSchema } from "./qr-config"
import type { FileRecord, Preset, QrCodeRecord } from "./schemas"
import { LinkEditError } from "./url-service"
import { bioLookSchema, type PresetKind, utmPresetSchema } from "./validations"

export const MAX_FILE_BYTES = 3 * 1024 * 1024
const MAX_FILES = 200

const PRESET_DATA = {
  utm: utmPresetSchema,
  qr: qrStyleSchema,
  look: bioLookSchema,
} as const

/** Part of an address: "Poster, main hall" becomes "poster-main-hall". */
export function placeKey(label: string): string {
  const key = label
    .normalize("NFD")
    .toLowerCase()
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z\d]+/g, "-")
    .slice(0, 34)
    .replace(/^-+|-+$/g, "")
  return key || "place"
}

/** Things that links and pages share: presets, documents and printed codes. */
export class LibraryService {
  private pool: Pool
  constructor(opts?: { pool?: Pool }) {
    this.pool = opts?.pool ?? getPool()
  }

  // ── Presets ────────────────────────────────────────────────────────────────

  async listPresets(): Promise<Preset[]> {
    const { rows } = await this.pool.query(
      "SELECT kind, name, data FROM presets ORDER BY kind, lower(name)"
    )
    return rows
  }

  async savePreset(kind: PresetKind, name: string, data: unknown) {
    const parsed = PRESET_DATA[kind].parse(data)
    await keepAssets(this.pool, [JSON.stringify(parsed)])
    await this.pool.query(
      `INSERT INTO presets (kind, name, data) VALUES ($1, $2, $3)
       ON CONFLICT (kind, name) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`,
      [kind, name, JSON.stringify(parsed)]
    )
  }

  async removePreset(kind: PresetKind, name: string): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      "DELETE FROM presets WHERE kind = $1 AND name = $2",
      [kind, name]
    )
    return (rowCount ?? 0) > 0
  }

  // ── Documents ──────────────────────────────────────────────────────────────

  async listFiles(): Promise<FileRecord[]> {
    const { rows } = await this.pool.query(
      `SELECT name, filename, octet_length(data) AS size, created_at,
         EXISTS (SELECT 1 FROM urls u WHERE strpos(concat_ws(' ', u.original_url,
             u.fallback_url, u.backup_url, u.targets::text, u.variants::text),
             '/files/' || f.name) > 0)
           OR EXISTS (SELECT 1 FROM bio_blocks b
             WHERE strpos(concat_ws(' ', b.direct_url, b.extra::text), '/files/' || f.name) > 0
           ) AS used
       FROM files f ORDER BY created_at DESC, name`
    )
    return rows.map((row) => ({ ...row, url: `/files/${row.name}` }))
  }

  /** Store a PDF and return its path. */
  async createFile(filename: string, data: Buffer): Promise<string> {
    // Only what the first bytes say counts, never the name.
    if (data.toString("latin1", 0, 5) !== "%PDF-")
      throw new LinkEditError("Only PDF files can be stored.")
    if (data.length > MAX_FILE_BYTES)
      throw new LinkEditError("The file is larger than 3 MB.")
    const name = `d-${nanoid()}.pdf`
    const { rowCount } = await this.pool.query(
      `INSERT INTO files (name, filename, data)
       SELECT $1, $2, $3 WHERE (SELECT COUNT(*) FROM files) < ${MAX_FILES}`,
      [name, filename.replace(/[\p{Cc}"\\/]/gu, "").slice(0, 140) || name, data]
    )
    if (!rowCount)
      throw new LinkEditError(
        `There are already ${MAX_FILES} files. Delete some first.`
      )
    return `/files/${name}`
  }

  async getFile(
    name: string
  ): Promise<{ filename: string; data: Buffer } | null> {
    const { rows } = await this.pool.query(
      "SELECT filename, data FROM files WHERE name = $1",
      [name]
    )
    return rows[0] ?? null
  }

  async removeFile(name: string): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      "DELETE FROM files WHERE name = $1",
      [name]
    )
    return (rowCount ?? 0) > 0
  }

  // ── QR codes, one for each place ───────────────────────────────────────────

  /** The printed codes of a link with their scans, or null without a link. */
  async listQrCodes(shortCode: string): Promise<QrCodeRecord[] | null> {
    const link = await this.findLink(shortCode)
    if (!link) return null
    const { rows } = await this.pool.query(
      `SELECT q.id, q.key, q.label, q.style, q.created_at,
         COALESCE(SUM(d.clicks_count), 0)::int AS scans,
         COALESCE(SUM(d.clicks_count) FILTER (
           WHERE d.bucket_date > (now() AT TIME ZONE 'UTC')::date - 30), 0)::int AS recent_scans
       FROM qr_codes q LEFT JOIN click_dimension_analytics d
         ON d.url_id = q.url_id AND d.alias_id = -1
           AND d.dimension = 'place' AND d.value = q.key
       WHERE q.url_id = $1 GROUP BY q.id ORDER BY q.id`,
      [link.id]
    )
    return rows.map((row) => ({
      ...row,
      style: row.style && qrStyleSchema.parse(row.style),
    }))
  }

  async addQrCode(
    shortCode: string,
    label: string,
    style: QrStyle | null = null
  ): Promise<QrCodeRecord | null> {
    const link = await this.findLink(shortCode)
    if (!link) return null
    const base = placeKey(label)
    if (style?.logo) await keepAssets(this.pool, [style.logo])
    for (let number = 1; number <= 50; number++) {
      const { rows } = await this.pool.query(
        `INSERT INTO qr_codes (url_id, key, label, style) VALUES ($1, $2, $3, $4)
         ON CONFLICT (url_id, key) DO NOTHING
         RETURNING id, key, label, style, created_at`,
        [
          link.id,
          number === 1 ? base : `${base}-${number}`,
          label,
          style && JSON.stringify(style),
        ]
      )
      if (rows[0]) return { ...rows[0], scans: 0, recent_scans: 0 }
    }
    throw new LinkEditError("There are too many codes with this name.")
  }

  async changeQrCode(
    id: number,
    label: string,
    style?: QrStyle | null
  ): Promise<boolean> {
    if (style?.logo) await keepAssets(this.pool, [style.logo])
    const { rowCount } = await this.pool.query(
      `UPDATE qr_codes SET label = $2, style = CASE WHEN $3 THEN $4::jsonb ELSE style END
       WHERE id = $1`,
      [id, label, style !== undefined, style ? JSON.stringify(style) : null]
    )
    return (rowCount ?? 0) > 0
  }

  async removeQrCode(id: number): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      "DELETE FROM qr_codes WHERE id = $1",
      [id]
    )
    return (rowCount ?? 0) > 0
  }

  private async findLink(shortCode: string): Promise<{ id: number } | null> {
    const { rows } = await this.pool.query(
      `SELECT id FROM urls WHERE short_code = $1
       UNION ALL SELECT url_id FROM url_aliases WHERE alias_code = $1 LIMIT 1`,
      [shortCode]
    )
    return rows[0] ?? null
  }
}

export const libraryService = new LibraryService()
