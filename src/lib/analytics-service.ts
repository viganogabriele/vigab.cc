import { createHmac } from "node:crypto"
import type { Pool } from "pg"
import { env } from "@/env"
import {
  deviceFromUserAgent,
  NO_REFERRER,
  referrerHost,
} from "./click-dimensions"
import { getPool } from "./db"
import { UNKNOWN_COUNTRY } from "./geo"
import { isPlaceholderSecret } from "./placeholder-secret"
import type { ClickSource } from "./redirect-url"
import {
  AnalyticsResult,
  type AnalyticsResult as AnalyticsResultType,
} from "./schemas"

// ── Scope sentinels (stored in the `alias_id` column) ────────────────────────
// Each click belongs to its route and the whole link, plus the bio or QR source
// when applicable. Each scope deduplicates unique visitors independently:
//   -3 → scans of our QR codes (across all routes)
//   -2 → clicks from the bio page (across all routes)
//   -1 → the entire link (any of its routes)
//    0 → the primary short_code route
//   >0 → a specific alias (url_aliases.id)
export const QR_SCOPE = -3
export const BIO_SCOPE = -2
export const LINK_SCOPE = -1
export const PRIMARY_SCOPE = 0

/** Sources with their own scope, marked with `?src=` on the short URL. */
const SOURCE_SCOPES = {
  bio: { aliasId: BIO_SCOPE, label: "From bio page" },
  qr: { aliasId: QR_SCOPE, label: "From QR codes" },
} as const satisfies Record<ClickSource, { aliasId: number; label: string }>

// Deduplication rows only need to survive for same-day dedup. We keep today and
// yesterday (≈24–48h) as a small buffer around the UTC day boundary, then purge.
export const DEDUP_RETENTION_DAYS = 1

// Different referring sites kept per link, scope and day. Anyone can send any
// Referer header, so the rest is added up as "Other".
export const MAX_REFERRERS = 50

// Visitor hashes kept per link scope (or bio page) and day. The hash includes
// the User-Agent, which anyone can change, so the rows need a limit. Past it
// clicks still count, but nobody new is recognized: the unique count stays at
// the limit. Requests that arrive together can exceed it by a few rows.
export const MAX_DAILY_VISITORS = 10_000

// ── Pure, side-effect-free helpers (unit-testable without a database) ─────────

/** UTC calendar date as `YYYY-MM-DD`. The dedup hash rotates on this value. */
export function utcDateString(d: Date): string {
  return d.toISOString().slice(0, 10)
}

/** Truncate to the start of the UTC hour. */
export function hourBucket(d: Date): Date {
  return new Date(
    Date.UTC(
      d.getUTCFullYear(),
      d.getUTCMonth(),
      d.getUTCDate(),
      d.getUTCHours()
    )
  )
}

/** Truncate to the start of the UTC day. */
export function dayBucket(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()))
}

/** Truncate to the start of the UTC month. */
export function monthBucket(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1))
}

/** Keep only a valid ISO alpha-2 code, otherwise report as Unknown. */
export function normalizeCountry(country: string | null | undefined): string {
  if (!country) return UNKNOWN_COUNTRY
  const code = country.trim().toUpperCase()
  return /^[A-Z]{2}$/.test(code) ? code : UNKNOWN_COUNTRY
}

/**
 * Derive the daily, per-scope visitor hash used to estimate unique clicks
 * WITHOUT cookies or fingerprinting.
 *
 * Privacy properties:
 *  - HMAC-SHA256 keyed with a server-side secret → not reversible/guessable.
 *  - `dateStr` is part of the message, so the hash ROTATES every UTC day. The
 *    same visitor produces a different hash tomorrow → no cross-day tracking.
 *  - `scopeToken` binds the hash to a single link/route → reduces linkability
 *    across different links.
 *  - The raw IP and User-Agent are inputs only; they are never returned or
 *    stored. Only this digest may be persisted, and only transiently.
 */
export function computeDailyVisitorHash(
  secret: string,
  input: { scopeToken: string; dateStr: string; ip: string; userAgent: string }
): string {
  return createHmac("sha256", secret)
    .update(
      `${input.scopeToken}|${input.dateStr}|${input.ip}|${input.userAgent}`
    )
    .digest("hex")
}

interface BucketRow {
  alias_id: number
  bucket_type: string
  bucket_start: Date
  clicks_count: number
  unique_estimated_count: number
}

interface CountryRow {
  alias_id: number
  country_code: string
  clicks: number
}

interface DimensionRow {
  alias_id: number
  dimension: "referrer" | "device" | "variant" | "place"
  value: string
  clicks: number
}

export interface RecordClickInput {
  urlId: number
  /** 0 for the primary short_code, or the url_aliases.id when an alias was hit. */
  aliasId: number
  /** Transient. Used only to derive the hash + country, never stored. */
  ip: string
  /** Transient. Used only to derive the hash + device kind, never stored. */
  userAgent: string
  /** Transient Referer header. Only its host name is stored. */
  referrer?: string | null
  /** Country code or "Unknown". */
  country: string
  source?: ClickSource | null
  /** Name of the variant that was opened. */
  variant?: string | null
  /** Key of the QR code; counted only when the link has such a code. */
  place?: string | null
  /** Injectable clock for tests. */
  at?: Date
}

export interface AnalyticsExportRow {
  day: string
  short_code: string
  /** "link", "primary", "source:…" or an alias code. */
  scope: string
  dimension: string
  value: string
  clicks: number
  uniques: number | null
}

export class AnalyticsService {
  private pool: Pool
  private readonly explicitSecret?: string
  /** UTC day of the last purge started by this instance. */
  private purgedOn?: string

  constructor(opts?: { pool?: Pool; secret?: string }) {
    this.pool = opts?.pool ?? getPool()
    this.explicitSecret = opts?.secret
  }

  /**
   * Resolves the HMAC key lazily so that importing this module (e.g. while
   * `next build` collects page data, or on the public redirect route) never
   * throws when secrets are missing. Falls back to SESSION_SECRET; a dedicated
   * ANALYTICS_HASH_SECRET is better. Outside production an ephemeral dev
   * fallback is used; in production a missing secret makes `recordClick`
   * throw, which `recordClickSafely` swallows so redirects keep working.
   * Published example values count as missing.
   */
  private getSecret(): string {
    const resolved = [
      this.explicitSecret,
      env.ANALYTICS_HASH_SECRET,
      env.SESSION_SECRET,
    ].find((secret) => secret && !isPlaceholderSecret(secret))
    if (resolved) return resolved
    if (process.env.NODE_ENV === "production") {
      throw new Error(
        "ANALYTICS_HASH_SECRET or SESSION_SECRET must be configured in production"
      )
    }
    return "dev-only-unconfigured-analytics-secret"
  }

  /** Hash of a visitor of one link, for rate limits. Rotates every day. */
  hashVisitor(scopeToken: string, ip: string, at = new Date()): string {
    return computeDailyVisitorHash(this.getSecret(), {
      scopeToken,
      dateStr: utcDateString(at),
      ip,
      userAgent: "",
    })
  }

  /**
   * A number from 0 to 1 that stays the same for a visitor of a link, so a
   * reload opens the same variant. It is computed again each time and never
   * stored.
   */
  drawVariant(urlId: number, ip: string, userAgent: string): number {
    try {
      const digest = createHmac("sha256", this.getSecret())
        .update(`variant:${urlId}|${ip}|${userAgent}`)
        .digest()
      return digest.readUIntBE(0, 6) / 2 ** 48
    } catch {
      return Math.random()
    }
  }

  /**
   * Record a single click into the aggregated analytics tables.
   *
   * The IP and User-Agent arrive only as function arguments, are consumed to
   * derive the country + daily hashes, and go out of scope when this returns.
   * They are NEVER written to any table, log, or error message.
   */
  async recordClick(input: RecordClickInput): Promise<void> {
    const now = input.at ?? new Date()
    const dateStr = utcDateString(now)
    const country = normalizeCountry(input.country)

    const buckets = [
      ["hour", hourBucket(now)],
      ["day", dayBucket(now)],
      ["month", monthBucket(now)],
    ] as const

    // Derive the (non-reversible) per-scope daily hashes up front so raw
    // ip/userAgent are never referenced inside SQL or logs.
    const secret = this.getSecret()
    const scopes = [
      { aliasId: input.aliasId, token: `${input.urlId}:${input.aliasId}` },
      { aliasId: LINK_SCOPE, token: `${input.urlId}:link` },
    ]
    if (input.source)
      scopes.push({
        aliasId: SOURCE_SCOPES[input.source].aliasId,
        token: `${input.urlId}:${input.source}`,
      })
    const hashes = scopes.map(({ token }) =>
      computeDailyVisitorHash(secret, {
        scopeToken: token,
        dateStr,
        ip: input.ip,
        userAgent: input.userAgent,
      })
    )

    // One PostgreSQL statement is atomic. Only the transaction that inserted
    // the visitor hash gets a unique increment, even on concurrent requests.
    await this.pool.query(
      `WITH scopes(alias_id, visitor_hash) AS (
         SELECT * FROM unnest($2::integer[], $3::text[])
       ), fresh AS (
         INSERT INTO daily_unique_click_dedup
           (url_id, alias_id, bucket_date, daily_visitor_hash)
         SELECT $1, alias_id, $4, visitor_hash FROM scopes s
         -- The unique count of the day is never lower than its number of hashes.
         WHERE COALESCE((
           SELECT unique_estimated_count FROM click_analytics_buckets
           WHERE url_id = $1 AND alias_id = s.alias_id
             AND bucket_type = $8::text AND bucket_start = $9::timestamptz
         ), 0) < ${MAX_DAILY_VISITORS}
         ON CONFLICT DO NOTHING RETURNING alias_id
       ), countries AS (
         INSERT INTO click_country_analytics
           (url_id, alias_id, bucket_date, country_code, clicks_count)
         SELECT $1, alias_id, $4, $5, 1 FROM scopes
         ON CONFLICT (url_id, alias_id, bucket_date, country_code)
         DO UPDATE SET clicks_count = click_country_analytics.clicks_count + 1
       ), dimensions AS (
         INSERT INTO click_dimension_analytics
           (url_id, alias_id, bucket_date, dimension, value, clicks_count)
         SELECT $1, alias_id, $4, 'device', $12::text, 1 FROM scopes
         UNION ALL
         SELECT $1, s.alias_id, $4, 'referrer',
                CASE WHEN $13::text = '${NO_REFERRER}' OR seen.total < ${MAX_REFERRERS} OR seen.known
                     THEN $13::text ELSE 'Other' END, 1
         FROM scopes s CROSS JOIN LATERAL (
           SELECT COUNT(*) AS total, COALESCE(bool_or(value = $13::text), FALSE) AS known
           FROM click_dimension_analytics
           WHERE url_id = $1 AND alias_id = s.alias_id AND bucket_date = $4
             AND dimension = 'referrer'
         ) seen
         UNION ALL
         SELECT $1, alias_id, $4, 'variant', $14::text, 1 FROM scopes
         WHERE $14::text IS NOT NULL
         UNION ALL
         SELECT $1, s.alias_id, $4, 'place', q.key, 1
         FROM scopes s JOIN qr_codes q ON q.url_id = $1 AND q.key = $15::text
         ON CONFLICT (url_id, alias_id, bucket_date, dimension, value)
         DO UPDATE SET clicks_count = click_dimension_analytics.clicks_count + 1
       )
       INSERT INTO click_analytics_buckets
         (url_id, alias_id, bucket_type, bucket_start, clicks_count, unique_estimated_count)
       SELECT $1, s.alias_id, b.kind, b.start_at, 1,
              CASE WHEN f.alias_id IS NULL THEN 0 ELSE 1 END
       FROM scopes s LEFT JOIN fresh f USING (alias_id)
       CROSS JOIN (VALUES ($6::text,$7::timestamptz), ($8::text,$9::timestamptz),
                          ($10::text,$11::timestamptz)) b(kind,start_at)
       ON CONFLICT (url_id, alias_id, bucket_type, bucket_start)
       DO UPDATE SET clicks_count = click_analytics_buckets.clicks_count + 1,
         unique_estimated_count = click_analytics_buckets.unique_estimated_count
           + EXCLUDED.unique_estimated_count`,
      [
        input.urlId,
        scopes.map(({ aliasId }) => aliasId),
        hashes,
        dateStr,
        country,
        ...buckets.flat(),
        deviceFromUserAgent(input.userAgent),
        referrerHost(input.referrer ?? null),
        input.variant ?? null,
        input.place ?? null,
      ]
    )
  }

  /**
   * Record a click but never throw — analytics must not break the redirect.
   * On failure it logs a generic, non-sensitive message (no IP/UA) and returns
   * false. Returns true when the click was recorded.
   */
  async recordClickSafely(input: RecordClickInput): Promise<boolean> {
    try {
      await this.recordClick(input)
      await this.purgeOncePerDay(input.at)
      return true
    } catch {
      console.error("Failed to record click analytics")
      return false
    }
  }

  /**
   * Count one view of the bio page. Like clicks, the IP and User-Agent are
   * only used to derive a daily hash and the kind of device. Never throws.
   */
  async recordBioViewSafely(input: {
    pageId: number
    ip: string
    userAgent: string
    /** Already reduced to a site or a short name, see `visitSource()`. */
    source?: string
    country?: string
    /** Ignore unpublished pages when triggered from the public view beacon. */
    requirePublished?: boolean
    at?: Date
  }): Promise<void> {
    try {
      const dateStr = utcDateString(input.at ?? new Date())
      const hash = computeDailyVisitorHash(this.getSecret(), {
        scopeToken: `bio-page:${input.pageId}`,
        dateStr,
        ip: input.ip,
        userAgent: input.userAgent,
      })
      const publishGuard = input.requirePublished
        ? "AND (is_published OR (publish_at IS NOT NULL AND publish_at <= now() AND draft IS NOT NULL))"
        : ""
      await this.pool.query(
        `WITH page AS (
           SELECT id FROM bio_pages WHERE id = $1 ${publishGuard}
         ), fresh AS (
           INSERT INTO bio_page_view_dedup
           SELECT p.id, $2::date, $3 FROM page p
           WHERE COALESCE((
             SELECT unique_estimated_count FROM bio_page_views
             WHERE page_id = p.id AND bucket_date = $2
           ), 0) < ${MAX_DAILY_VISITORS}
           ON CONFLICT DO NOTHING RETURNING 1
         ), dimensions AS (
           INSERT INTO bio_view_dimensions
           SELECT p.id, $2::date, 'device', $4::text, 1 FROM page p
           UNION ALL SELECT p.id, $2::date, 'country', $5::text, 1 FROM page p
           UNION ALL SELECT p.id, $2::date, 'source',
             CASE WHEN $6::text = '${NO_REFERRER}' OR seen.total < ${MAX_REFERRERS}
                    OR seen.known
                  THEN $6::text ELSE 'Other' END, 1
           FROM page p CROSS JOIN LATERAL (
             SELECT COUNT(*) AS total, COALESCE(bool_or(value = $6::text), FALSE) AS known
             FROM bio_view_dimensions
             WHERE page_id = p.id AND bucket_date = $2 AND dimension = 'source'
           ) seen
           ON CONFLICT (page_id, bucket_date, dimension, value)
           DO UPDATE SET views_count = bio_view_dimensions.views_count + 1
         )
         INSERT INTO bio_page_views
         SELECT p.id, $2, 1, (SELECT COUNT(*) FROM fresh) FROM page p
         ON CONFLICT (page_id, bucket_date) DO UPDATE SET
           views_count = bio_page_views.views_count + 1,
           unique_estimated_count = bio_page_views.unique_estimated_count
             + EXCLUDED.unique_estimated_count`,
        [
          input.pageId,
          dateStr,
          hash,
          deviceFromUserAgent(input.userAgent),
          normalizeCountry(input.country),
          input.source ?? NO_REFERRER,
        ]
      )
      await this.purgeOncePerDay(input.at)
    } catch {
      console.error("Failed to record bio page view")
    }
  }

  /** Count a click on a visible block of the published page. Never throws. */
  async recordBlockClickSafely(blockId: number, at = new Date()) {
    try {
      await this.pool.query(
        `INSERT INTO bio_block_clicks
         SELECT b.page_id, b.id, $2, b.url_id IS NULL, 1
         FROM bio_blocks b JOIN bio_pages p ON p.id = b.page_id
         WHERE b.id = $1 AND b.is_active AND p.is_published
         ON CONFLICT (block_id, bucket_date, is_direct)
         DO UPDATE SET clicks_count = bio_block_clicks.clicks_count + 1`,
        [blockId, utcDateString(at)]
      )
    } catch {
      console.error("Failed to record bio block click")
    }
  }

  /**
   * Clicks per block over the last N UTC days. A short link counts its own
   * clicks from the bio, also without JavaScript, so its count is used unless
   * several blocks share the link. Those are left out without `canSeeUrls`.
   */
  async getBlockClickCounts(
    canSeeUrls: boolean,
    days = 30,
    at = new Date()
  ): Promise<Record<string, number>> {
    const since = utcDateString(
      new Date(at.getTime() - (days - 1) * 86_400_000)
    )
    const { rows } = await this.pool.query(
      `SELECT b.id, b.url_id,
         COUNT(*) OVER (PARTITION BY b.url_id) AS sharing,
         (SELECT COALESCE(SUM(clicks_count), 0) FROM bio_block_clicks
           WHERE block_id = b.id AND bucket_date >= $1
             AND is_direct = (b.url_id IS NULL)) AS clicks
       FROM bio_blocks b
       WHERE b.block_type NOT IN ('section', 'text')`,
      [since]
    )
    const visible = rows.filter(({ url_id }) => canSeeUrls || url_id === null)
    const byUrl = await this.getBioClickCounts(
      visible.flatMap(({ url_id }) => (url_id === null ? [] : [url_id])),
      days,
      at
    )
    return Object.fromEntries(
      visible.map(({ id, url_id, sharing, clicks }) => [
        id,
        url_id !== null && Number(sharing) === 1
          ? (byUrl.get(url_id) ?? 0)
          : Number(clicks),
      ])
    )
  }

  /** Page views and clicks on all bio pages over the last N UTC days. */
  async getBioStats(days = 30, at = new Date()) {
    const since = utcDateString(
      new Date(at.getTime() - (days - 1) * 86_400_000)
    )
    const { rows } = await this.pool.query(
      `SELECT
         (SELECT COALESCE(SUM(views_count), 0)::int FROM bio_page_views
           WHERE bucket_date >= $1) AS views,
         (SELECT COALESCE(SUM(unique_estimated_count), 0)::int FROM bio_page_views
           WHERE bucket_date >= $1) AS unique_views,
         (SELECT COALESCE(SUM(clicks_count), 0)::int FROM click_analytics_buckets
           WHERE alias_id = $2 AND bucket_type = 'day'
             AND bucket_start >= $3) AS clicks,
         (SELECT COALESCE(SUM(clicks_count), 0)::int FROM bio_block_clicks
           WHERE is_direct AND bucket_date >= $1) AS direct_clicks`,
      [since, BIO_SCOPE, new Date(`${since}T00:00:00Z`)]
    )
    return rows[0] as {
      views: number
      unique_views: number
      /** Through short links. */
      clicks: number
      /** On every other block. */
      direct_clicks: number
    }
  }

  /** Views of all bio pages by day and by where they came from. */
  async getBioTraffic(days = 30, at = new Date()) {
    const since = utcDateString(
      new Date(at.getTime() - (days - 1) * 86_400_000)
    )
    const [byDay, byValue] = await Promise.all([
      this.pool.query<{ date: string; views: number; unique_views: number }>(
        `SELECT bucket_date::text AS date, SUM(views_count)::int AS views,
           SUM(unique_estimated_count)::int AS unique_views
         FROM bio_page_views WHERE bucket_date >= $1
         GROUP BY bucket_date ORDER BY bucket_date`,
        [since]
      ),
      this.pool.query<{ dimension: string; value: string; views: number }>(
        `SELECT dimension, value, SUM(views_count)::int AS views
         FROM bio_view_dimensions WHERE bucket_date >= $1
         GROUP BY dimension, value ORDER BY views DESC, value`,
        [since]
      ),
    ])
    const of = (name: string) =>
      byValue.rows
        .filter(({ dimension }) => dimension === name)
        .map(({ value, views }) => ({ value, views }))
    return {
      days: byDay.rows,
      sources: of("source"),
      devices: of("device"),
      countries: of("country"),
    }
  }

  /**
   * Purge with the first event of a UTC day, so retention also holds where no
   * timer or cron runs. Every instance does it once a day, because serverless
   * ones do not know about each other. Never throws; the next event retries a
   * failed purge.
   */
  private async purgeOncePerDay(at = new Date()): Promise<void> {
    const today = utcDateString(at)
    if (this.purgedOn === today) return
    // Set before the query, so events that arrive together purge once.
    this.purgedOn = today
    try {
      await this.purgeExpiredDedup({ at })
    } catch {
      this.purgedOn = undefined
      console.error("Analytics dedup purge failed")
    }
  }

  /** Delete deduplication rows older than the retention window. */
  async purgeExpiredDedup(opts?: {
    at?: Date
    retentionDays?: number
  }): Promise<number> {
    const now = opts?.at ?? new Date()
    const retentionDays = opts?.retentionDays ?? DEDUP_RETENTION_DAYS
    const cutoff = utcDateString(
      new Date(now.getTime() - retentionDays * 86_400_000)
    )
    const cutoffUtc = `${cutoff}T00:00:00Z`
    const res = await this.pool.query(
      "DELETE FROM daily_unique_click_dedup WHERE bucket_date < $1",
      [cutoff]
    )
    const views = await this.pool.query(
      "DELETE FROM bio_page_view_dedup WHERE bucket_date < $1",
      [cutoff]
    )
    await this.pool.query(
      "DELETE FROM url_password_attempts WHERE window_start < $1",
      [cutoffUtc]
    )
    await this.pool.query(
      "DELETE FROM bio_password_attempts WHERE window_start < $1",
      [cutoffUtc]
    )
    return (res.rowCount ?? 0) + (views.rowCount ?? 0)
  }

  /**
   * Count bio clicks by URL for the last N UTC calendar days, including today.
   * The returned map omits IDs with no clicks in that window.
   */
  async getBioClickCounts(
    urlIds: readonly number[],
    days = 30,
    at = new Date()
  ): Promise<Map<number, number>> {
    if (urlIds.length === 0 || days <= 0) return new Map()
    const start = dayBucket(at)
    start.setUTCDate(start.getUTCDate() - (days - 1))
    const end = dayBucket(at)
    end.setUTCDate(end.getUTCDate() + 1)

    const { rows } = await this.pool.query<{ url_id: number; clicks: string }>(
      `SELECT url_id, SUM(clicks_count) AS clicks
       FROM click_analytics_buckets
       WHERE url_id = ANY($1::integer[]) AND alias_id = $2
         AND bucket_type = 'day' AND bucket_start >= $3 AND bucket_start < $4
       GROUP BY url_id`,
      [urlIds, BIO_SCOPE, start, end]
    )
    return new Map(rows.map(({ url_id, clicks }) => [url_id, Number(clicks)]))
  }

  /**
   * Daily clicks and their breakdowns as flat rows, for one link (by primary code or
   * alias) or for all of them.
   */
  async getExportRows(shortCode?: string): Promise<AnalyticsExportRow[]> {
    // Filter inside each branch, because PostgreSQL does not move the condition
    // into the UNION and would read the rows of every link. It is left out
    // for all links instead of written as `$1 IS NULL OR`, which rules out the
    // indexes in a generic plan.
    const oneLink = shortCode !== undefined
    const ofLink = oneLink
      ? "url_id = ANY(ARRAY(SELECT id FROM links))"
      : "TRUE"
    const { rows } = await this.pool.query(
      `WITH links AS (
         SELECT id, short_code FROM urls
         ${
           oneLink
             ? `WHERE short_code = $1
                  OR id = (SELECT url_id FROM url_aliases WHERE alias_code = $1)`
             : ""
         }
       ), facts AS (
         SELECT url_id, alias_id, (bucket_start AT TIME ZONE 'UTC')::date AS day,
                'total' AS dimension, '' AS value, clicks_count,
                unique_estimated_count AS uniques
         FROM click_analytics_buckets WHERE bucket_type = 'day' AND ${ofLink}
         UNION ALL
         SELECT url_id, alias_id, bucket_date, 'country', country_code,
                clicks_count, NULL
         FROM click_country_analytics WHERE ${ofLink}
         UNION ALL
         SELECT url_id, alias_id, bucket_date, dimension, value, clicks_count, NULL
         FROM click_dimension_analytics WHERE ${ofLink}
       )
       SELECT f.day::text, l.short_code, f.alias_id, a.alias_code,
              f.dimension, f.value, f.clicks_count AS clicks, f.uniques
       FROM facts f JOIN links l ON l.id = f.url_id
       LEFT JOIN url_aliases a ON a.id = f.alias_id AND f.alias_id > 0
       ORDER BY f.day, l.short_code, f.alias_id, f.dimension DESC, f.value`,
      oneLink ? [shortCode] : []
    )
    const source = new Map<number, string>(
      Object.entries(SOURCE_SCOPES).map(([key, { aliasId }]) => [
        aliasId,
        `source:${key}`,
      ])
    )
    return rows.map(({ alias_id, alias_code, ...row }) => ({
      ...row,
      scope:
        alias_id === LINK_SCOPE
          ? "link"
          : alias_id === PRIMARY_SCOPE
            ? "primary"
            : (source.get(alias_id) ?? alias_code ?? "removed alias"),
    }))
  }

  /**
   * Build the aggregated analytics payload for a short code (its primary route,
   * every alias, the link total and the bio source, when present).
   * Returns null if the code is unknown.
   */
  async getAnalytics(
    shortCode: string,
    at?: Date
  ): Promise<AnalyticsResultType | null> {
    const now = at ?? new Date()

    const urlRes = await this.pool.query(
      `SELECT id, short_code, click_count, created_at FROM urls WHERE short_code = $1
       UNION ALL
       SELECT u.id, u.short_code, u.click_count, u.created_at FROM url_aliases a
       INNER JOIN urls u ON u.id = a.url_id
       WHERE a.alias_code = $1
       LIMIT 1`,
      [shortCode]
    )
    if (!urlRes.rows[0]) return null
    const urlId: number = urlRes.rows[0].id
    const primaryCode: string = urlRes.rows[0].short_code

    // Windows keep the payload small; charts only need recent history.
    const hourFloor = now.getTime() - 48 * 3_600_000
    const dayFloor = now.getTime() - 90 * 86_400_000

    const [aliasRes, bucketRes, countryRes, dimensionRes, conversionRes] =
      await Promise.all([
        this.pool.query(
          "SELECT id, alias_code, click_count FROM url_aliases WHERE url_id = $1 ORDER BY created_at",
          [urlId]
        ),
        this.pool.query(
          `SELECT alias_id, bucket_type, bucket_start, clicks_count, unique_estimated_count
         FROM click_analytics_buckets
         WHERE url_id = $1
           AND (bucket_type <> 'hour' OR bucket_start >= $2)`,
          [urlId, new Date(hourFloor)]
        ),
        this.pool.query(
          `SELECT alias_id, country_code, SUM(clicks_count)::int AS clicks
         FROM click_country_analytics WHERE url_id = $1
         GROUP BY alias_id, country_code`,
          [urlId]
        ),
        this.pool.query(
          `SELECT alias_id, dimension, value, SUM(clicks_count)::int AS clicks
         FROM click_dimension_analytics WHERE url_id = $1
         GROUP BY alias_id, dimension, value ORDER BY clicks DESC, value`,
          [urlId]
        ),
        this.pool.query(
          `SELECT event, variant, SUM(total)::int AS total FROM link_conversions
         WHERE url_id = $1 GROUP BY event, variant ORDER BY total DESC, event, variant`,
          [urlId]
        ),
      ])

    const buckets = bucketRes.rows as BucketRow[]
    const countries = countryRes.rows as CountryRow[]
    const dimensions = dimensionRes.rows as DimensionRow[]

    const aliases: { id: number; alias_code: string; click_count: number }[] =
      aliasRes.rows
    const linkClicks: number = urlRes.rows[0].click_count
    const scopeDefs: {
      key: string
      aliasId: number
      label: string
      /** Known only for the link and its codes, not for the sources. */
      lifetime?: number
    }[] = [
      {
        key: "link",
        aliasId: LINK_SCOPE,
        label: "All addresses",
        lifetime: linkClicks,
      },
      {
        key: "primary",
        aliasId: PRIMARY_SCOPE,
        label: `/${primaryCode}`,
        // Clicks of deleted aliases stay with the primary code.
        lifetime: aliases.reduce((rest, a) => rest - a.click_count, linkClicks),
      },
      ...aliases.map((r) => ({
        key: r.alias_code,
        aliasId: r.id,
        label: `/${r.alias_code}`,
        lifetime: r.click_count,
      })),
    ]
    for (const [source, scope] of Object.entries(SOURCE_SCOPES)) {
      if (buckets.some((b) => b.alias_id === scope.aliasId))
        scopeDefs.push({ key: `source:${source}`, ...scope })
    }

    const todayStr = utcDateString(now)

    const scopes = scopeDefs.map((def) => {
      const mine = buckets.filter((b) => b.alias_id === def.aliasId)
      const series = (type: string, floor: number) =>
        mine
          .filter((b) => b.bucket_type === type)
          .map((b) => ({
            bucketStart: new Date(b.bucket_start),
            clicks: b.clicks_count,
            unique: b.unique_estimated_count,
          }))
          .filter((p) => p.bucketStart.getTime() >= floor)
          .sort((a, b) => a.bucketStart.getTime() - b.bucketStart.getTime())

      const daySeries = mine.filter((b) => b.bucket_type === "day")
      const totalClicks = daySeries.reduce((s, b) => s + b.clicks_count, 0)
      const breakdown = (dimension: DimensionRow["dimension"]) =>
        dimensions
          .filter(
            (d) => d.alias_id === def.aliasId && d.dimension === dimension
          )
          .map(({ value, clicks }) => ({ value, clicks }))
      const uniqueToday =
        daySeries.find(
          (b) => utcDateString(new Date(b.bucket_start)) === todayStr
        )?.unique_estimated_count ?? 0

      return {
        key: def.key,
        aliasId: def.aliasId,
        label: def.label,
        totalClicks,
        lifetimeClicks: Math.max(totalClicks, def.lifetime ?? 0),
        uniqueToday,
        hourly: series("hour", hourFloor),
        daily: series("day", dayFloor),
        monthly: series("month", -Infinity),
        countries: countries
          .filter((c) => c.alias_id === def.aliasId)
          .map((c) => ({ countryCode: c.country_code, clicks: c.clicks }))
          .sort((a, b) => b.clicks - a.clicks),
        referrers: breakdown("referrer"),
        devices: breakdown("device"),
        variants: breakdown("variant"),
        places: breakdown("place"),
      }
    })

    return AnalyticsResult.parse({
      shortCode,
      createdAt: urlRes.rows[0].created_at,
      generatedAt: now,
      scopes,
      conversions: conversionRes.rows,
    })
  }
}

export const analyticsService = new AnalyticsService()

/**
 * Purge now and just after every UTC midnight, for long-running servers without
 * a cron job: a quiet site records no event that would purge. The timers do not
 * keep the process alive.
 */
export function startDailyPurge(
  service: Pick<AnalyticsService, "purgeExpiredDedup"> = analyticsService
) {
  const day = 86_400_000
  const purge = () =>
    service.purgeExpiredDedup().catch(() => {
      console.error("Analytics dedup purge failed")
    })
  const schedule = () => {
    const untilMidnight = day - (Date.now() % day)
    setTimeout(() => {
      void purge()
      schedule()
    }, untilMidnight + 60_000).unref()
  }
  void purge()
  schedule()
}
