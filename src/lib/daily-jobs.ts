import { revalidateBio } from "./bio-cache"
import { notifyPublished } from "./bio-events"
import { bioService } from "./bio-service"
import { getPool } from "./db"
import { historyService } from "./history-service"
import { insightsService } from "./insights-service"
import { checkLinks } from "./link-checker"
import { siteUrl } from "./site"
import { revalidateUrlCodes } from "./url-cache"
import { displayCode, makeAliasUrl } from "./utils"
import { webhookService } from "./webhook-service"

const MILESTONES = [100, 1_000, 10_000, 100_000, 1_000_000]

const shortUrl = (code: string) => makeAliasUrl(siteUrl(), code)

/** Links that go offline within three days; each date is announced once. */
async function remindExpiring() {
  const { rows } = await getPool().query<{
    id: number
    short_code: string
    expires_at: Date
  }>(
    `SELECT id, short_code, expires_at FROM urls
     WHERE archived_at IS NULL AND expires_at > now()
       AND expires_at < now() + interval '3 days' ORDER BY expires_at LIMIT 200`
  )
  for (const { id, short_code, expires_at } of rows)
    await webhookService.emit(
      "link.expiring",
      {
        text: `Link ${displayCode(short_code)} goes offline on ${expires_at.toISOString().slice(0, 16).replace("T", " ")} UTC.`,
        url: shortUrl(short_code),
        data: { short_code, expires_at: expires_at.toISOString() },
      },
      `expiring:${id}:${expires_at.toISOString()}`
    )
}

/** Round numbers of clicks passed since yesterday. */
async function celebrateMilestones() {
  const { rows } = await getPool().query<{
    id: number
    short_code: string
    now: number
    before: number
  }>(
    `SELECT u.id, u.short_code, u.click_count AS now,
       u.click_count - COALESCE(SUM(b.clicks_count), 0)::int AS before
     FROM urls u JOIN click_analytics_buckets b ON b.url_id = u.id
       AND b.alias_id = -1 AND b.bucket_type = 'day' AND b.bucket_start > now() - interval '2 days'
     WHERE u.click_count >= $1 GROUP BY u.id`,
    [MILESTONES[0]]
  )
  for (const { id, short_code, now, before } of rows) {
    const reached = MILESTONES.findLast((n) => now >= n && before < n)
    if (reached)
      await webhookService.emit(
        "link.milestone",
        {
          text: `Link ${displayCode(short_code)} has passed ${reached.toLocaleString("en")} clicks.`,
          url: shortUrl(short_code),
          data: { short_code, milestone: reached, clicks: now },
        },
        `milestone:${id}:${reached}`
      )
  }
}

/** One summary for each week, sent with the first run from Monday on. */
async function sendWeeklyReport(now = new Date()) {
  const monday = new Date(now)
  monday.setUTCDate(now.getUTCDate() - ((now.getUTCDay() + 6) % 7))
  const week = monday.toISOString().slice(0, 10)
  const { totals, links, health } = await insightsService.getOverview({
    days: 7,
    at: new Date(monday.getTime() - 86_400_000),
  })
  const change = totals.previous
    ? ` (${totals.clicks >= totals.previous ? "+" : ""}${Math.round((totals.clicks / totals.previous - 1) * 100)}%)`
    : ""
  const top = links
    .slice(0, 5)
    .map(({ short_code, clicks }) => `${displayCode(short_code)} ${clicks}`)
    .join(", ")
  await webhookService.emit(
    "report.weekly",
    {
      text: [
        `Last week: ${totals.clicks} clicks${change}, ${totals.scans} QR scans, ${totals.views} bio page views.`,
        top && `Most opened: ${top}.`,
        health.broken && `${health.broken} links are broken.`,
      ]
        .filter(Boolean)
        .join("\n"),
      url: `${siteUrl()}/admin`,
      data: { totals, links: links.slice(0, 5), health },
    },
    `weekly:${week}`
  )
}

/**
 * Everything that happens once a day. One failure does not stop the rest.
 * Cached pages and links can only be refreshed while answering a request:
 * outside of one they follow within an hour, when their entry expires.
 */
export async function runDailyJobs({ inRequest = true } = {}) {
  const jobs = {
    history: () => historyService.purge(),
    webhooks: () => webhookService.purge(),
    expiring: remindExpiring,
    milestones: celebrateMilestones,
    // The visitors of a scheduled page see it on time; this only stores it.
    bio: async () => {
      for (const slug of await bioService.publishDue()) notifyPublished(slug)
    },
    weekly: async () => {
      if (await webhookService.listens("report.weekly"))
        await sendWeeklyReport()
    },
  }
  for (const [name, job] of Object.entries(jobs))
    await job().catch((error) =>
      console.error(`The daily job "${name}" failed:`, error)
    )
  const result = await checkLinks({
    budgetMs: 35_000,
    onChange: async ({ state, shortCode, codes, url, error }) => {
      // A broken link can have a spare destination.
      if (inRequest) revalidateUrlCodes(codes)
      await webhookService.emit(`link.${state}`, {
        text:
          state === "broken"
            ? `Link ${displayCode(shortCode)} is broken: ${url} (${error}).`
            : `Link ${displayCode(shortCode)} works again.`,
        url: shortUrl(shortCode),
        data: { short_code: shortCode, original_url: url, error },
      })
    },
  }).catch((error) => {
    console.error('The daily job "checkLinks" failed:', error)
    return null
  })
  if (inRequest) revalidateBio()
  await webhookService.flush({ budgetMs: 10_000 }).catch(() => {
    console.error("Failed to deliver webhooks")
  })
  return result
}

/**
 * Servers that run all the time need no cron job. Running it more often than
 * once a day, after a restart or with a cron job too, does no harm: links are
 * checked again only after 20 hours, and every message is sent once.
 */
export function startDailyJobs(run = () => runDailyJobs({ inRequest: false })) {
  const safely = () =>
    run().catch((error) => console.error("The daily jobs failed:", error))
  setTimeout(safely, 5 * 60_000).unref()
  setInterval(safely, 86_400_000).unref()
}
