import { createHmac, randomBytes } from "node:crypto"
import { after } from "next/server"
import type { Pool } from "pg"
import { env } from "@/env"
import { getPool } from "./db"
import { ownHosts } from "./domains"
import { safeFetch } from "./safe-fetch"
import type { WebhookRecord } from "./schemas"
import type { CreateWebhookInput, WebhookEvent } from "./validations"

/** Minutes before each new attempt; after the last one the event is dropped. */
const RETRY_MINUTES = [1, 5, 30, 120, 360, 1440, 1440]
/** Marks a sent event that must never be sent again; see `once`. */
const SENT = 99

/** What an event says. `text` is one sentence for chats. */
export interface EventPayload {
  text: string
  /** Page about it: a short link or the dashboard. */
  url?: string
  data: Record<string, unknown>
}

/** The request each service understands; anything else gets signed JSON. */
export function webhookRequest(
  target: string,
  secret: string,
  event: string,
  { text, url, data }: EventPayload,
  now = new Date()
): { url: string; headers: Record<string, string>; body: string } {
  const { hostname, pathname, searchParams } = new URL(target)
  const line = url ? `${text}\n${url}` : text
  const json = { "Content-Type": "application/json" }
  if (hostname === "hooks.slack.com" || pathname.startsWith("/hooks/"))
    // Also Mattermost and Rocket.Chat, which copy the format of Slack.
    return { url: target, headers: json, body: JSON.stringify({ text: line }) }
  if (/(^|\.)discord(app)?\.com$/.test(hostname))
    return {
      url: target,
      headers: json,
      body: JSON.stringify({ content: line, allowed_mentions: { parse: [] } }),
    }
  if (hostname === "api.telegram.org")
    return {
      url: target,
      headers: json,
      body: JSON.stringify({
        chat_id: searchParams.get("chat_id"),
        text: line,
      }),
    }
  if (/^ntfy\./.test(hostname))
    return {
      url: target,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        Title: env.DOMAIN || "vigab.cc",
        ...(url && { Click: url }),
      },
      body: text,
    }
  const body = JSON.stringify({
    event,
    sent_at: now.toISOString(),
    text,
    url,
    data,
  })
  const timestamp = String(Math.floor(now.getTime() / 1000))
  return {
    url: target,
    headers: {
      ...json,
      "X-Vigab-Event": event,
      "X-Vigab-Timestamp": timestamp,
      "X-Vigab-Signature": `sha256=${createHmac("sha256", secret)
        .update(`${timestamp}.${body}`)
        .digest("hex")}`,
    },
    body,
  }
}

/** Sends events to other services, with a queue in the database. */
export class WebhookService {
  private pool: Pool
  private fetcher: typeof safeFetch

  constructor(opts?: { pool?: Pool; fetcher?: typeof safeFetch }) {
    this.pool = opts?.pool ?? getPool()
    this.fetcher = opts?.fetcher ?? safeFetch
  }

  async list(): Promise<WebhookRecord[]> {
    const { rows } = await this.pool.query(
      `SELECT id, url, events, created_at, last_at, last_status, last_error,
         (SELECT COUNT(*)::int FROM webhook_deliveries
           WHERE webhook_id = w.id AND attempts < ${SENT}) AS waiting
       FROM webhooks w ORDER BY id`
    )
    return rows
  }

  /** The secret, which signs the requests, is returned only here. */
  async create({ url, events }: CreateWebhookInput) {
    const secret = `whs_${randomBytes(24).toString("base64url")}`
    const { rows } = await this.pool.query(
      `INSERT INTO webhooks (url, events, secret) VALUES ($1, $2, $3)
       RETURNING id, url, events, created_at, last_at, last_status, last_error, 0 AS waiting`,
      [url, events, secret]
    )
    return { secret, record: rows[0] as WebhookRecord }
  }

  async remove(id: number): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      "DELETE FROM webhooks WHERE id = $1",
      [id]
    )
    return (rowCount ?? 0) > 0
  }

  /** Send a sample now and say what came back. Null if it does not exist. */
  async test(id: number) {
    const { rows } = await this.pool.query(
      "SELECT id, url, secret FROM webhooks WHERE id = $1",
      [id]
    )
    if (!rows[0]) return null
    return this.send(rows[0], "test", {
      text: `This is a test message from ${env.DOMAIN}.`,
      url: `https://${env.DOMAIN}/admin`,
      data: {},
    })
  }

  /** Whether anybody listens, to skip the work of building an event. */
  async listens(event: WebhookEvent): Promise<boolean> {
    const { rows } = await this.pool.query(
      "SELECT 1 FROM webhooks WHERE $1 = ANY(events) LIMIT 1",
      [event]
    )
    return rows.length > 0
  }

  /** Queue an event. With `once`, the same key is never sent twice. */
  async emit(event: WebhookEvent, payload: EventPayload, once?: string) {
    await this.pool.query(
      `INSERT INTO webhook_deliveries (webhook_id, event, payload, once_key)
       SELECT id, $1::text, $2, $3 FROM webhooks WHERE $1::text = ANY(events)
       ON CONFLICT DO NOTHING`,
      [event, JSON.stringify(payload), once?.slice(0, 120) ?? null]
    )
  }

  /** Deliver what is due. Runs that overlap never take the same event. */
  async flush({ budgetMs = 15_000 } = {}): Promise<number> {
    const deadline = Date.now() + budgetMs
    const SEND_TIMEOUT_MS = 8_000
    let sent = 0
    let claimed = false
    // Only claim a new batch while a full send timeout fits in the remaining
    // budget, since each claimed batch increments `attempts` immediately.
    while (
      deadline - Date.now() >= SEND_TIMEOUT_MS ||
      (!claimed && budgetMs < SEND_TIMEOUT_MS && Date.now() < deadline)
    ) {
      claimed = true
      // The next attempt is planned before sending, so an instance that dies
      // in between loses nothing.
      const { rows } = await this.pool.query(
        `UPDATE webhook_deliveries d SET attempts = d.attempts + 1,
           next_at = now() + interval '1 minute'
             * ($1::int[])[LEAST(d.attempts + 1, ${RETRY_MINUTES.length})]
         FROM webhooks w
         WHERE w.id = d.webhook_id AND d.id IN (
           SELECT id FROM webhook_deliveries
           WHERE next_at <= now() AND attempts < ${SENT}
           ORDER BY next_at LIMIT 10 FOR UPDATE SKIP LOCKED)
         RETURNING d.id, d.event, d.payload, d.attempts, d.once_key,
           w.id AS webhook_id, w.url, w.secret`,
        [RETRY_MINUTES]
      )
      if (!rows.length) break
      await Promise.all(
        rows.map(async (row) => {
          const { ok } = await this.send(
            { id: row.webhook_id, url: row.url, secret: row.secret },
            row.event,
            row.payload,
            SEND_TIMEOUT_MS
          )
          if (ok) sent++
          if (!ok && row.attempts <= RETRY_MINUTES.length) return
          if (row.once_key)
            await this.pool.query(
              `UPDATE webhook_deliveries SET attempts = ${SENT}, payload = '{}',
                 next_at = now() + interval '60 days' WHERE id = $1`,
              [row.id]
            )
          else
            await this.pool.query(
              "DELETE FROM webhook_deliveries WHERE id = $1",
              [row.id]
            )
        })
      )
    }
    return sent
  }

  /** Forget the events that were kept only to not send them again. */
  async purge() {
    await this.pool.query(
      `DELETE FROM webhook_deliveries WHERE attempts = ${SENT} AND next_at < now()`
    )
  }

  private async send(
    hook: { id: number; url: string; secret: string },
    event: string,
    payload: EventPayload,
    timeoutMs = 8_000
  ): Promise<{ ok: boolean; status: number | null; error: string | null }> {
    let status: number | null = null
    let error: string | null = null
    try {
      const request = webhookRequest(hook.url, hook.secret, event, payload)
      const response = await this.fetcher(request.url, {
        method: "POST",
        body: request.body,
        blockedHosts: ownHosts(),
        headers: {
          ...request.headers,
          "Content-Length": String(Buffer.byteLength(request.body)),
          "User-Agent": `vigab-webhooks (+https://${env.DOMAIN})`,
        },
        timeoutMs,
        maxRedirects: 0,
      })
      status = response.status
      if (status < 200 || status >= 300) error = `Answered ${status}`
    } catch (failure) {
      const { message } = failure as Error
      error = message === "This address is not allowed" ? message : "No answer"
    }
    await this.pool.query(
      `UPDATE webhooks SET last_at = now(), last_status = $2, last_error = $3
       WHERE id = $1`,
      [hook.id, status, error]
    )
    return { ok: error === null, status, error }
  }
}

export const webhookService = new WebhookService()

/** Run after the response where there is one, else right away. Never throws. */
export function afterResponse(run: () => Promise<unknown>) {
  const safely = () =>
    run().catch((error) => console.error("A background task failed:", error))
  try {
    after(safely)
  } catch {
    void safely()
  }
}

/**
 * Tell the webhooks about something, without making the caller wait. The
 * payload is built later: whatever fails here, the change is already saved.
 */
export function notify(event: WebhookEvent, payload: () => EventPayload) {
  afterResponse(async () => {
    if (!(await webhookService.listens(event))) return
    await webhookService.emit(event, payload())
    await webhookService.flush()
  })
}

/** Retry what failed, where the server keeps running between requests. */
export function startWebhookTimer() {
  setInterval(() => {
    webhookService
      .flush()
      .catch(() => console.error("Failed to deliver webhooks"))
  }, 60_000).unref()
}
