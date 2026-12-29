import { createHash, randomBytes } from "node:crypto"
import type { Pool } from "pg"
import {
  BIO_SCOPE,
  LINK_SCOPE,
  PRIMARY_SCOPE,
  QR_SCOPE,
  utcDateString,
} from "./analytics-service"
import { getPool } from "./db"
import { BROKEN_AFTER } from "./link-access"
import { parseConversionRef } from "./redirect-url"
import type { Overview, SharedReport, StatisticsExport } from "./schemas"
import {
  type CreateReportInput,
  createReportSchema,
  type PeriodDays,
} from "./validations"

const DAY = 86_400_000
const hash = (token: string) => createHash("sha256").update(token).digest("hex")

/** Sent with every export: the names alone do not say what was counted. */
const ABOUT = [
  "Statistics of a private URL shortener and its bio pages (link-in-bio). Only daily totals exist: no visitor can be followed.",
  "Days are UTC. `overview` covers from..to and compares it with the same number of days before (`previous`), unless `all_time` is true: then it starts with the first link, and `undated` clicks are older than the daily counts and in no other number of the overview. Its lists show only the first entries; `links` has every link, also those nobody opened.",
  "`clicks` and `uniques` of a link count the period, `lifetime_clicks` everything since it was created. `clicks` leaves out `bots` (chat previews, crawlers, scripts). `uniques`, `daily` and every breakdown of a link include them.",
  "`uniques` adds up the estimated unique visitors of each day: someone who comes back on another day counts again.",
  "`addresses` splits clicks by the code that was opened (the link's own or an alias), `sources` counts those from the bio page and from QR codes, `places` the scans of each printed QR code, `variants` the sides of a split test.",
  "Referrer `Direct` means that the browser sent no site, common for apps and chats.",
  "`bio_pages` counts views of each page and clicks on its blocks; the page without a slug is the main one. Clicks on a block that is a short link are also in `links`; here they are only those the page's script reported, so `sources.bio` of that link can be higher.",
]

type Counts = Record<string, number>
type CountRow = { id: number; kind: string; value: string; total: number }

/** Rows of counts as `get(id, kind)`, each { value: total }. */
function group(rows: readonly CountRow[]) {
  const groups = new Map<string, Counts>()
  for (const { id, kind, value, total } of rows) {
    const key = `${id} ${kind}`
    // Without a prototype: a short code can be called `constructor`.
    const counts: Counts = groups.get(key) ?? Object.create(null)
    counts[value] = (counts[value] ?? 0) + total
    groups.set(key, counts)
  }
  return (id: number, kind: string): Counts => groups.get(`${id} ${kind}`) ?? {}
}
const sum = (counts: Counts) =>
  Object.values(counts).reduce((total, value) => total + value, 0)

/** Numbers about all links together, and what is built from them. */
export class InsightsService {
  private pool: Pool
  constructor(opts?: { pool?: Pool }) {
    this.pool = opts?.pool ?? getPool()
  }

  /** Days from the first link, click or bio view until today, and undated clicks. */
  private async allTime(project: string | null, at: Date) {
    const ofProject = "($1::text IS NULL OR u.project = $1)"
    const { rows } = await this.pool.query(
      `SELECT LEAST(
           (SELECT MIN(u.created_at AT TIME ZONE 'UTC')::date FROM urls u WHERE ${ofProject}),
           (SELECT MIN(f.bucket_start AT TIME ZONE 'UTC')::date
            FROM click_analytics_buckets f JOIN urls u ON u.id = f.url_id
            WHERE f.bucket_type = 'day' AND ${ofProject}),
           (SELECT MIN(v.bucket_date)
            FROM bio_page_views v JOIN bio_pages u ON u.id = v.page_id WHERE ${ofProject})
         )::text AS first,
         (SELECT COALESCE(SUM(GREATEST(0, u.click_count - COALESCE((
              SELECT SUM(f.clicks_count) FROM click_analytics_buckets f
              WHERE f.url_id = u.id AND f.alias_id = ${LINK_SCOPE}
                AND f.bucket_type = 'day'), 0))), 0)::int
          FROM urls u WHERE ${ofProject}) AS undated`,
      [project]
    )
    const today = Date.parse(utcDateString(at))
    const first = rows[0].first ? Date.parse(rows[0].first) : today
    return {
      days: Math.max(1, Math.round((today - first) / DAY) + 1),
      undated: rows[0].undated as number,
    }
  }

  /**
   * Clicks of the last `days` UTC days next to the same number of days before
   * them, for every link or one project. Without `bots`, requests that looked
   * automated are taken out, except from countries and sites, which are only
   * stored for all clicks together.
   */
  async getOverview({
    days: period = 30,
    project = null,
    bots = false,
    at = new Date(),
  }: {
    days?: PeriodDays
    project?: string | null
    bots?: boolean
    at?: Date
  } = {}): Promise<Overview> {
    const allTime = period === "all"
    const { days, undated } = allTime
      ? await this.allTime(project, at)
      : { days: period, undated: 0 }
    const today = utcDateString(at)
    const nextDay = utcDateString(new Date(at.getTime() + DAY))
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
        AND f.bucket_start >= $3::date::timestamp AT TIME ZONE 'UTC'
        AND f.bucket_start < $5::date::timestamp AT TIME ZONE 'UTC'
        AND ${ofProject})`
    const params = [project, start, before, bots, nextDay]

    const [daily, top, scans, countries, dimensions, health, bio, sales] =
      await Promise.all([
        this.pool.query<{
          date: string
          now: boolean
          clicks: number
          uniques: number
          bots: number
        }>(
          `${facts} SELECT day::text AS date, bool_or(now) AS now,
             SUM(clicks)::int AS clicks,
             SUM(uniques)::int AS uniques,
             SUM(bots)::int AS bots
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
             AND f.bucket_start >= $2::date::timestamp AT TIME ZONE 'UTC'
             AND f.bucket_start < $3::date::timestamp AT TIME ZONE 'UTC'
             AND ${ofProject}`,
          [project, start, nextDay]
        ),
        this.pool.query(
          `SELECT country_code AS value, SUM(f.clicks_count)::int AS clicks
           FROM click_country_analytics f JOIN urls u ON u.id = f.url_id
           WHERE f.alias_id = ${LINK_SCOPE}
             AND f.bucket_date >= $2 AND f.bucket_date <= $3 AND ${ofProject}
           GROUP BY country_code ORDER BY clicks DESC, value LIMIT 12`,
          [project, start, today]
        ),
        this.pool.query(
          `SELECT dimension, value, SUM(f.clicks_count)::int AS clicks
           FROM click_dimension_analytics f JOIN urls u ON u.id = f.url_id
           WHERE f.alias_id = ${LINK_SCOPE}
             AND f.bucket_date >= $2 AND f.bucket_date <= $3 AND ${ofProject}
             AND dimension IN ('referrer', 'device')
           GROUP BY dimension, value ORDER BY clicks DESC, value`,
          [project, start, today]
        ),
        this.pool.query(
          `SELECT
             COUNT(*)::int AS links,
             COUNT(*) FILTER (WHERE check_failures >= ${BROKEN_AFTER})::int AS broken,
             COUNT(*) FILTER (WHERE expires_at > now()
               AND expires_at < now() + interval '7 days')::int AS expiring,
             COUNT(*) FILTER (WHERE created_at >= $2::date::timestamp AT TIME ZONE 'UTC'
               AND created_at < $3::date::timestamp AT TIME ZONE 'UTC')::int AS created
           FROM urls u WHERE archived_at IS NULL AND ${ofProject}`,
          [project, start, nextDay]
        ),
        this.pool.query(
          `SELECT COALESCE(SUM(views_count) FILTER (WHERE bucket_date >= $2), 0)::int AS views,
             COALESCE(SUM(views_count) FILTER (WHERE bucket_date < $2), 0)::int AS previous
           FROM bio_page_views v JOIN bio_pages u ON u.id = v.page_id
           WHERE bucket_date >= $3 AND bucket_date <= $4 AND ${ofProject}`,
          [project, start, before, today]
        ),
        this.pool.query(
          `SELECT event AS value, SUM(total)::int AS clicks
           FROM link_conversions c JOIN urls u ON u.id = c.url_id
           WHERE bucket_date >= $2 AND bucket_date <= $3 AND ${ofProject}
           GROUP BY event ORDER BY clicks DESC, event LIMIT 20`,
          [project, start, today]
        ),
      ])

    let totalClicks = 0
    let totalPrevious = 0
    let totalUniques = 0
    let totalBots = 0
    const byDay = new Map<string, number>()
    for (const row of daily.rows) {
      byDay.set(row.date, row.clicks)
      if (row.now) {
        totalClicks += row.clicks
        totalUniques += row.uniques
        totalBots += row.bots
      } else {
        totalPrevious += row.clicks
      }
    }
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
      all_time: allTime,
      undated,
      from: start,
      to: today,
      totals: {
        clicks: totalClicks,
        previous: totalPrevious,
        uniques: totalUniques,
        bots: totalBots,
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

  /** Everything counted in the period, link by link and page by page. */
  async exportStatistics({
    days = 30,
    project = null,
    bio,
    domain,
    at = new Date(),
  }: {
    days?: PeriodDays
    project?: string | null
    /** Whether the reader may see the bio pages. */
    bio: boolean
    domain: string
    at?: Date
  }): Promise<StatisticsExport> {
    const overview = await this.getOverview({ days, project, at })
    const start = overview.from
    const today = overview.to
    const nextDay = utcDateString(new Date(Date.parse(today) + DAY))
    const ofProject = "($1::text IS NULL OR u.project = $1)"
    const params = [project, start, today, nextDay]
    const [links, facts, pages, views, blocks] = await Promise.all([
      this.pool.query(
        `SELECT u.id, u.short_code, u.original_url, u.project,
           (u.created_at AT TIME ZONE 'UTC')::date::text AS created,
           u.archived_at IS NOT NULL AS archived,
           COALESCE(u.click_count, 0) AS lifetime_clicks,
           ARRAY(SELECT tag_name FROM url_tags WHERE url_id = u.id ORDER BY tag_name) AS tags
         FROM urls u WHERE ${ofProject} ORDER BY u.short_code`,
        [project]
      ),
      this.pool.query<CountRow>(
        `WITH buckets AS (
           SELECT f.url_id, f.alias_id, u.short_code, f.clicks_count,
             f.unique_estimated_count,
             (f.bucket_start AT TIME ZONE 'UTC')::date::text AS day
           FROM click_analytics_buckets f JOIN urls u ON u.id = f.url_id
           WHERE f.bucket_type = 'day' AND ${ofProject}
             AND f.bucket_start >= $2::date::timestamp AT TIME ZONE 'UTC'
             AND f.bucket_start < $4::date::timestamp AT TIME ZONE 'UTC')
         SELECT url_id AS id, 'daily' AS kind, day AS value, clicks_count AS total
           FROM buckets WHERE alias_id = ${LINK_SCOPE}
         UNION ALL
         SELECT url_id, 'uniques', day, unique_estimated_count
           FROM buckets WHERE alias_id = ${LINK_SCOPE}
         UNION ALL
         SELECT b.url_id, 'sources',
             CASE b.alias_id WHEN ${BIO_SCOPE} THEN 'bio' ELSE 'qr' END,
             SUM(b.clicks_count)::int
           FROM buckets b WHERE b.alias_id IN (${BIO_SCOPE}, ${QR_SCOPE})
           GROUP BY b.url_id, b.alias_id
         UNION ALL
         SELECT b.url_id, 'addresses',
             CASE b.alias_id WHEN ${PRIMARY_SCOPE} THEN b.short_code
               ELSE COALESCE(a.alias_code, 'removed alias') END,
             SUM(b.clicks_count)::int
           FROM buckets b LEFT JOIN url_aliases a ON a.id = b.alias_id
           WHERE b.alias_id >= ${PRIMARY_SCOPE}
           GROUP BY b.url_id, b.alias_id, b.short_code, a.alias_code
         UNION ALL
         SELECT f.url_id, 'country', f.country_code, SUM(f.clicks_count)::int
           FROM click_country_analytics f JOIN urls u ON u.id = f.url_id
           WHERE f.alias_id = ${LINK_SCOPE}
             AND f.bucket_date >= $2 AND f.bucket_date <= $3 AND ${ofProject}
           GROUP BY f.url_id, f.country_code
         UNION ALL
         SELECT f.url_id, f.dimension, f.value, SUM(f.clicks_count)::int
           FROM click_dimension_analytics f JOIN urls u ON u.id = f.url_id
           WHERE f.alias_id = ${LINK_SCOPE}
             AND f.bucket_date >= $2 AND f.bucket_date <= $3 AND ${ofProject}
           GROUP BY f.url_id, f.dimension, f.value
         UNION ALL
         SELECT c.url_id, 'conversion', c.event, SUM(c.total)::int
           FROM link_conversions c JOIN urls u ON u.id = c.url_id
           WHERE c.bucket_date >= $2 AND c.bucket_date <= $3 AND ${ofProject}
           GROUP BY c.url_id, c.event
         ORDER BY kind, total DESC, value`,
        params
      ),
      this.pool.query(
        `SELECT id, slug, display_name AS name FROM bio_pages u
         WHERE $2 AND ${ofProject} ORDER BY is_root DESC, slug`,
        [project, bio]
      ),
      this.pool.query<CountRow>(
        `SELECT page_id AS id, 'daily' AS kind, bucket_date::text AS value, views_count AS total
           FROM bio_page_views WHERE $2 AND bucket_date >= $1 AND bucket_date <= $3
         UNION ALL
         SELECT page_id, 'uniques', bucket_date::text, unique_estimated_count
           FROM bio_page_views WHERE $2 AND bucket_date >= $1 AND bucket_date <= $3
         UNION ALL
         SELECT page_id, dimension, value, SUM(views_count)::int
           FROM bio_view_dimensions WHERE $2 AND bucket_date >= $1 AND bucket_date <= $3
           GROUP BY page_id, dimension, value
         ORDER BY kind, total DESC, value`,
        [start, bio, today]
      ),
      this.pool.query(
        `SELECT c.page_id, COALESCE(b.block_type, 'removed') AS type,
           COALESCE(b.title, '') AS title, SUM(c.clicks_count)::int AS clicks
         FROM bio_block_clicks c LEFT JOIN bio_blocks b ON b.id = c.block_id
         WHERE $2 AND c.bucket_date >= $1 AND c.bucket_date <= $3
         GROUP BY c.page_id, c.block_id, b.block_type, b.title
         ORDER BY clicks DESC, c.block_id`,
        [start, bio, today]
      ),
    ])
    const ofLink = group(facts.rows)
    const ofPage = group(views.rows)
    const byDay = (counts: Counts): Counts =>
      Object.fromEntries(
        Object.entries(counts).sort(([a], [b]) => a.localeCompare(b))
      )
    return {
      about: ABOUT,
      domain,
      overview,
      links: links.rows.map(({ id, ...link }) => {
        const devices = ofLink(id, "device")
        const daily = byDay(ofLink(id, "daily"))
        const bots = devices.Bot ?? 0
        return {
          ...link,
          clicks: Math.max(0, sum(daily) - bots),
          bots,
          uniques: sum(ofLink(id, "uniques")),
          daily,
          addresses: ofLink(id, "addresses"),
          sources: ofLink(id, "sources"),
          countries: ofLink(id, "country"),
          referrers: ofLink(id, "referrer"),
          devices,
          variants: ofLink(id, "variant"),
          places: ofLink(id, "place"),
          conversions: ofLink(id, "conversion"),
        }
      }),
      bio_pages: bio
        ? pages.rows.map(({ id, slug, name }) => {
            const daily = byDay(ofPage(id, "daily"))
            return {
              slug,
              name,
              views: sum(daily),
              uniques: sum(ofPage(id, "uniques")),
              daily,
              sources: ofPage(id, "source"),
              devices: ofPage(id, "device"),
              countries: ofPage(id, "country"),
              blocks: blocks.rows
                .filter(({ page_id }) => page_id === id)
                .map(({ type, title, clicks }) => ({ type, title, clicks })),
            }
          })
        : null,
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
