import { PGlite } from "@electric-sql/pglite"
import type { Pool } from "pg"
import { afterAll, beforeAll } from "vitest"
import { DATABASE_BOOTSTRAP_SQL } from "./db-schema"

// One isolated PostgreSQL instance per test file. These tests run sequentially.
const db = new PGlite()
beforeAll(async () => {
  await db.waitReady
}, 30000)
afterAll(() => db.close())
export async function resetDatabase() {
  await db.exec("DROP SCHEMA public CASCADE; CREATE SCHEMA public;")
  await db.exec(DATABASE_BOOTSTRAP_SQL)
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      if (sql === DATABASE_BOOTSTRAP_SQL) return db.exec(sql)
      const result = await db.query(sql, params)
      return { ...result, rowCount: result.affectedRows ?? result.rows.length }
    },
    release: () => {},
  }
  return { ...client, connect: async () => client } as unknown as Pool
}
