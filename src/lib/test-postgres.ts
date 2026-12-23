import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs"
import { resolve } from "node:path"
import { PGlite } from "@electric-sql/pglite"
import type { Pool } from "pg"
import { afterAll, beforeAll } from "vitest"
import { DATABASE_BOOTSTRAP_SQL } from "./db-schema"

/**
 * An empty PostgreSQL. Creating one takes seconds, so the first test that needs
 * it leaves a copy in `node_modules/.cache` for all the others. The copy never
 * holds our schema, and another version of PGlite makes its own.
 */
async function openEmptyDatabase() {
  const modules = resolve(process.cwd(), "node_modules")
  const { version } = JSON.parse(
    readFileSync(resolve(modules, "@electric-sql/pglite/package.json"), "utf8")
  ) as { version: string }
  const copy = resolve(modules, `.cache/pglite-${version}.tar`)
  if (existsSync(copy))
    return new PGlite({ loadDataDir: new Blob([readFileSync(copy)]) })

  const fresh = new PGlite()
  await fresh.waitReady
  const dump = await fresh.dumpDataDir("none")
  // Renamed only when complete: other test files may be looking for it.
  const partial = `${copy}.${process.pid}`
  mkdirSync(resolve(modules, ".cache"), { recursive: true })
  writeFileSync(partial, Buffer.from(await dump.arrayBuffer()))
  renameSync(partial, copy)
  return fresh
}

// One isolated PostgreSQL instance per test file. These tests run sequentially.
const db = await openEmptyDatabase()
beforeAll(async () => {
  await db.waitReady
}, 30000)
afterAll(() => db.close())

/** Changes with every table, column, constraint, index, trigger or function. */
const CATALOG = `SELECT md5(string_agg(part, ';' ORDER BY part)) AS sum FROM (
  SELECT attrelid::regclass || attname || atttypid || atttypmod || attnotnull || attisdropped AS part
    FROM pg_attribute JOIN pg_class c ON c.oid = attrelid WHERE relnamespace = 'public'::regnamespace
  UNION ALL SELECT conrelid::regclass || pg_get_constraintdef(oid) FROM pg_constraint WHERE connamespace = 'public'::regnamespace
  UNION ALL SELECT pg_get_expr(adbin, adrelid) || adrelid FROM pg_attrdef
  UNION ALL SELECT pg_get_triggerdef(oid) || tgenabled::text FROM pg_trigger WHERE NOT tgisinternal
  UNION ALL SELECT oid::text || prosrc FROM pg_proc WHERE pronamespace = 'public'::regnamespace
) parts`
const catalog = async () =>
  (await db.query<{ sum: string }>(CATALOG)).rows[0].sum

/** The schema that was created last, and how the database looked with it. */
let created: { schema: string; catalog: string; tables: string } | undefined

export async function resetDatabase(schema = DATABASE_BOOTSTRAP_SQL) {
  // Creating everything again is slow, so tables are only emptied, unless a
  // test asks for another schema or changed this one.
  if (created?.schema === schema && created.catalog === (await catalog())) {
    if (created.tables)
      await db.exec(`TRUNCATE ${created.tables} RESTART IDENTITY CASCADE`)
  } else {
    await db.exec("DROP SCHEMA public CASCADE; CREATE SCHEMA public;")
    await db.exec(schema)
    const { rows } = await db.query<{ names: string | null }>(
      "SELECT string_agg(oid::regclass::text, ', ') AS names FROM pg_class WHERE relkind = 'r' AND relnamespace = 'public'::regnamespace"
    )
    created = {
      schema,
      catalog: await catalog(),
      tables: rows[0].names ?? "",
    }
  }
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      // Several statements; answers with one result for each, like `pg`.
      if (sql.startsWith(DATABASE_BOOTSTRAP_SQL)) return db.exec(sql)
      const result = await db.query(sql, params)
      return { ...result, rowCount: result.affectedRows ?? result.rows.length }
    },
    release: () => {},
  }
  return { ...client, connect: async () => client } as unknown as Pool
}

/** The click counters stored on a link and its aliases. */
export async function storedClicks(pool: Pool, urlId: number) {
  const url = await pool.query("SELECT * FROM urls WHERE id = $1", [urlId])
  const aliases = await pool.query(
    "SELECT * FROM url_aliases WHERE url_id = $1 ORDER BY created_at, id",
    [urlId]
  )
  return {
    urlClickCount: url.rows[0].click_count as number,
    urlLastClickedAt: url.rows[0].last_clicked_at as Date | null,
    aliases: aliases.rows as {
      alias_code: string
      click_count: number
      last_clicked_at: Date | null
    }[],
  }
}
