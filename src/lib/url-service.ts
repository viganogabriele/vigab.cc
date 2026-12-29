import { nanoid } from "nanoid"
import type { Pool, PoolClient } from "pg"
import { ZodError } from "zod"
import { beginAsActor } from "./actor"
import { keepAssets } from "./bio-assets"
import { lockFolders } from "./bio-folders"
import { LINK_ONLY, toBioError } from "./bio-service"
import { splitCode } from "./codes"
import { getPool } from "./db"
import { extraDomains } from "./domains"
import {
  BROKEN_AFTER,
  type LinkAccess,
  LinkWindowError,
  resolveLinkWindow,
} from "./link-access"
import type { LinkPreview } from "./link-pages"
import { hashPassword } from "./password"
import { checkPassword } from "./password-gate"
import {
  type GetUrlsQueryParams,
  type PaginatedUrlsResponse,
  URLRecord,
  URLRecords,
  type UrlRecord,
} from "./schemas"
import {
  type BulkEditInput,
  destinationSchema,
  type EditUrlInput,
  type LinkNotice,
  type LinkSettingsInput,
  type LinkTarget,
  type LinkVariant,
  newShortCodeValidator,
  type PatchUrlInput,
} from "./validations"

export interface ClickTarget {
  urlId: number
  aliasId: number | null
  originalUrl: string
  /** Absent on links without any restriction. */
  access?: LinkAccess
  /** Card for link preview crawlers, when the link has its own. */
  preview?: LinkPreview
  /** Other destinations for some visitors; see `chooseDestination`. */
  targets?: LinkTarget[]
  variants?: LinkVariant[]
  /** Page to show first, and the look of the password page. */
  notice?: LinkNotice
  /** Present only while the destination is broken. */
  backupUrl?: string
  /** Tell the destination which link brought the visitor. */
  trackConversions?: true
}

const TARGET_COLUMNS = `u.original_url, u.active_from, u.expires_at,
  u.fallback_url, u.max_clicks IS NOT NULL AS limited,
  u.password_hash IS NOT NULL AS protected,
  u.og_title, u.og_description, u.og_image, u.targets, u.variants, u.notice,
  CASE WHEN u.check_failures >= ${BROKEN_AFTER} THEN u.backup_url END AS backup,
  u.track_conversions`

/** Settings a link would lose, or force on another one, in a merge. */
const CUSTOMIZED = `(num_nonnulls(active_from, expires_at, max_clicks, password_hash,
    og_title, og_description, og_image, notice, backup_url, notes) > 0
  OR targets <> '[]' OR variants <> '[]' OR track_conversions
  OR EXISTS (SELECT 1 FROM qr_codes q WHERE q.url_id = urls.id))`

/** Joins `bio_blocks b` to its page `bp`. */
const BIO_BLOCKS = "bio_blocks b JOIN bio_pages bp ON bp.id = b.page_id"
/** Whether visitors see a block now; the same rules as `selectVisibleBlocks`. */
const BIO_VISIBLE = `(bp.is_published AND b.is_active
  AND (b.starts_at IS NULL OR b.starts_at <= now())
  AND (b.ends_at IS NULL OR now() < b.ends_at)
  AND NOT EXISTS (SELECT 1 FROM urls u WHERE u.id = b.url_id AND ${LINK_ONLY}
    AND (u.active_from > now() OR u.expires_at <= now())))`
const bioUses = (urlId: string) => `(
  SELECT COALESCE(json_agg(
    json_build_object('page', bp.slug, 'visible', ${BIO_VISIBLE})
    ORDER BY ${BIO_VISIBLE} DESC, bp.is_root DESC, b.position), '[]')
  FROM ${BIO_BLOCKS} WHERE b.url_id = ${urlId}) AS bio`

/** Attempts at drawing an unused generated code before giving up. */
const GENERATED_CODE_ATTEMPTS = 5

/** A link cannot be saved as asked. The message is written for the caller. */
export class LinkEditError extends Error {}

export class BioLinkMergeForbiddenError extends LinkEditError {
  constructor() {
    super("You need permission to edit Bio blocks to merge this short link.")
  }
}

/**
 * The message to show when saving a link failed because of what was asked, or
 * null when the failure is ours. Never show the message of any other error: it
 * can come from the database or its driver.
 */
export function expectedLinkError(error: unknown): string | null {
  if (error instanceof ZodError) return error.issues[0].message
  if (error instanceof LinkEditError || error instanceof LinkWindowError)
    return error.message
  // unique_violation: another request took the code after we checked it.
  if ((error as { code?: unknown } | null)?.code === "23505")
    return "That code has just been taken. Choose another one."
  return null
}

/** Codes for a domain we do not serve would never open. */
function assertKnownDomain(code: string) {
  const { host } = splitCode(code)
  if (host && !extraDomains().includes(host))
    throw new LinkEditError(
      `${host} is not one of the domains of this installation. Add it to EXTRA_DOMAINS first.`
    )
}

export class UrlService {
  private pool: Pool
  private generateCode: () => string

  constructor(opts?: { pool?: Pool; generateCode?: () => string }) {
    this.pool = opts?.pool ?? getPool()
    this.generateCode = opts?.generateCode ?? (() => nanoid(8))
  }

  /** Clicks of all links, for a bio block that publishes them. */
  async totalBioClicks() {
    const { rows } = await this.pool.query(
      "SELECT COALESCE(SUM(click_count),0) AS total FROM urls"
    )
    return Number(rows[0].total)
  }

  async createShortUrl(
    originalUrl: string,
    customShortCode?: string,
    aliases?: string[],
    tags?: string[],
    allowBioLinkMerge = false,
    settings: LinkSettingsInput = {}
  ): Promise<UrlRecord> {
    destinationSchema.parse(originalUrl)
    let shortCode: string
    if (customShortCode) {
      shortCode = newShortCodeValidator.parse(customShortCode)
      assertKnownDomain(shortCode)
      if (await this.codeExists(shortCode)) {
        throw new LinkEditError(
          "Short code already exists. Please choose a different one."
        )
      }
    } else {
      shortCode = await this.drawUnusedCode()
    }
    const row = {
      original_url: originalUrl,
      short_code: shortCode,
      is_custom: Boolean(customShortCode),
      ...(await this.settingColumns(settings)),
    }
    await keepAssets(this.pool, [settings.og_image, settings.notice?.image])
    // Column names come from this file only, never from the request.
    const names = Object.keys(row)
    const sql = `INSERT INTO urls (${names.join(", ")})
       VALUES (${names.map((_, i) => `$${i + 1}`).join(", ")}) RETURNING *`
    const params = Object.values(row)
    if (!aliases?.length && !tags?.length) {
      const result = await this.pool.query(sql, params)
      return this.parseRow({ ...result.rows[0], tags: [], aliases: [] })
    }
    const client = await this.pool.connect()
    try {
      await beginAsActor(client)
      const {
        rows: [row],
      } = await client.query(sql, params)
      if (allowBioLinkMerge) await this.lockBioPages(client, aliases)
      for (const alias of aliases ?? []) {
        await this.insertAlias(client, row.id, alias, allowBioLinkMerge)
      }
      if (tags?.length) {
        await client.query(
          "INSERT INTO url_tags (url_id, tag_name) SELECT $1, unnest($2::text[]) ON CONFLICT DO NOTHING",
          [row.id, tags.map((tag) => tag.trim())]
        )
      }
      const created = await this.loadRecordById(client, row.id)
      await client.query("COMMIT")
      return created
    } catch (error) {
      await client.query("ROLLBACK")
      throw error
    } finally {
      client.release()
    }
  }

  /** Draw generated codes until one is free in both urls and url_aliases. */
  private async drawUnusedCode(): Promise<string> {
    for (let attempt = 0; attempt < GENERATED_CODE_ATTEMPTS; attempt++) {
      const code = this.generateCode()
      if (!(await this.codeExists(code))) return code
    }
    throw new LinkEditError(
      "Could not generate a unique short code. Please retry."
    )
  }

  /** Existence check across primary codes, aliases and bio page addresses. */
  async codeExists(code: string): Promise<boolean> {
    const result = await this.pool.query(
      `SELECT 1 FROM urls WHERE short_code = $1
       UNION ALL
       SELECT 1 FROM url_aliases WHERE alias_code = $1
       UNION ALL
       SELECT 1 FROM bio_pages WHERE slug = $1
       LIMIT 1`,
      [code]
    )
    return result.rows.length > 0
  }

  /** Looks up a URL by its primary short_code OR an alias code */
  async getUrlByShortCode(shortCode: string): Promise<UrlRecord | null> {
    const result = await this.pool.query(
      `WITH matched AS (
         SELECT u.* FROM urls u WHERE u.short_code = $1
         UNION ALL
         SELECT u.* FROM url_aliases a
         INNER JOIN urls u ON u.id = a.url_id
         WHERE a.alias_code = $1
         LIMIT 1
       )
       SELECT m.*, t.tags, a.aliases, ${bioUses("m.id")}
       FROM matched m
       LEFT JOIN (
         SELECT url_id, array_agg(tag_name ORDER BY tag_name) AS tags
         FROM url_tags
         WHERE url_id IN (SELECT id FROM matched)
         GROUP BY url_id
       ) t ON t.url_id = m.id
       LEFT JOIN (
         SELECT url_id, array_agg(alias_code ORDER BY created_at) AS aliases
         FROM url_aliases
         WHERE url_id IN (SELECT id FROM matched)
         GROUP BY url_id
       ) a ON a.url_id = m.id`,
      [shortCode]
    )
    if (!result.rows[0]) return null
    return this.parseRow(result.rows[0])
  }

  /**
   * Resolve a code to what a redirect needs: the destination plus the ids used
   * for analytics. `aliasId` is null when the code is the primary short_code.
   *
   * Uses `UNION ALL ... LIMIT 1` so Postgres hits the unique index on
   * `urls(short_code)` directly and skips `url_aliases` on primary-code hits,
   * or falls back to the unique index on `url_aliases(alias_code)` + PK join.
   */
  async resolveClickTarget(code: string): Promise<ClickTarget | null> {
    const result = await this.pool.query(
      `SELECT u.id AS url_id, NULL::integer AS alias_id, ${TARGET_COLUMNS}
       FROM urls u
       WHERE u.short_code = $1
       UNION ALL
       SELECT u.id AS url_id, a.id AS alias_id, ${TARGET_COLUMNS}
       FROM url_aliases a
       INNER JOIN urls u ON u.id = a.url_id
       WHERE a.alias_code = $1
       LIMIT 1`,
      [code]
    )
    const row = result.rows[0]
    if (!row) return null
    return {
      urlId: Number(row.url_id),
      aliasId: row.alias_id == null ? null : Number(row.alias_id),
      originalUrl: row.original_url,
      ...((row.active_from ||
        row.expires_at ||
        row.limited ||
        row.protected) && {
        access: {
          activeFrom: row.active_from?.toISOString() ?? null,
          expiresAt: row.expires_at?.toISOString() ?? null,
          fallbackUrl: row.fallback_url,
          limited: row.limited,
          protected: row.protected,
        },
      }),
      ...((row.og_title || row.og_description || row.og_image) && {
        preview: {
          title: row.og_title,
          description: row.og_description,
          image: row.og_image,
        },
      }),
      ...(row.targets.length > 0 && { targets: row.targets }),
      ...(row.variants.length > 0 && { variants: row.variants }),
      ...(row.notice && { notice: row.notice }),
      ...(row.backup && { backupUrl: row.backup }),
      ...(row.track_conversions && { trackConversions: true }),
    }
  }

  /**
   * Take one click from a limited link. The check and the increment are one
   * statement, so concurrent visitors can never get more clicks than allowed.
   */
  async consumeLimitedClick(urlId: number): Promise<boolean> {
    const result = await this.pool.query(
      `UPDATE urls SET limited_clicks = limited_clicks + 1
       WHERE id = $1 AND (max_clicks IS NULL OR limited_clicks < max_clicks)
       RETURNING id`,
      [urlId]
    )
    return result.rows.length > 0
  }

  checkPassword(urlId: number, password: string, visitor: string) {
    return checkPassword(this.pool, "link", urlId, password, visitor)
  }

  async getAllUrls(
    options: Partial<GetUrlsQueryParams>
  ): Promise<PaginatedUrlsResponse> {
    const {
      page = 1,
      limit = 10,
      search,
      sortBy = "created_at",
      customOnly = false,
      sortOrder = "desc",
      tag,
      brokenOnly = false,
    } = options

    const sb = [
      "created_at",
      "updated_at",
      "click_count",
      "short_code",
    ].includes(sortBy)
      ? sortBy
      : "created_at"

    const dir = sortOrder === "asc" ? "ASC" : "DESC"
    const offset = (page - 1) * limit

    // Build dynamic WHERE clauses so Postgres can use indexes (idx_created_at,
    // idx_is_starred, idx_url_tags_tag_name) instead of generic `($1 OR ...)`
    // predicates.
    const conditions: string[] = []
    const filterParams: unknown[] = []

    if (search) {
      // "_" is common in short codes, so LIKE wildcards must match literally.
      filterParams.push(`%${search.replace(/[\\%_]/g, "\\$&")}%`)
      const idx = filterParams.length
      conditions.push(
        `(u.original_url ILIKE $${idx} OR u.short_code ILIKE $${idx}
          OR u.notes ILIKE $${idx} OR u.project ILIKE $${idx}
          OR u.id IN (SELECT url_id FROM url_aliases WHERE alias_code ILIKE $${idx}))`
      )
    }
    if (customOnly) {
      conditions.push("u.is_starred = TRUE")
    }
    if (options.bio) {
      const used = (rule = "TRUE") =>
        `EXISTS (SELECT 1 FROM ${BIO_BLOCKS} WHERE b.url_id = u.id AND ${rule})`
      const filters = {
        included: used(),
        excluded: `NOT ${used()}`,
        visible: used(BIO_VISIBLE),
        // Used, but nowhere that a visitor can see.
        hidden: `(${used()} AND NOT ${used(BIO_VISIBLE)})`,
      }
      conditions.push(filters[options.bio])
    }
    if (brokenOnly) {
      conditions.push(`u.check_failures >= ${BROKEN_AFTER}`)
    }
    if (options.archived !== "included") {
      conditions.push(
        `u.archived_at IS ${options.archived === "only" ? "NOT " : ""}NULL`
      )
    }
    if (options.project !== undefined) {
      filterParams.push(options.project)
      conditions.push(`u.project = $${filterParams.length}`)
    }
    if (tag !== undefined) {
      filterParams.push(tag)
      const idx = filterParams.length
      conditions.push(
        `u.id IN (SELECT url_id FROM url_tags WHERE tag_name = $${idx})`
      )
    }

    const whereClause =
      conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : ""
    const limitIdx = filterParams.length + 1
    const offsetIdx = filterParams.length + 2
    const pageParams = [...filterParams, limit, offset]

    // Fetch the page (with tags/aliases aggregated only for page IDs) and the
    // total count in parallel to preserve index-driven LIMIT scans.
    const [data, counts] = await Promise.all([
      this.pool.query(
        `WITH page AS (
           SELECT u.*
           FROM urls u
           ${whereClause}
           ORDER BY u.${sb} ${dir}, u.id ${dir}
           LIMIT $${limitIdx} OFFSET $${offsetIdx}
         )
         SELECT p.*, t.tags, a.aliases, ${bioUses("p.id")}
         FROM page p
         LEFT JOIN (
           SELECT url_id, array_agg(tag_name ORDER BY tag_name) AS tags
           FROM url_tags
           WHERE url_id IN (SELECT id FROM page)
           GROUP BY url_id
         ) t ON t.url_id = p.id
         LEFT JOIN (
           SELECT url_id, array_agg(alias_code ORDER BY created_at) AS aliases
           FROM url_aliases
           WHERE url_id IN (SELECT id FROM page)
           GROUP BY url_id
         ) a ON a.url_id = p.id
         ORDER BY p.${sb} ${dir}, p.id ${dir}`,
        pageParams
      ),
      this.pool.query(
        `SELECT COUNT(*)::int AS count FROM urls u ${whereClause}`,
        filterParams
      ),
    ])

    const total = Number(counts.rows[0]?.count ?? 0)
    const urls = URLRecords.parse(data.rows.map((r) => this.normaliseRow(r)))

    return {
      urls,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    }
  }

  async getLinksForExport(): Promise<UrlRecord[]> {
    const { rows } = await this.pool.query(
      `SELECT u.*,
         ARRAY(SELECT tag_name FROM url_tags WHERE url_id=u.id ORDER BY tag_name) AS tags,
         ARRAY(SELECT alias_code FROM url_aliases WHERE url_id=u.id ORDER BY created_at,id) AS aliases
       FROM urls u ORDER BY u.created_at, u.id`
    )
    return rows.map((row) => this.parseRow(row))
  }

  async updateUrl(
    shortCode: string,
    originalUrl: string
  ): Promise<UrlRecord | null> {
    destinationSchema.parse(originalUrl)
    return this.updateAndLoad(
      `UPDATE urls
       SET original_url = $1, updated_at = CURRENT_TIMESTAMP,
         -- A new destination has not been checked yet.
         checked_at = CASE WHEN original_url = $1 THEN checked_at END,
         check_status = CASE WHEN original_url = $1 THEN check_status END,
         check_error = CASE WHEN original_url = $1 THEN check_error END,
         check_failures = CASE WHEN original_url = $1 THEN check_failures ELSE 0 END
       WHERE short_code = $2
       RETURNING id`,
      [originalUrl, shortCode]
    )
  }

  /** Update the star and the settings that are present in `patch`. */
  async patchUrl(
    shortCode: string,
    patch: PatchUrlInput
  ): Promise<UrlRecord | null> {
    const { is_starred, ...settings } = patch
    const client = await this.pool.connect()
    try {
      await beginAsActor(client)
      const {
        rows: [current],
      } = await client.query(
        "SELECT * FROM urls WHERE short_code = $1 FOR UPDATE",
        [shortCode]
      )
      if (!current) {
        await client.query("ROLLBACK")
        return null
      }
      await keepAssets(client, [settings.og_image, settings.notice?.image])
      const changes = {
        ...(is_starred !== undefined && { is_starred }),
        ...(await this.settingColumns(settings, current)),
      }
      const names = Object.keys(changes)
      if (names.length)
        await client.query(
          `UPDATE urls SET ${names.map((name, i) => `${name} = $${i + 2}`).join(", ")},
             updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
          [current.id, ...Object.values(changes)]
        )
      const record = await this.loadRecordById(client, current.id)
      await client.query("COMMIT")
      return record
    } catch (e) {
      await client.query("ROLLBACK")
      throw e
    } finally {
      client.release()
    }
  }

  /**
   * Delete a URL by primary short_code and return every affected code
   * (`[shortCode, ...aliases]`) for cache invalidation, or `null` if not found.
   */
  async deleteUrlWithCodes(shortCode: string): Promise<string[] | null> {
    const client = await this.pool.connect()
    try {
      await beginAsActor(client)
      const urlRes = await client.query(
        "SELECT id FROM urls WHERE short_code = $1 FOR UPDATE",
        [shortCode]
      )
      if (!urlRes.rows[0]) {
        await client.query("ROLLBACK")
        return null
      }
      const urlId: number = urlRes.rows[0].id
      const aliasRes = await client.query(
        "SELECT alias_code FROM url_aliases WHERE url_id = $1",
        [urlId]
      )
      await client.query("DELETE FROM urls WHERE id = $1", [urlId])
      await client.query("COMMIT")
      return [
        shortCode,
        ...aliasRes.rows.map((r: { alias_code: string }) => r.alias_code),
      ]
    } catch (e) {
      await client.query("ROLLBACK")
      throw toBioError(e, "deleteUrl")
    } finally {
      client.release()
    }
  }

  async deleteUrl(shortCode: string): Promise<boolean> {
    return (await this.deleteUrlWithCodes(shortCode)) !== null
  }

  /**
   * PK-based click counter increment using the already-resolved target from
   * `resolveClickTarget`. It counts only if `code` still maps to that target
   * (same URL, same primary/alias role); otherwise nothing is written and it
   * returns false, so callers can re-resolve after a rename, promotion or
   * merge instead of crediting the wrong route.
   */
  async incrementClickCountByTarget(
    code: string,
    target: Pick<ClickTarget, "urlId" | "aliasId">
  ): Promise<boolean> {
    if (target.aliasId === null) {
      const result = await this.pool.query(
        `UPDATE urls
         SET click_count = click_count + 1, last_clicked_at = CURRENT_TIMESTAMP
         WHERE id = $1 AND short_code = $2`,
        [target.urlId, code]
      )
      return (result.rowCount ?? 0) > 0
    }

    // Lock the link before its alias, like every write that changes both;
    // the opposite order can deadlock with a promotion, merge or delete.
    const result = await this.pool.query(
      `WITH link AS (SELECT id FROM urls WHERE id = $1 FOR UPDATE),
       alias_hit AS (
         UPDATE url_aliases
         SET click_count = click_count + 1, last_clicked_at = CURRENT_TIMESTAMP
         WHERE id = $2 AND url_id = (SELECT id FROM link) AND alias_code = $3
         RETURNING url_id
       )
       UPDATE urls SET click_count = click_count + 1, last_clicked_at = CURRENT_TIMESTAMP
       WHERE id IN (SELECT url_id FROM alias_hit)`,
      [target.urlId, target.aliasId, code]
    )
    return (result.rowCount ?? 0) > 0
  }

  /**
   * Count a click on `code`, re-resolving it once if the captured target is
   * stale. Returns the target that was credited, or null if the code is gone.
   */
  async countClick(
    code: string,
    target: ClickTarget | null
  ): Promise<ClickTarget | null> {
    if (target && (await this.incrementClickCountByTarget(code, target))) {
      return target
    }
    const fresh = await this.resolveClickTarget(code)
    if (fresh && (await this.incrementClickCountByTarget(code, fresh))) {
      return fresh
    }
    return null
  }

  async incrementClickCount(shortCode: string): Promise<void> {
    await this.countClick(shortCode, null)
  }

  /** Returns all distinct tag names in use, sorted */
  async getAllTags(): Promise<string[]> {
    const result = await this.pool.query(
      "SELECT DISTINCT tag_name FROM url_tags ORDER BY tag_name"
    )
    return result.rows.map((r: { tag_name: string }) => r.tag_name)
  }

  // ── Library ────────────────────────────────────────────────────────────────

  /** Names of the projects in use, with how many links and pages they hold. */
  async getProjects(): Promise<
    { name: string; links: number; archived: number; pages: number }[]
  > {
    const { rows } = await this.pool.query(
      `SELECT project AS name,
         COUNT(*) FILTER (WHERE is_link AND NOT archived)::int AS links,
         COUNT(*) FILTER (WHERE is_link AND archived)::int AS archived,
         COUNT(*) FILTER (WHERE NOT is_link)::int AS pages
       FROM (
         SELECT project, TRUE AS is_link, archived_at IS NOT NULL AS archived FROM urls
         UNION ALL SELECT project, FALSE, FALSE FROM bio_pages
         -- Neither a link nor a page: folders that are still empty
         UNION ALL SELECT name, NULL, FALSE FROM bio_folders
       ) used WHERE project IS NOT NULL GROUP BY project ORDER BY lower(project)`
    )
    return rows
  }

  /**
   * Rename a project, merge it into another one, or empty it with `null`.
   * Without `merge` a name that is in use changes nothing.
   */
  async renameProject(
    from: string,
    to: string | null,
    merge = true,
    allowBio = true
  ): Promise<boolean | "taken" | "forbidden"> {
    const client = await this.pool.connect()
    try {
      await beginAsActor(client)
      await lockFolders(client)
      if (!allowBio) {
        const { rows: bio } = await client.query(
          `SELECT 1 FROM bio_pages WHERE project = $1 OR ($2::text IS NOT NULL AND project = $2)
           UNION ALL SELECT 1 FROM bio_folders WHERE name = $1 OR ($2::text IS NOT NULL AND name = $2)
           LIMIT 1`,
          [from, to]
        )
        if (bio.length) {
          await client.query("ROLLBACK")
          return "forbidden"
        }
      }
      if (!merge && to !== from) {
        const { rows } = await client.query(
          `SELECT 1 FROM urls WHERE project = $1
           UNION ALL SELECT 1 FROM bio_pages WHERE project = $1
           UNION ALL SELECT 1 FROM bio_folders WHERE name = $1 LIMIT 1`,
          [to]
        )
        if (rows.length) {
          await client.query("ROLLBACK")
          return "taken"
        }
      }
      const links = await client.query(
        "UPDATE urls SET project = $2 WHERE project = $1",
        [from, to]
      )
      const pages = await client.query(
        "UPDATE bio_pages SET project = $2 WHERE project = $1",
        [from, to]
      )
      const renamed = await client.query(
        `UPDATE bio_folders SET name = $2 WHERE name = $1 AND $2::text IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM bio_folders WHERE name = $2 AND name <> $1)`,
        [from, to]
      )
      // Still there only when it goes away or into another one.
      const folders = await client.query(
        "DELETE FROM bio_folders WHERE name = $1 AND $1 IS DISTINCT FROM $2::text",
        [from, to]
      )
      await client.query("COMMIT")
      return (
        (links.rowCount ?? 0) +
          (pages.rowCount ?? 0) +
          (renamed.rowCount ?? 0) +
          (folders.rowCount ?? 0) >
        0
      )
    } catch (error) {
      await client.query("ROLLBACK")
      throw error
    } finally {
      client.release()
    }
  }

  /**
   * Links that already lead to this address, so nobody makes a second one by
   * mistake. A final slash, "www." and the protocol make no difference.
   */
  async findDuplicates(url: string, limit = 5): Promise<UrlRecord[]> {
    const same = (value: string) =>
      `regexp_replace(regexp_replace(${value}, '^https?://(www\\.)?', '', 'i'), '/+$', '')`
    const { rows } = await this.pool.query(
      `WITH matched AS (
         SELECT u.*,
           ROW_NUMBER() OVER (ORDER BY u.archived_at IS NOT NULL, u.click_count DESC, u.id) AS ord
         FROM urls u
         WHERE ${same("u.original_url")} = ${same("$1::text")}
         ORDER BY u.archived_at IS NOT NULL, u.click_count DESC, u.id
         LIMIT $2
       )
       SELECT m.*,
         ARRAY(SELECT tag_name FROM url_tags WHERE url_id = m.id ORDER BY tag_name) AS tags,
         ARRAY(SELECT alias_code FROM url_aliases WHERE url_id = m.id ORDER BY created_at, id) AS aliases,
         ${bioUses("m.id")}
       FROM matched m
       ORDER BY m.ord`,
      [url, limit]
    )
    return rows.map((row) => this.parseRow(row))
  }

  /**
   * One change to many links, all or nothing. Returns the codes whose cached
   * target may have changed.
   */
  async bulkEdit(input: BulkEditInput): Promise<{
    changed: number
    affectedCodes: string[]
    deletedCodes: string[]
  }> {
    const client = await this.pool.connect()
    try {
      await beginAsActor(client)
      const { rows: links } = await client.query<{
        id: number
        short_code: string
        original_url: string
        targets: LinkTarget[]
        variants: LinkVariant[]
        fallback_url: string | null
        backup_url: string | null
      }>(
        "SELECT * FROM urls WHERE short_code = ANY($1::text[]) ORDER BY id FOR UPDATE",
        [input.codes]
      )
      if (!links.length) {
        await client.query("ROLLBACK")
        return { changed: 0, affectedCodes: [], deletedCodes: [] }
      }
      const ids = links.map(({ id }) => id)
      const { rows: codes } = await client.query<{ code: string }>(
        `SELECT short_code AS code FROM urls WHERE id = ANY($1::int[])
         UNION ALL SELECT alias_code FROM url_aliases WHERE url_id = ANY($1::int[])`,
        [ids]
      )
      const changed = new Set<number>()
      const touch = (rows: { id: number }[]) => {
        for (const { id } of rows) changed.add(id)
      }

      if (input.remove) {
        await client.query("DELETE FROM urls WHERE id = ANY($1::int[])", [ids])
        await client.query("COMMIT")
        return {
          changed: ids.length,
          affectedCodes: codes.map(({ code }) => code),
          deletedCodes: links.map(({ short_code }) => short_code),
        }
      }
      if (input.removeTags?.length)
        touch(
          (
            await client.query(
              `DELETE FROM url_tags WHERE url_id = ANY($1::int[])
                 AND tag_name = ANY($2::text[]) RETURNING url_id AS id`,
              [ids, input.removeTags]
            )
          ).rows
        )
      if (input.addTags?.length)
        touch(
          (
            await client.query(
              `INSERT INTO url_tags (url_id, tag_name)
               SELECT id, tag FROM unnest($1::int[]) id, unnest($2::text[]) tag
               ON CONFLICT DO NOTHING RETURNING url_id AS id`,
              [ids, input.addTags]
            )
          ).rows
        )
      if (input.project !== undefined)
        touch(
          (
            await client.query(
              `UPDATE urls SET project = $2
               WHERE id = ANY($1::int[]) AND project IS DISTINCT FROM $2 RETURNING id`,
              [ids, input.project]
            )
          ).rows
        )
      if (input.archived !== undefined)
        touch(
          (
            await client.query(
              `UPDATE urls SET archived_at = CASE WHEN $2 THEN now() END
               WHERE id = ANY($1::int[]) AND (archived_at IS NOT NULL) <> $2 RETURNING id`,
              [ids, input.archived]
            )
          ).rows
        )
      if (input.replace) {
        const { from, to } = input.replace
        const swap = <T extends string | null>(url: T) =>
          url?.includes(from)
            ? destinationSchema.parse(url.replaceAll(from, to))
            : url
        for (const link of links) {
          const next = {
            original_url: swap(link.original_url),
            targets: link.targets.map((t) => ({ ...t, url: swap(t.url) })),
            variants: link.variants.map((v) => ({ ...v, url: swap(v.url) })),
            fallback_url: swap(link.fallback_url),
            backup_url: swap(link.backup_url),
          }
          const was = [link.original_url, link.targets, link.variants]
          const now = [next.original_url, next.targets, next.variants]
          if (
            JSON.stringify([was, link.fallback_url, link.backup_url]) ===
            JSON.stringify([now, next.fallback_url, next.backup_url])
          )
            continue
          await client.query(
            `UPDATE urls SET original_url = $2, targets = $3, variants = $4,
               fallback_url = $5, backup_url = $6,
               checked_at = CASE WHEN original_url = $2 THEN checked_at END,
               check_status = CASE WHEN original_url = $2 THEN check_status END,
               check_error = CASE WHEN original_url = $2 THEN check_error END,
               check_failures = CASE WHEN original_url = $2 THEN check_failures ELSE 0 END
             WHERE id = $1`,
            [
              link.id,
              next.original_url,
              JSON.stringify(next.targets),
              JSON.stringify(next.variants),
              next.fallback_url,
              next.backup_url,
            ]
          )
          changed.add(link.id)
        }
      }
      if (changed.size > 0) {
        await client.query(
          "UPDATE urls SET updated_at = CURRENT_TIMESTAMP WHERE id = ANY($1::int[])",
          [[...changed]]
        )
      }
      await client.query("COMMIT")
      return {
        changed: changed.size,
        affectedCodes: codes.map(({ code }) => code),
        deletedCodes: [],
      }
    } catch (error) {
      await client.query("ROLLBACK")
      const { code } = error as { code?: string }
      // foreign_key_violation or restrict_violation
      throw code === "23503" || code === "23001"
        ? new LinkEditError(
            "A bio page uses one of these links. Remove it from the page first."
          )
        : error
    } finally {
      client.release()
    }
  }

  // ── Tag methods ────────────────────────────────────────────────────────────

  async addTag(urlId: number, tagName: string): Promise<void> {
    await this.changeAndTouch(
      "INSERT INTO url_tags (url_id, tag_name) SELECT id, $2 FROM link ON CONFLICT DO NOTHING",
      [urlId, tagName.trim()]
    )
  }

  async removeTag(urlId: number, tagName: string): Promise<boolean> {
    return this.changeAndTouch(
      "DELETE FROM url_tags WHERE url_id = (SELECT id FROM link) AND tag_name = $2",
      [urlId, tagName]
    )
  }

  async getTagsForUrl(urlId: number): Promise<string[]> {
    const result = await this.pool.query(
      "SELECT tag_name FROM url_tags WHERE url_id = $1 ORDER BY tag_name",
      [urlId]
    )
    return result.rows.map((r: { tag_name: string }) => r.tag_name)
  }

  // ── Alias methods ──────────────────────────────────────────────────────────

  /**
   * Add an alias to a URL (merging an existing same-destination primary URL if
   * applicable). Returns every short code / alias whose cached target changed
   * so callers can invalidate them precisely.
   */
  async addAlias(
    urlId: number,
    aliasCode: string,
    allowBioLinkMerge = false
  ): Promise<string[]> {
    const client = await this.pool.connect()
    try {
      await beginAsActor(client)
      if (allowBioLinkMerge) await this.lockBioPages(client, [aliasCode])
      const affectedCodes = await this.insertAlias(
        client,
        urlId,
        aliasCode,
        allowBioLinkMerge
      )
      await client.query(
        "UPDATE urls SET updated_at = CURRENT_TIMESTAMP WHERE id = $1",
        [urlId]
      )
      await client.query("COMMIT")
      return affectedCodes
    } catch (e) {
      await client.query("ROLLBACK")
      throw e
    } finally {
      client.release()
    }
  }

  /**
   * Lock the bio pages that merging these links changes. This goes before any
   * existing link is locked, because saving a bio page takes its locks in the
   * same order: the other way round, the two could wait for each other.
   */
  private async lockBioPages(client: PoolClient, codes: string[] = []) {
    if (!codes.length) return
    await client.query(
      `SELECT 1 FROM bio_pages WHERE id IN (
         SELECT b.page_id FROM bio_blocks b JOIN urls u ON u.id = b.url_id
         WHERE u.short_code = ANY($1::text[]))
       ORDER BY id FOR UPDATE`,
      [codes]
    )
  }

  private async insertAlias(
    client: PoolClient,
    urlId: number,
    aliasCode: string,
    allowBioLinkMerge: boolean
  ) {
    newShortCodeValidator.parse(aliasCode)
    assertKnownDomain(aliasCode)
    await this.assertNotBioPage(client, aliasCode)
    const affectedCodes = [aliasCode]
    // Lock both rows in deterministic id order in a single statement to prevent
    // ABBA deadlocks on concurrent reciprocal merges.
    const { rows: locked } = await client.query<{
      id: number
      short_code: string
      original_url: string
      click_count: number
      last_clicked_at: Date | null
      customized: boolean
    }>(
      `SELECT id, short_code, original_url, click_count, last_clicked_at,
         ${CUSTOMIZED} AS customized
       FROM urls WHERE id = $1 OR short_code = $2
       ORDER BY id FOR UPDATE`,
      [urlId, aliasCode]
    )
    const currentRow = locked.find((row) => row.id === urlId)
    const oldUrlRow = locked.find((row) => row.short_code === aliasCode)

    if (oldUrlRow?.id === urlId)
      throw new LinkEditError("Alias cannot match the primary code.")
    if (oldUrlRow) {
      // aliasCode exists as a primary short_code — verify destinations match
      if (currentRow?.original_url !== oldUrlRow.original_url) {
        throw new LinkEditError(
          `"${aliasCode}" is already used as a short code pointing to a different URL.`
        )
      }

      // Merging would silently open a link that is protected or offline, or
      // lose its own destinations, QR codes and card.
      if (oldUrlRow.customized)
        throw new LinkEditError(
          `"${aliasCode}" has its own expiry, password, notes, preview, QR codes, destination rules or other settings. Remove them before merging it.`
        )

      const oldUrlId: number = oldUrlRow.id
      if (!allowBioLinkMerge) {
        const linked = await client.query(
          "SELECT 1 FROM bio_blocks WHERE url_id = $1 LIMIT 1",
          [oldUrlId]
        )
        if (linked.rows.length) throw new BioLinkMergeForbiddenError()
      }
      const oldClickCount: number = oldUrlRow.click_count
      const oldLastClickedAt: Date | null = oldUrlRow.last_clicked_at

      // Guard against duplicate alias entry
      const inAliases = await client.query(
        "SELECT 1 FROM url_aliases WHERE alias_code = $1",
        [aliasCode]
      )
      if (inAliases.rows.length > 0)
        throw new LinkEditError(`Alias "${aliasCode}" already exists.`)

      // Compute direct clicks for the old primary code:
      // total clicks minus clicks already attributed to its aliases
      const aliasSumRes = await client.query(
        "SELECT COALESCE(SUM(click_count), 0) AS total FROM url_aliases WHERE url_id = $1",
        [oldUrlId]
      )
      const directClicks = Math.max(
        0,
        oldClickCount - Number(aliasSumRes.rows[0].total)
      )

      // Re-parent old URL's aliases to current URL and collect their codes
      // so cached redirect targets (whose urlId changed) are invalidated.
      const reparentedRes = await client.query(
        "UPDATE url_aliases SET url_id = $1 WHERE url_id = $2 RETURNING alias_code",
        [urlId, oldUrlId]
      )
      for (const row of reparentedRes.rows as { alias_code: string }[]) {
        affectedCodes.push(row.alias_code)
      }

      // Transfer tags (ignore duplicates)
      await client.query(
        `INSERT INTO url_tags (url_id, tag_name)
           SELECT $1::integer, tag_name FROM url_tags WHERE url_id = $2
           ON CONFLICT DO NOTHING`,
        [urlId, oldUrlId]
      )

      // Merge click count and keep the more recent last_clicked_at
      const currentLastClickedAt: Date | null =
        currentRow?.last_clicked_at ?? null
      const mergedLastClickedAt =
        currentLastClickedAt && oldLastClickedAt
          ? new Date(
              Math.max(
                new Date(currentLastClickedAt).getTime(),
                new Date(oldLastClickedAt).getTime()
              )
            )
          : (currentLastClickedAt ?? oldLastClickedAt)

      await client.query(
        `UPDATE urls
           SET click_count = click_count + $1,
               last_clicked_at = $2
           WHERE id = $3`,
        [oldClickCount, mergedLastClickedAt, urlId]
      )

      // Insert the alias seeded with the direct click history of the old
      // primary code. url_aliases and urls are separate namespaces, so this
      // can run before the old row is deleted; its id is needed below.
      const newAliasRes = await client.query(
        "INSERT INTO url_aliases (url_id, alias_code, click_count, last_clicked_at) VALUES ($1, $2, $3, $4) RETURNING id",
        [urlId, aliasCode, directClicks, oldLastClickedAt]
      )
      const newAliasId: number = newAliasRes.rows[0].id

      // Move the absorbed URL's analytics before its row cascades away. Its
      // primary scope (0) becomes the new alias; re-parented aliases keep
      // their ids; link-wide rows (and any other sentinel scope) add up with
      // the target's. Unique counts are summed, so a visitor seen on both
      // links on the same day counts twice in the link-wide scope.
      await this.moveAnalytics(client, oldUrlId, urlId, newAliasId)

      if (allowBioLinkMerge) {
        const moved = await client.query(
          "UPDATE bio_blocks SET url_id = $1, updated_at = CURRENT_TIMESTAMP WHERE url_id = $2 RETURNING page_id",
          [urlId, oldUrlId]
        )
        // The revision of the page: an editor still holding the old link must
        // be told to reload instead of saving it.
        await client.query(
          "UPDATE bio_pages SET updated_at = clock_timestamp() WHERE id = ANY($1::int[])",
          [moved.rows.map((block) => block.page_id)]
        )
      }

      // Delete the old URL row (url_tags and leftover analytics cascade)
      await client.query("DELETE FROM urls WHERE id = $1", [oldUrlId])
    } else {
      // Normal alias creation — aliasCode not in use as a primary short_code
      const inAliases = await client.query(
        "SELECT 1 FROM url_aliases WHERE alias_code = $1",
        [aliasCode]
      )
      if (inAliases.rows.length > 0)
        throw new LinkEditError(`Alias "${aliasCode}" already exists.`)

      await client.query(
        "INSERT INTO url_aliases (url_id, alias_code) VALUES ($1, $2)",
        [urlId, aliasCode]
      )
    }

    return affectedCodes
  }

  /**
   * Re-home every aggregate analytics row of `fromUrlId` onto `toUrlId`,
   * mapping the primary scope (0) to `primaryAliasId` and summing rows that
   * collide on the target's unique keys. Transient dedup rows are left to
   * cascade: their hashes are keyed by the old URL id and expire in a day.
   */
  private async moveAnalytics(
    client: PoolClient,
    fromUrlId: number,
    toUrlId: number,
    primaryAliasId: number
  ): Promise<void> {
    await client.query(
      `INSERT INTO click_analytics_buckets
         (url_id, alias_id, bucket_type, bucket_start, clicks_count, unique_estimated_count)
       SELECT $2, CASE WHEN alias_id = 0 THEN $3 ELSE alias_id END,
              bucket_type, bucket_start, clicks_count, unique_estimated_count
       FROM click_analytics_buckets WHERE url_id = $1
       ON CONFLICT (url_id, alias_id, bucket_type, bucket_start) DO UPDATE SET
         clicks_count = click_analytics_buckets.clicks_count + EXCLUDED.clicks_count,
         unique_estimated_count = click_analytics_buckets.unique_estimated_count
           + EXCLUDED.unique_estimated_count`,
      [fromUrlId, toUrlId, primaryAliasId]
    )
    await client.query(
      `INSERT INTO click_country_analytics
         (url_id, alias_id, bucket_date, country_code, clicks_count)
       SELECT $2, CASE WHEN alias_id = 0 THEN $3 ELSE alias_id END,
              bucket_date, country_code, clicks_count
       FROM click_country_analytics WHERE url_id = $1
       ON CONFLICT (url_id, alias_id, bucket_date, country_code) DO UPDATE SET
         clicks_count = click_country_analytics.clicks_count + EXCLUDED.clicks_count`,
      [fromUrlId, toUrlId, primaryAliasId]
    )
    await client.query(
      `INSERT INTO click_dimension_analytics
         (url_id, alias_id, bucket_date, dimension, value, clicks_count)
       SELECT $2, CASE WHEN alias_id = 0 THEN $3 ELSE alias_id END,
              bucket_date, dimension, value, clicks_count
       FROM click_dimension_analytics WHERE url_id = $1
       ON CONFLICT (url_id, alias_id, bucket_date, dimension, value) DO UPDATE SET
         clicks_count = click_dimension_analytics.clicks_count + EXCLUDED.clicks_count`,
      [fromUrlId, toUrlId, primaryAliasId]
    )
    await client.query(
      `INSERT INTO link_conversions
         (url_id, variant, event, bucket_date, total)
       SELECT $2, variant, event, bucket_date, total
       FROM link_conversions WHERE url_id = $1
       ON CONFLICT (url_id, bucket_date, event, variant) DO UPDATE SET
         total = link_conversions.total + EXCLUDED.total`,
      [fromUrlId, toUrlId]
    )
  }

  /**
   * Atomically promotes `aliasCode` to be the primary `short_code`, demoting
   * the current primary to an alias. Analytics scopes are re-mapped so
   * historical data stays attributed to the correct route.
   */
  async promoteAlias(
    urlId: number,
    aliasCode: string
  ): Promise<UrlRecord | null> {
    const client = await this.pool.connect()
    try {
      await beginAsActor(client)
      if (!(await this.swapPrimary(client, urlId, aliasCode))) {
        await client.query("ROLLBACK")
        return null
      }
      // Read the result before COMMIT: if this fails the promotion rolls back,
      // so callers never miss invalidating codes that actually changed.
      const promoted = await this.loadRecordById(client, urlId)
      await client.query("COMMIT")
      return promoted
    } catch (e) {
      await client.query("ROLLBACK")
      throw e
    } finally {
      client.release()
    }
  }

  /** Promotion itself, inside the caller's transaction. False if not found. */
  private async swapPrimary(
    client: PoolClient,
    urlId: number,
    aliasCode: string
  ): Promise<boolean> {
    const urlRes = await client.query(
      "SELECT short_code, click_count, last_clicked_at FROM urls WHERE id = $1 FOR UPDATE",
      [urlId]
    )
    if (!urlRes.rows[0]) return false
    const {
      short_code: oldPrimary,
      click_count: totalClicks,
      last_clicked_at: urlLastClickedAt,
    } = urlRes.rows[0]

    const aliasRes = await client.query(
      "SELECT id FROM url_aliases WHERE url_id = $1 AND alias_code = $2 FOR UPDATE",
      [urlId, aliasCode]
    )
    if (!aliasRes.rows[0]) return false
    const oldAliasId: number = aliasRes.rows[0].id

    // Direct clicks on the current primary = total – sum of all alias clicks
    const aliasRowsRes = await client.query(
      "SELECT click_count FROM url_aliases WHERE url_id = $1 FOR UPDATE",
      [urlId]
    )
    const aliasClicks = aliasRowsRes.rows.reduce(
      (total, alias) => total + Number(alias.click_count),
      0
    )
    const directClicks = Math.max(0, Number(totalClicks) - aliasClicks)

    // Demote current primary: insert it as a new alias
    const newAliasRes = await client.query(
      `INSERT INTO url_aliases (url_id, alias_code, click_count, last_clicked_at)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      [urlId, oldPrimary, directClicks, urlLastClickedAt]
    )
    const newAliasId: number = newAliasRes.rows[0].id

    // Follow the lock order observed in `recordClick` to reduce contention
    // with concurrent clicks.
    const tables = [
      "daily_unique_click_dedup",
      "click_analytics_buckets",
      "click_dimension_analytics",
      "click_country_analytics",
    ]
    // Reroute analytics: old primary scope (0) → new alias id
    for (const table of tables) {
      await client.query(
        `UPDATE ${table} SET alias_id = $1 WHERE url_id = $2 AND alias_id = 0`,
        [newAliasId, urlId]
      )
    }

    // Reroute analytics: old alias id → primary scope (0)
    for (const table of tables) {
      await client.query(
        `UPDATE ${table} SET alias_id = 0 WHERE url_id = $1 AND alias_id = $2`,
        [urlId, oldAliasId]
      )
    }

    // Remove the promoted alias entry and update the primary code
    await client.query("DELETE FROM url_aliases WHERE id = $1", [oldAliasId])
    await client.query(
      "UPDATE urls SET short_code = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2",
      [aliasCode, urlId]
    )
    return true
  }

  async removeAlias(urlId: number, aliasCode: string): Promise<boolean> {
    return this.changeAndTouch(
      "DELETE FROM url_aliases WHERE url_id = (SELECT id FROM link) AND alias_code = $2",
      [urlId, aliasCode]
    )
  }

  async getAliasesForUrl(urlId: number): Promise<string[]> {
    const result = await this.pool.query(
      "SELECT alias_code FROM url_aliases WHERE url_id = $1 ORDER BY created_at",
      [urlId]
    )
    return result.rows.map((r: { alias_code: string }) => r.alias_code)
  }

  /**
   * Apply every change made in the link editor in one transaction: either all
   * of them are saved or none is. Returns the saved record and each code whose
   * cached target may have changed, or `null` if the link does not exist.
   */
  async editUrl(
    urlId: number,
    input: EditUrlInput,
    allowBioLinkMerge = false
  ): Promise<{ record: UrlRecord; affectedCodes: string[] } | null> {
    const { shortCode, addAliases = [], removeCodes = [] } = input
    const client = await this.pool.connect()
    try {
      await beginAsActor(client)
      if (allowBioLinkMerge) await this.lockBioPages(client, addAliases)
      if (addAliases.length) {
        // Lock the target and any links being merged in deterministic id order
        // before locking `urlId` alone, preventing ABBA deadlocks on reciprocal edits.
        await client.query(
          "SELECT 1 FROM urls WHERE id = $1 OR short_code = ANY($2::text[]) ORDER BY id FOR UPDATE",
          [urlId, addAliases]
        )
      }
      const current = await client.query(
        "SELECT * FROM urls WHERE id = $1 FOR UPDATE",
        [urlId]
      )
      if (!current.rows[0]) {
        await client.query("ROLLBACK")
        return null
      }
      const before = await this.loadRecordById(client, urlId)
      const affected = new Set([before.short_code, ...before.aliases])

      await client.query(
        `UPDATE urls
         SET original_url = COALESCE($2, original_url),
             -- A new destination has not been checked yet.
             checked_at = CASE WHEN original_url = COALESCE($2, original_url) THEN checked_at END,
             check_status = CASE WHEN original_url = COALESCE($2, original_url) THEN check_status END,
             check_error = CASE WHEN original_url = COALESCE($2, original_url) THEN check_error END,
             check_failures = CASE WHEN original_url = COALESCE($2, original_url) THEN check_failures ELSE 0 END,
             is_starred = COALESCE($3, is_starred),
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1`,
        [urlId, input.url ?? null, input.is_starred ?? null]
      )
      await keepAssets(client, [
        input.settings?.og_image,
        input.settings?.notice?.image,
      ])
      const settings = await this.settingColumns(
        input.settings ?? {},
        current.rows[0]
      )
      const names = Object.keys(settings)
      if (names.length)
        await client.query(
          `UPDATE urls SET ${names.map((name, i) => `${name} = $${i + 2}`).join(", ")} WHERE id = $1`,
          [urlId, ...Object.values(settings)]
        )
      if (input.removeTags?.length) {
        await client.query(
          "DELETE FROM url_tags WHERE url_id = $1 AND tag_name = ANY($2::text[])",
          [urlId, input.removeTags]
        )
      }
      if (input.addTags?.length) {
        await client.query(
          "INSERT INTO url_tags (url_id, tag_name) SELECT $1, unnest($2::text[]) ON CONFLICT DO NOTHING",
          [urlId, input.addTags]
        )
      }

      for (const alias of addAliases) {
        const codes = await this.insertAlias(
          client,
          urlId,
          alias,
          allowBioLinkMerge
        )
        for (const code of codes) affected.add(code)
      }

      let primary = before.short_code
      if (shortCode && shortCode !== primary) {
        if (!(await this.swapPrimary(client, urlId, shortCode))) {
          // A new code: rename in place, or keep the old one as an alias.
          await this.assertCodeIsFree(client, shortCode)
          if (removeCodes.includes(primary)) {
            await client.query(
              "UPDATE urls SET short_code = $1 WHERE id = $2",
              [shortCode, urlId]
            )
          } else {
            await this.insertAlias(client, urlId, shortCode, false)
            await this.swapPrimary(client, urlId, shortCode)
          }
        }
        primary = shortCode
        affected.add(shortCode)
      }

      if (removeCodes.includes(primary)) {
        throw new LinkEditError(
          `"${primary}" is now the primary link and cannot be removed. Reload and try again.`
        )
      }
      if (removeCodes.length) {
        await client.query(
          "DELETE FROM url_aliases WHERE url_id = $1 AND alias_code = ANY($2::text[])",
          [urlId, removeCodes]
        )
      }

      const record = await this.loadRecordById(client, urlId)
      await client.query("COMMIT")
      return { record, affectedCodes: [...affected] }
    } catch (e) {
      await client.query("ROLLBACK")
      throw e
    } finally {
      client.release()
    }
  }

  /** Validate a code about to become primary and reject it if it is taken. */
  private async assertCodeIsFree(
    client: PoolClient,
    code: string
  ): Promise<void> {
    newShortCodeValidator.parse(code)
    assertKnownDomain(code)
    await this.assertNotBioPage(client, code)
    const taken = await client.query(
      `SELECT 1 FROM urls WHERE short_code = $1
       UNION ALL
       SELECT 1 FROM url_aliases WHERE alias_code = $1
       LIMIT 1`,
      [code]
    )
    if (taken.rows.length > 0)
      throw new LinkEditError(`"${code}" is already used by another link.`)
  }

  private async assertNotBioPage(
    client: PoolClient,
    code: string
  ): Promise<void> {
    const page = await client.query("SELECT 1 FROM bio_pages WHERE slug = $1", [
      code,
    ])
    if (page.rows.length > 0)
      throw new LinkEditError(`"${code}" is the address of a bio page.`)
  }

  async getAliasRow(
    urlId: number,
    aliasCode: string
  ): Promise<{
    id: number
    url_id: number
    alias_code: string
    created_at: Date
  } | null> {
    const result = await this.pool.query(
      "SELECT * FROM url_aliases WHERE url_id = $1 AND alias_code = $2",
      [urlId, aliasCode]
    )
    return result.rows[0] ?? null
  }

  // ── Private helpers ────────────────────────────────────────────────────────

  /** Columns to write for the settings present in `input`. */
  private async settingColumns(
    input: LinkSettingsInput,
    current?: {
      active_from: Date | null
      expires_at: Date | null
      max_clicks: number | null
    }
  ): Promise<Record<string, unknown>> {
    const { active_from, expires_at, expires_in_minutes } = input
    const touchesWindow = [active_from, expires_at, expires_in_minutes].some(
      (value) => value !== undefined
    )
    return {
      ...(touchesWindow &&
        resolveLinkWindow(
          input,
          current ?? { active_from: null, expires_at: null },
          new Date()
        )),
      ...(input.fallback_url !== undefined && {
        fallback_url:
          input.fallback_url && destinationSchema.parse(input.fallback_url),
      }),
      ...(input.max_clicks !== undefined && {
        max_clicks: input.max_clicks,
        // Raising a limit keeps the count; setting a new one starts from zero.
        ...(!current?.max_clicks && { limited_clicks: 0 }),
      }),
      ...(input.password !== undefined && {
        password_hash: input.password && (await hashPassword(input.password)),
      }),
      ...Object.fromEntries(
        (["og_title", "og_description", "og_image"] as const).flatMap((name) =>
          input[name] === undefined ? [] : [[name, input[name] || null]]
        )
      ),
      // pg would turn a plain array into a PostgreSQL array.
      ...(input.targets && { targets: JSON.stringify(input.targets) }),
      ...(input.variants && { variants: JSON.stringify(input.variants) }),
      ...(input.notice !== undefined && {
        notice: input.notice && JSON.stringify(input.notice),
      }),
      ...Object.fromEntries(
        (["backup_url", "project", "notes"] as const).flatMap((name) =>
          input[name] === undefined ? [] : [[name, input[name] || null]]
        )
      ),
      ...(input.archived !== undefined && {
        archived_at: input.archived ? new Date() : null,
      }),
      ...(input.track_conversions !== undefined && {
        track_conversions: input.track_conversions,
      }),
    }
  }

  private normaliseRow(row: Record<string, unknown>) {
    return {
      ...row,
      has_password: row.password_hash != null,
      tags: row.tags ?? [],
      aliases: row.aliases ?? [],
      last_clicked_at: row.last_clicked_at ?? null,
    }
  }

  private parseRow(row: Record<string, unknown>): UrlRecord {
    return URLRecord.parse(this.normaliseRow(row))
  }

  /**
   * Run a single-row `UPDATE ... RETURNING id` and read the full record back
   * in the same transaction. If the read fails the update rolls back, so a
   * caller never gets an error for a change that was committed anyway (and
   * would then skip invalidating the redirect cache for it).
   */
  private async updateAndLoad(
    sql: string,
    params: unknown[]
  ): Promise<UrlRecord | null> {
    const client = await this.pool.connect()
    try {
      await beginAsActor(client)
      const result = await client.query(sql, params)
      if (!result.rows[0]) {
        await client.query("ROLLBACK")
        return null
      }
      const record = await this.loadRecordById(client, result.rows[0].id)
      await client.query("COMMIT")
      return record
    } catch (e) {
      await client.query("ROLLBACK")
      throw e
    } finally {
      client.release()
    }
  }

  /**
   * Run one `change` to a tag or alias of the link `$1`, and mark the link as
   * updated if a row changed. `change` must take the id from `link`, so that
   * the link is locked first, like in every other write.
   */
  private async changeAndTouch(
    change: string,
    params: [urlId: number, value: string]
  ): Promise<boolean> {
    const result = await this.pool.query(
      `WITH link AS (SELECT id FROM urls WHERE id = $1 FOR UPDATE),
       changed AS (${change} RETURNING url_id)
       UPDATE urls SET updated_at = CURRENT_TIMESTAMP
       WHERE id IN (SELECT url_id FROM changed)`,
      params
    )
    return (result.rowCount ?? 0) > 0
  }

  /**
   * Load a full record (tags + aliases) through `db`. Inside a transaction,
   * pass its client so a failing read rolls the write back instead of
   * reporting an error for a change that was already committed.
   */
  private async loadRecordById(
    db: Pool | PoolClient,
    id: number
  ): Promise<UrlRecord> {
    const result = await db.query(
      `SELECT u.*,
        ARRAY(SELECT tag_name FROM url_tags WHERE url_id=u.id ORDER BY tag_name) AS tags,
        ARRAY(SELECT alias_code FROM url_aliases WHERE url_id=u.id ORDER BY created_at,id) AS aliases,
        ${bioUses("u.id")}
       FROM urls u WHERE id=$1`,
      [id]
    )
    return this.parseRow(result.rows[0])
  }
}

export const urlService = new UrlService()
