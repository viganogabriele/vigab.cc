import { createHash, randomBytes } from "node:crypto"
import type { Pool } from "pg"
import { LINK_SCOPE, QR_SCOPE, utcDateString } from "./analytics-service"
import { getPool } from "./db"
import { BROKEN_AFTER } from "./link-access"
import { parseConversionRef } from "./redirect-url"
import type { Overview, SharedReport } from "./schemas"
import { type CreateReportInput, createReportSchema } from "./validations"

const DAY = 86_400_000
const hash = (token: string) => createHash("sha256").update(token).digest("hex")

/** Numbers about all links together, and what is built from them. */
export class InsightsService {
  private pool: Pool
  constructor(opts?: { pool?: Pool }) {
    this.pool = opts?.pool ?? getPool()
  }

  /**
   * Clicks of the last `days` UTC days next to the same number of days before
   * them, for every link or one project. Without `bots`, requests that looked
   * automated are taken out, except from countries and sites, which are only
   * stored for all clicks together.
   */
  async getOverview({
    days = 30,
    project = null,
    bots = false,
    at = new Date(),
  }: {
    days?: number
    project?: string | null
    bots?: boolean
    at?: Date
  } = {}): Promise<Overview> {
    const today = utcDateString(at)
    const start = utcDateString(new Date(at.getTime() - (days - 1) * DAY))
    const before = utcDateString(new Date(at.getTime() - (2 * days - 1) * DAY))
    const ofProject = "($1::text IS NULL OR u.project = $1)"
    // Days in the first period have `now` false.
    const facts = `WITH facts AS (
      SELECT f.url_id, (f.bucket_start AT TIME ZONE 'UTC')::date AS day,
        (f.bucket_start AT TIME ZONE 'UTC')::date >= $2::date AS now,
        GREATEST(0, f.clicks_count - CASE WHEN $4 THEN 0 ELSE COALESCE(b.clicks_count, 0) END) AS clicks,
        f.unique_estimated_count AS uniques, COALESCE(b.clicks_count, 0) AS bots
      FROM click_analytics_buckets f JOIN urls u ON u.id = f.url_id
      LEFT JOIN click_dimension_analytics b ON b.url_id = f.url_id AND b.alias_id = ${LINK_SCOPE}
        AND b.bucket_date = (f.bucket_start AT TIME ZONE 'UTC')::date
        AND b.dimension = 'device' AND b.value = 'Bot'
      WHERE f.alias_id = ${LINK_SCOPE} AND f.bucket_type = 'day'
        AND f.bucket_start >= $3::date::timestamp AT TIME ZONE 'UTC' AND ${ofProject})`
    const params = [project, start, before, bots]

    const [
      totals,
      daily,
      top,
      scans,
      countries,
      dimensions,
      health,
      bio,
      sales,
    ] = await Promise.all([
      this.pool.query(
        `${facts} SELECT COALESCE(SUM(clicks) FILTER (WHERE now), 0)::int AS clicks,
             COALESCE(SUM(clicks) FILTER (WHERE NOT now), 0)::int AS previous,
             COALESCE(SUM(uniques) FILTER (WHERE now), 0)::int AS uniques,
             COALESCE(SUM(bots) FILTER (WHERE now), 0)::int AS bots FROM facts`,
        params
      ),
      this.pool.query(
        `${facts} SELECT day::text AS date, SUM(clicks)::int AS clicks
           FROM facts GROUP BY day ORDER BY day`,
        params
      ),
      this.pool.query(
        `${facts} SELECT u.short_code, u.original_url, u.project,
             COALESCE(SUM(clicks) FILTER (WHERE now), 0)::int AS clicks,
             COALESCE(SUM(clicks) FILTER (WHERE NOT now), 0)::int AS previous
           FROM facts JOIN urls u ON u.id = url_id
           GROUP BY u.id HAVING SUM(clicks) FILTER (WHERE now) > 0
           ORDER BY clicks DESC, u.short_code LIMIT 15`,
        params
      ),
      this.pool.query(
        `SELECT COALESCE(SUM(f.clicks_count), 0)::int AS scans
           FROM click_analytics_buckets f JOIN urls u ON u.id = f.url_id
           WHERE f.alias_id = ${QR_SCOPE} AND f.bucket_type = 'day'
             AND f.bucket_start >= $2::date::timestamp AT TIME ZONE 'UTC' AND ${ofProject}`,
        [project, start]
      ),
      this.pool.query(
        `SELECT country_code AS value, SUM(f.clicks_count)::int AS clicks
           FROM click_country_analytics f JOIN urls u ON u.id = f.url_id
           WHERE f.alias_id = ${LINK_SCOPE} AND f.bucket_date >= $2 AND ${ofProject}
           GROUP BY country_code ORDER BY clicks DESC, value LIMIT 12`,
        [project, start]
      ),
      this.pool.query(
        `SELECT dimension, value, SUM(f.clicks_count)::int AS clicks
           FROM click_dimension_analytics f JOIN urls u ON u.id = f.url_id
           WHERE f.alias_id = ${LINK_SCOPE} AND f.bucket_date >= $2 AND ${ofProject}
             AND dimension IN ('referrer', 'device')
           GROUP BY dimension, value ORDER BY clicks DESC, value`,
        [project, start]
      ),
      this.pool.query(
        `SELECT
             COUNT(*)::int AS links,
             COUNT(*) FILTER (WHERE check_failures >= ${BROKEN_AFTER})::int AS broken,
             COUNT(*) FILTER (WHERE expires_at > now()
               AND expires_at < now() + interval '7 days')::int AS expiring,
             COUNT(*) FILTER (WHERE created_at >= $2::date)::int AS created
           FROM urls u WHERE archived_at IS NULL AND ${ofProject}`,
        [project, start]
      ),
      this.pool.query(
        `SELECT COALESCE(SUM(views_count) FILTER (WHERE bucket_date >= $2), 0)::int AS views,
             COALESCE(SUM(views_count) FILTER (WHERE bucket_date < $2), 0)::int AS previous
           FROM bio_page_views v JOIN bio_pages u ON u.id = v.page_id
           WHERE bucket_date >= $3 AND ${ofProject}`,
        [project, start, before]
      ),
      this.pool.query(
        `SELECT event AS value, SUM(total)::int AS clicks
           FROM link_conversions c JOIN urls u ON u.id = c.url_id
           WHERE bucket_date >= $2 AND ${ofProject}
           GROUP BY event ORDER BY clicks DESC, event LIMIT 20`,
        [project, start]
      ),
    ])

    const byDay = new Map<string, number>(
      daily.rows.map(({ date, clicks }) => [date, clicks])
    )
    const dayAt = (from: string, index: number) =>
      utcDateString(new Date(Date.parse(from) + index * DAY))
    const of = (name: string) =>
      dimensions.rows
        .filter(({ dimension }) => dimension === name)
        .slice(0, 12)
        .map(({ value, clicks }) => ({ value, clicks }))

    return {
      project,
      days,
      from: start,
      to: today,
      totals: {
        ...totals.rows[0],
        scans: scans.rows[0].scans,
        views: bio.rows[0].views,
        previous_views: bio.rows[0].previous,
      },
      daily: Array.from({ length: days }, (_, index) => ({
        date: dayAt(start, index),
        clicks: byDay.get(dayAt(start, index)) ?? 0,
        previous: byDay.get(dayAt(before, index)) ?? 0,
      })),
      links: top.rows,
      countries: countries.rows,
      referrers: of("referrer"),
      devices: of("device").filter(({ value }) => bots || value !== "Bot"),
      conversions: sales.rows,
      health: health.rows[0],
    }
  }

  // ── Conversions ────────────────────────────────────────────────────────────

  /**
   * Add up something that happened after a click. `ref` is the value of `?vgb=`
   * that the destination received. False when no such link asked for it.
   */
  async recordConversion(
    ref: string,
    event: string,
    at = new Date()
  ): Promise<boolean> {
    const { code, variant } = parseConversionRef(ref)
    const { rowCount } = await this.pool.query(
      `INSERT INTO link_conversions (url_id, variant, event, bucket_date, total)
       SELECT id, CASE WHEN variants @> jsonb_build_array(jsonb_build_object('name', $2::text))
           THEN $2::text ELSE '' END, $3, $4, 1
       FROM urls WHERE track_conversions AND id = (
         SELECT id FROM urls WHERE short_code = $1
         UNION ALL SELECT url_id FROM url_aliases WHERE alias_code = $1 LIMIT 1)
       ON CONFLICT (url_id, bucket_date, event, variant)
       DO UPDATE SET total = link_conversions.total + 1`,
      [code, variant, event, utcDateString(at)]
    )
    return (rowCount ?? 0) > 0
  }

  // ── Reports for people without an account ──────────────────────────────────

  async listReports(): Promise<SharedReport[]> {
    const { rows } = await this.pool.query(
      `SELECT id, name, project, created_at, expires_at FROM shared_reports
       WHERE expires_at IS NULL OR expires_at > now() ORDER BY id DESC`
    )
    return rows
  }

  /** The address holds the token, which is returned only here. */
  async createReport(input: CreateReportInput) {
    const { name, project, expires_in_days } = createReportSchema.parse(input)
    const token = randomBytes(24).toString("base64url")
    const { rows } = await this.pool.query(
      `INSERT INTO shared_reports (token_hash, name, project, expires_at)
       VALUES ($1, $2, $3, now() + $4::int * interval '1 day')
       RETURNING id, name, project, created_at, expires_at`,
      [hash(token), name, project, expires_in_days ?? null]
    )
    return { token, record: rows[0] as SharedReport }
  }

  async removeReport(id: number): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      "DELETE FROM shared_reports WHERE id = $1",
      [id]
    )
    return (rowCount ?? 0) > 0
  }

  /** What a visitor with the address sees, or null. */
  async openReport(token: string) {
    if (!/^[\w-]{32}$/.test(token)) return null
    const { rows } = await this.pool.query<SharedReport>(
      `SELECT id, name, project, created_at, expires_at FROM shared_reports
       WHERE token_hash = $1 AND (expires_at IS NULL OR expires_at > now())`,
      [hash(token)]
    )
    if (!rows[0]) return null
    return {
      report: rows[0],
      overview: await this.getOverview({ project: rows[0].project }),
    }
  }
}

export const insightsService = new InsightsService()
