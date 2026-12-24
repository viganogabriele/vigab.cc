import type { Pool, QueryResult } from "pg"
import { beforeEach, describe, expect, it, vi } from "vitest"
import {
  buildPoolConfig,
  ensureDatabaseInitialized,
  initializeDatabaseWithRetry,
  retryDatabaseInitialization,
} from "./db"
import { DATABASE_BOOTSTRAP_SQL } from "./db-schema"
import { resetDatabase } from "./test-postgres"
import { UrlService } from "./url-service"

const globalForDb = globalThis as typeof globalThis & {
  __dbInitPromise?: Promise<void>
}

describe("buildPoolConfig", () => {
  it("tunes pool limits tightly for Vercel serverless", () => {
    const cfg = buildPoolConfig({
      dbUrl: "postgres://user:pass@ep-cool.neon.tech/db",
      isServerless: true,
    })
    expect(cfg.connectionString).toBe(
      "postgres://user:pass@ep-cool.neon.tech/db"
    )
    expect(cfg.max).toBe(5)
    expect(cfg.idleTimeoutMillis).toBe(5_000)
    expect(cfg.connectionTimeoutMillis).toBe(10_000)
    expect(cfg.allowExitOnIdle).toBe(true)
  })

  it("uses standard settings for long-running Node servers", () => {
    const cfg = buildPoolConfig({
      host: "localhost",
      port: 5432,
      user: "postgres",
      password: "secret",
      database: "vigab",
      isServerless: false,
    })
    expect(cfg.host).toBe("localhost")
    expect(cfg.port).toBe(5432)
    expect(cfg.database).toBe("vigab")
    expect(cfg.max).toBe(10)
    expect(cfg.idleTimeoutMillis).toBe(30_000)
    expect(cfg.connectionTimeoutMillis).toBe(10_000)
    expect(cfg.allowExitOnIdle).toBe(false)
  })
})

describe("DATABASE_BOOTSTRAP_SQL & ensureDatabaseInitialized", () => {
  beforeEach(() => {
    globalForDb.__dbInitPromise = undefined
  })

  it("initializes cleanly, is idempotent, and migrates legacy urls.tag rows", async () => {
    const pool = await resetDatabase()
    await pool.query(
      "INSERT INTO urls (original_url, short_code, tag) VALUES ($1, $2, $3)",
      ["https://example.com", "legacy", "work"]
    )

    // Re-running bootstrap is safe and backfills legacy tags into url_tags
    await ensureDatabaseInitialized(pool)

    const tags = await pool.query(
      "SELECT tag_name FROM url_tags WHERE url_id = (SELECT id FROM urls WHERE short_code = $1)",
      ["legacy"]
    )
    expect(tags.rows).toEqual([{ tag_name: "work" }])
  })

  it("does not bring back a legacy tag that was removed", async () => {
    const pool = await resetDatabase()
    const urls = new UrlService({ pool })
    const { id } = await urls.createShortUrl("https://example.com", "legacy")
    await pool.query("UPDATE urls SET tag = 'work' WHERE id = $1", [id])
    const tags = async () => (await urls.getUrlByShortCode("legacy"))?.tags

    await pool.query(DATABASE_BOOTSTRAP_SQL)
    expect(await tags()).toEqual(["work"])
    await urls.removeTag(id, "work")
    await pool.query(DATABASE_BOOTSTRAP_SQL)
    expect(await tags()).toEqual([])
  })

  it("memoizes successful initialization and retries after a transient failure", async () => {
    let calls = 0
    const flakyPool = {
      query: async () => {
        calls += 1
        if (calls === 1) throw new Error("neon waking up")
        return { rows: [], rowCount: 0 }
      },
    } as unknown as Pool

    await expect(ensureDatabaseInitialized(flakyPool)).rejects.toThrow(
      "neon waking up"
    )
    // Second call retries because the failed promise was cleared
    await ensureDatabaseInitialized(flakyPool)
    // Third call reuses the memoized resolved promise
    await ensureDatabaseInitialized(flakyPool)
    expect(calls).toBe(2)
  })

  it("retries startup initialization a bounded number of times", async () => {
    let calls = 0
    const pool = {
      query: async () => {
        calls += 1
        if (calls < 3) throw new Error("still waking up")
        return { rows: [], rowCount: 0 }
      },
    } as unknown as Pool
    await initializeDatabaseWithRetry({ pool, attempts: 4, baseDelayMs: 0 })
    expect(calls).toBe(3)

    globalForDb.__dbInitPromise = undefined
    let failures = 0
    const downPool = {
      query: async () => {
        failures += 1
        throw new Error("down")
      },
    } as unknown as Pool
    await expect(
      initializeDatabaseWithRetry({
        pool: downPool,
        attempts: 2,
        baseDelayMs: 0,
      })
    ).rejects.toThrow("down")
    expect(failures).toBe(2)
  })

  it("waits at most 5 seconds for a lock, only inside the bootstrap", async () => {
    const pool = await resetDatabase()
    const timeout = async () => (await pool.query("SHOW lock_timeout")).rows
    expect(await timeout()).toEqual([{ lock_timeout: "0" }])
    for (let run = 0; run < 2; run++) {
      const results = (await pool.query(
        `${DATABASE_BOOTSTRAP_SQL}; SHOW lock_timeout`
      )) as unknown as QueryResult[]
      expect(results.at(-1)?.rows).toEqual([{ lock_timeout: "5s" }])
      expect(await timeout()).toEqual([{ lock_timeout: "0" }])
    }
  })

  it("locks the first table of a click before all others", () => {
    const altered = DATABASE_BOOTSTRAP_SQL.match(
      /(?:ALTER|CREATE) TABLE (?:IF (?:NOT )?EXISTS )?\w+/
    )
    expect(altered?.[0]).toBe("ALTER TABLE IF EXISTS daily_unique_click_dedup")
  })

  it("keeps retrying in the background until the bootstrap succeeds", async () => {
    vi.useFakeTimers()
    const log = vi.spyOn(console, "error").mockImplementation(() => {})
    let calls = 0
    const pool = {
      query: async () => {
        calls += 1
        if (calls < 3) throw new Error("lock timeout")
        return { rows: [], rowCount: 0 }
      },
    } as unknown as Pool
    retryDatabaseInitialization({ pool, delayMs: 60_000 })
    expect(calls).toBe(0)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(calls).toBe(1)
    await vi.advanceTimersByTimeAsync(600_000)
    expect(calls).toBe(3)
    expect(log).toHaveBeenCalledTimes(2)
    expect(log.mock.calls[0][0]).toContain("DATABASE NOT INITIALIZED")
    log.mockRestore()
    vi.useRealTimers()
  })
})
