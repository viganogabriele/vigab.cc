import type { Pool } from "pg"
import { env } from "@/env"
import { getPool } from "./db"
import { ownHosts } from "./domains"
import { BROKEN_AFTER } from "./link-access"
import { BlockedUrlError, safeFetch } from "./safe-fetch"

export interface LinkCheck {
  status: number | null
  /** Null when the destination answered, or when it cannot be checked. */
  error: string | null
  /** True when the caller's budget ran out before a decisive answer. */
  inconclusive?: true
}

const CONCURRENCY = 30
/**
 * A busy site answers 503, which would count as a failure of its links. Ten is
 * what one site could get before, when ten checks ran at once in all.
 */
const MAX_PER_HOST = 10
const TIMEOUT_MS = 8_000
/** For a site that already let `HEAD` time out. */
const RETRY_TIMEOUT_MS = 4_000
const TIMED_OUT = "Timed out"

/**
 * Only answers that mean "this page is gone". Sites often refuse automated
 * requests with 401, 403 or 429, or with codes outside the standard such as
 * 999, while the page works fine in a browser.
 */
function statusError(status: number): string | null {
  if (status === 404 || status === 410) return "Page not found"
  return status >= 500 && status <= 599 ? "Server error" : null
}

function networkError(error: unknown): string {
  const { name, code = "" } = error as { name?: string; code?: string }
  if (name === "AbortError" || name === "TimeoutError" || code === "ETIMEDOUT")
    return TIMED_OUT
  if (code === "ENOTFOUND") return "Domain not found"
  if (code === "ECONNREFUSED") return "Connection refused"
  if (/CERT|SSL|TLS|SIGNATURE/.test(code)) return "Invalid certificate"
  return "Could not connect"
}

/** Check that a destination still answers. Never throws. */
export async function checkLink(
  url: string,
  fetcher: typeof safeFetch = safeFetch,
  maxTimeoutMs = TIMEOUT_MS + RETRY_TIMEOUT_MS
): Promise<LinkCheck> {
  const started = Date.now()
  const attempt = async (
    method: "HEAD" | "GET",
    timeoutMs = TIMEOUT_MS
  ): Promise<LinkCheck> => {
    const budget = maxTimeoutMs - (Date.now() - started)
    if (budget <= 0) return { status: null, error: null, inconclusive: true }
    const capped = budget < timeoutMs
    try {
      const { status } = await fetcher(url, {
        method,
        timeoutMs: Math.min(timeoutMs, budget),
        // Our own links would count a visit, or use up a one-time link.
        blockedHosts: ownHosts(),
        headers: {
          Accept: "text/html,*/*",
          "User-Agent": `Mozilla/5.0 (compatible; LinkCheck/1.0; +https://${env.DOMAIN})`,
        },
      })
      return { status, error: statusError(status) }
    } catch (error) {
      if (error instanceof BlockedUrlError) return { status: null, error: null }
      const err = networkError(error)
      if (capped && err === TIMED_OUT)
        return { status: null, error: null, inconclusive: true }
      return { status: null, error: err }
    }
  }
  const head = await attempt("HEAD")
  if (head.inconclusive) return head
  const needsGet = Boolean(head.error) || head.status === 405
  if (!needsGet) return head
  // Many servers do not implement HEAD properly, or never answer it.
  if (head.error === TIMED_OUT) return attempt("GET", RETRY_TIMEOUT_MS)
  return attempt("GET")
}

/** A destination that stopped or started answering. */
export interface LinkHealthChange {
  state: "broken" | "recovered"
  shortCode: string
  /** Every address of the link. */
  codes: string[]
  url: string
  error: string | null
}

/**
 * Check the links that were checked least recently, until all are done or the
 * time is over. The next run continues from where this one stopped.
 */
export async function checkLinks({
  pool = getPool(),
  budgetMs = 40_000,
  check = checkLink,
  onChange,
}: {
  pool?: Pool
  budgetMs?: number
  check?: (url: string) => Promise<LinkCheck>
  onChange?: (change: LinkHealthChange) => Promise<void>
} = {}) {
  const deadline = Date.now() + budgetMs
  const { rows } = await pool.query<{ id: number; original_url: string }>(
    `SELECT id, original_url FROM urls
     WHERE (expires_at IS NULL OR expires_at > now())
       AND (checked_at IS NULL OR checked_at < now() - interval '20 hours')
     ORDER BY checked_at NULLS FIRST, id LIMIT 2000`
  )
  const queue = rows.map((row) => ({
    ...row,
    host: URL.parse(row.original_url)?.hostname ?? "",
  }))
  const active = new Map<string, number>()
  const count = (host: string) => active.get(host) ?? 0
  /** The first link whose host has room; links made together share a host. */
  const take = () => {
    const index = queue.findIndex(({ host }) => count(host) < MAX_PER_HOST)
    return index < 0 ? undefined : queue.splice(index, 1)[0]
  }
  let checked = 0
  let failed = 0
  const worker = async () => {
    // A worker that finds only full hosts can stop: the workers busy with
    // those hosts take the rest of their links.
    for (let link = take(); link; link = take()) {
      const leftMs = deadline - Date.now()
      if (
        leftMs <= 0 ||
        (check === checkLink && leftMs < TIMEOUT_MS + RETRY_TIMEOUT_MS)
      )
        return
      const { id, original_url, host } = link
      active.set(host, count(host) + 1)
      const { status, error, inconclusive } =
        check === checkLink
          ? await checkLink(
              original_url,
              safeFetch,
              Math.min(TIMEOUT_MS + RETRY_TIMEOUT_MS, leftMs)
            )
          : await check(original_url)
      active.set(host, count(host) - 1)
      if (inconclusive) return
      // Skipped if the destination was changed in the meantime, or if another
      // run stored a result: one day must not count as two failures.
      const { rows: saved } = await pool.query<{
        was: number
        now: number
        codes: string[]
      }>(
        `WITH old AS (SELECT id AS old_id, check_failures AS was FROM urls WHERE id = $1)
         UPDATE urls SET checked_at = now(), check_status = $3, check_error = $4,
           check_failures = CASE WHEN $4::text IS NULL THEN 0 ELSE check_failures + 1 END
         FROM old WHERE id = old_id AND original_url = $2
           AND (checked_at IS NULL OR checked_at < now() - interval '20 hours')
         RETURNING was, check_failures AS now, ARRAY[short_code::text]
           || ARRAY(SELECT alias_code::text FROM url_aliases WHERE url_id = urls.id) AS codes`,
        [id, original_url, status, error]
      )
      const [change] = saved
      if (
        change &&
        onChange &&
        change.was >= BROKEN_AFTER !== change.now >= BROKEN_AFTER
      )
        await onChange({
          state: change.now >= BROKEN_AFTER ? "broken" : "recovered",
          shortCode: change.codes[0],
          codes: change.codes,
          url: original_url,
          error,
        })
      checked++
      if (error) failed++
      if (Date.now() >= deadline) return
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker))
  return { checked, failed, remaining: rows.length - checked }
}
