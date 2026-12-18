import { createHmac } from "node:crypto"
import type { Pool } from "pg"
import { env } from "@/env"
import { getPool } from "./db"
import { UNKNOWN_COUNTRY } from "./geo"
import {
  AnalyticsResult,
  type AnalyticsResult as AnalyticsResultType,
} from "./schemas"

// ── Scope sentinels (stored in the `alias_id` column) ────────────────────────
// A click is recorded against two scopes so we can report unique visitors both
// per-route and for the whole link without double counting:
//   -1 → the entire link (any of its routes)
//    0 → the primary short_code route
//   >0 → a specific alias (url_aliases.id)
export const LINK_SCOPE = -1
export const PRIMARY_SCOPE = 0

// Deduplication rows only need to survive for same-day dedup. We keep today and
// yesterday (≈24–48h) as a small buffer around the UTC day boundary, then purge.
export const DEDUP_RETENTION_DAYS = 1

// Fraction of recorded clicks that also trigger an (idempotent) dedup purge.
const PURGE_PROBABILITY = 0.02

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

export interface RecordClickInput {
  urlId: number
  /** 0 for the primary short_code, or the url_aliases.id when an alias was hit. */
  aliasId: number
  /** Transient. Used only to derive the hash + country, never stored. */
  ip: string
  /** Transient. Used only to derive the hash, never stored. */
  userAgent: string
  /** Country code or "Unknown". */
  country: string
  /** Injectable clock for tests. */
  at?: Date
}

export class AnalyticsService {
  private pool: Pool
  private secret: string

  constructor(opts?: { pool?: Pool; secret?: string }) {
    this.pool = opts?.pool ?? getPool()
    // Fall back to NEXTAUTH_SECRET (always server-side, never hardcoded) so the
    // feature works out of the box; a dedicated ANALYTICS_HASH_SECRET is better.
    this.secret =
      opts?.secret ?? env.ANALYTICS_HASH_SECRET ?? env.NEXTAUTH_SECRET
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

    // Two scopes per click: the specific route, and the whole link.
    // Derive the (non-reversible) per-scope daily hashes up front so raw
    // ip/userAgent are never referenced inside SQL or logs.
    const scopes = [
      { aliasId: input.aliasId, token: `${input.urlId}:${input.aliasId}` },
      { aliasId: LINK_SCOPE, token: `${input.urlId}:link` },
    ].map((s) => ({
      aliasId: s.aliasId,
      hash: computeDailyVisitorHash(this.secret, {
        scopeToken: s.token,
        dateStr,
        ip: input.ip,
        userAgent: input.userAgent,
      }),
    }))
    const [routeScope, linkScope] = scopes

    // One PostgreSQL statement is atomic. Only the transaction that inserted
    // the visitor hash gets a unique increment, even on concurrent requests.
    await this.pool.query(
      `WITH scopes(alias_id, visitor_hash) AS (
         VALUES ($2::integer, $3::text), ($4::integer, $5::text)
       ), fresh AS (
         INSERT INTO daily_unique_click_dedup
           (url_id, alias_id, bucket_date, daily_visitor_hash)
         SELECT $1, alias_id, $6, visitor_hash FROM scopes
         ON CONFLICT DO NOTHING RETURNING alias_id
       ), countries AS (
         INSERT INTO click_country_analytics
           (url_id, alias_id, bucket_date, country_code, clicks_count)
         SELECT $1, alias_id, $6, $7, 1 FROM scopes
         ON CONFLICT (url_id, alias_id, bucket_date, country_code)
         DO UPDATE SET clicks_count = click_country_analytics.clicks_count + 1,
                       updated_at = CURRENT_TIMESTAMP
       )
       INSERT INTO click_analytics_buckets
         (url_id, alias_id, bucket_type, bucket_start, clicks_count, unique_estimated_count)
       SELECT $1, s.alias_id, b.kind, b.start_at, 1,
              CASE WHEN f.alias_id IS NULL THEN 0 ELSE 1 END
       FROM scopes s LEFT JOIN fresh f USING (alias_id)
       CROSS JOIN (VALUES ($8::text,$9::timestamptz), ($10::text,$11::timestamptz),
                          ($12::text,$13::timestamptz)) b(kind,start_at)
       ON CONFLICT (url_id, alias_id, bucket_type, bucket_start)
       DO UPDATE SET clicks_count = click_analytics_buckets.clicks_count + 1,
         unique_estimated_count = click_analytics_buckets.unique_estimated_count
           + EXCLUDED.unique_estimated_count, updated_at = CURRENT_TIMESTAMP`,
      [
        input.urlId,
        routeScope.aliasId,
        routeScope.hash,
        linkScope.aliasId,
        linkScope.hash,
        dateStr,
        country,
        ...buckets.flat(),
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
      // Opportunistic, traffic-driven cleanup. Runs on a small fraction of
      // clicks so retention holds on serverless runtimes (where a long-lived
      // timer would never fire) without adding a write to every request. It is
      // idempotent, so a dedicated cron may also call purgeExpiredDedup().
      if (Math.random() < PURGE_PROBABILITY) {
        await this.purgeExpiredDedup().catch(() => {
          console.error("Analytics dedup purge failed")
        })
      }
      return true
    } catch {
      console.error("Failed to record click analytics")
      return false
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
    const res = await this.pool.query(
      "DELETE FROM daily_unique_click_dedup WHERE bucket_date < $1",
      [cutoff]
    )
    return res.rowCount ?? 0
  }

  /**
   * Build the aggregated analytics payload for a short code (its primary route,
   * every alias, and the link total). Returns null if the code is unknown.
   */
  async getAnalytics(
    shortCode: string,
    at?: Date
  ): Promise<AnalyticsResultType | null> {
    const now = at ?? new Date()

    const urlRes = await this.pool.query(
      `SELECT id, short_code FROM urls WHERE short_code = $1
       UNION ALL
       SELECT u.id, u.short_code FROM url_aliases a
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

    const [aliasRes, bucketRes, countryRes] = await Promise.all([
      this.pool.query(
        "SELECT id, alias_code FROM url_aliases WHERE url_id = $1 ORDER BY created_at",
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
    ])

    const buckets = bucketRes.rows as BucketRow[]
    const countries = countryRes.rows as CountryRow[]

    const scopeDefs: { key: string; aliasId: number; label: string }[] = [
      { key: "link", aliasId: LINK_SCOPE, label: "All routes" },
      { key: "primary", aliasId: PRIMARY_SCOPE, label: `/${primaryCode}` },
      ...aliasRes.rows.map((r: { id: number; alias_code: string }) => ({
        key: r.alias_code,
        aliasId: r.id,
        label: `/${r.alias_code}`,
      })),
    ]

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
      const uniqueToday =
        daySeries.find(
          (b) => utcDateString(new Date(b.bucket_start)) === todayStr
        )?.unique_estimated_count ?? 0

      return {
        key: def.key,
        aliasId: def.aliasId,
        label: def.label,
        totalClicks,
        uniqueToday,
        hourly: series("hour", hourFloor),
        daily: series("day", dayFloor),
        monthly: series("month", -Infinity),
        countries: countries
          .filter((c) => c.alias_id === def.aliasId)
          .map((c) => ({ countryCode: c.country_code, clicks: c.clicks }))
          .sort((a, b) => b.clicks - a.clicks),
      }
    })

    return AnalyticsResult.parse({ shortCode, generatedAt: now, scopes })
  }
}

export const analyticsService = new AnalyticsService()
