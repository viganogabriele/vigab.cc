import { Pool, type PoolConfig } from "pg"
import { env } from "@/env"
import { DATABASE_BOOTSTRAP_SQL } from "./db-schema"

const globalForDb = globalThis as typeof globalThis & {
  __pgPool?: Pool
  __dbInitPromise?: Promise<void>
}

export interface BuildPoolConfigInput {
  dbUrl?: string
  host?: string
  port?: number
  user?: string
  password?: string
  database?: string
  isServerless: boolean
}

/**
 * Build a `pg.PoolConfig` tuned for either Vercel serverless functions
 * (smaller pool, shorter idle timeout so scale-to-zero Postgres can sleep and
 * concurrent functions do not exhaust connections) or long-running Node
 * servers (Docker / self-hosted).
 */
export function buildPoolConfig(input: BuildPoolConfigInput): PoolConfig {
  const connection: PoolConfig = input.dbUrl
    ? { connectionString: input.dbUrl }
    : {
        host: input.host,
        port: input.port,
        user: input.user,
        password: input.password,
        database: input.database,
      }

  return {
    ...connection,
    max: input.isServerless ? 5 : 10,
    idleTimeoutMillis: input.isServerless ? 5_000 : 30_000,
    connectionTimeoutMillis: 10_000,
    allowExitOnIdle: input.isServerless,
  }
}

export function getPool(): Pool {
  if (!globalForDb.__pgPool) {
    const pool = new Pool(
      buildPoolConfig({
        dbUrl: env.DB_URL,
        host: env.DB_HOST,
        port: env.DB_PORT,
        user: env.DB_USER,
        password: env.DB_PASS,
        database: env.DB_NAME,
        isServerless: Boolean(process.env.VERCEL),
      })
    )
    // Prevent unhandled 'error' events from crashing Node when a serverless
    // Postgres instance (e.g. Neon) closes an idle socket on scale-to-zero.
    pool.on("error", (err) => {
      console.error("Unexpected idle PostgreSQL client error:", err)
    })
    globalForDb.__pgPool = pool
  }
  return globalForDb.__pgPool
}

/**
 * Run idempotent schema bootstrap once per process (and across HMR reloads in
 * dev). Concurrent callers share the same in-flight promise; failures clear
 * the cached promise so a subsequent attempt can recover.
 */
export async function ensureDatabaseInitialized(
  pool: Pool = getPool()
): Promise<void> {
  if (!globalForDb.__dbInitPromise) {
    globalForDb.__dbInitPromise = pool
      .query(DATABASE_BOOTSTRAP_SQL)
      .then(() => {
        console.log("Database initialized and migrated successfully")
      })
      .catch((error) => {
        globalForDb.__dbInitPromise = undefined
        throw error
      })
  }
  return globalForDb.__dbInitPromise
}

/**
 * Startup bootstrap with a bounded retry, so a transient failure (e.g. a
 * scale-to-zero Postgres still waking up) is not accepted as a finished
 * startup that leaves a legacy schema without its compatibility columns.
 * Throws the last error once every attempt has failed.
 */
export async function initializeDatabaseWithRetry({
  pool = getPool(),
  attempts = 4,
  baseDelayMs = 1_000,
}: {
  pool?: Pool
  attempts?: number
  baseDelayMs?: number
} = {}): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      await ensureDatabaseInitialized(pool)
      return
    } catch (error) {
      if (attempt >= attempts) throw error
      console.error(
        `Database initialization failed (attempt ${attempt}/${attempts}), retrying`
      )
      await new Promise((resolve) =>
        setTimeout(resolve, baseDelayMs * 2 ** (attempt - 1))
      )
    }
  }
}

/**
 * Keep trying in the background after startup gave up, so that a server does
 * not run on an old schema until someone restarts it. Every failure is logged.
 */
export function retryDatabaseInitialization({
  pool = getPool(),
  delayMs = 60_000,
}: {
  pool?: Pool
  delayMs?: number
} = {}): void {
  setTimeout(() => {
    ensureDatabaseInitialized(pool).catch((error) => {
      console.error(
        `DATABASE NOT INITIALIZED: the schema may be outdated and features may fail. Trying again in ${delayMs / 1000} s.`,
        error
      )
      retryDatabaseInitialization({ pool, delayMs })
    })
  }, delayMs).unref()
}
