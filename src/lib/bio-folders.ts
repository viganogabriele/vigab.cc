import type { Pool, PoolClient } from "pg"

/*
 * The projects of the bio pages, as folders of the editor. Everything here,
 * except the reading, runs in a transaction that called `lockFolders()` first.
 */

/**
 * One change of folders and places at a time, so each starts from what the one
 * before left. Take it before any row, or two changes can block each other.
 */
export const lockFolders = (client: PoolClient) =>
  client.query("SELECT pg_advisory_xact_lock(hashtext('bio_folders'))")

/** Those with a place first, then by name. */
export async function readFolders(db: Pool | PoolClient): Promise<string[]> {
  const { rows } = await db.query<{ name: string }>(
    `SELECT name FROM (
       SELECT name, position FROM bio_folders
       UNION ALL SELECT project, NULL FROM bio_pages WHERE slug IS NOT NULL AND project IS NOT NULL
     ) f GROUP BY name ORDER BY MIN(position) NULLS LAST, lower(name), name`
  )
  return rows.map(({ name }) => name)
}

/** A folder stays when its last page leaves, until it is removed. */
export const keepFolders = (
  client: PoolClient,
  slugs: string[],
  project: string | null = null
) =>
  client.query(
    `INSERT INTO bio_folders (name)
     SELECT project FROM bio_pages WHERE slug = ANY($1::text[]) AND project IS NOT NULL
     UNION SELECT $2::text WHERE $2::text IS NOT NULL
     ON CONFLICT DO NOTHING`,
    [slugs, project]
  )

/** Gives the folders the order of `names`, and makes those that are new. */
export const orderFolders = (client: PoolClient, names: string[]) =>
  client.query(
    `INSERT INTO bio_folders (name, position)
     SELECT name, place FROM unnest($1::text[]) WITH ORDINALITY o(name, place)
     ON CONFLICT (name) DO UPDATE SET position = EXCLUDED.position`,
    [names]
  )

/** Puts a folder before another one, or last when that one is not there. */
export async function placeFolder(
  client: PoolClient,
  name: string,
  before: string | null
) {
  const others = (await readFolders(client)).filter((other) => other !== name)
  const index = before === null ? -1 : others.indexOf(before)
  await orderFolders(
    client,
    others.toSpliced(index < 0 ? others.length : index, 0, name)
  )
}

/** The pages of a project in order; `null` for those without one. */
export async function readFolderPages(
  client: PoolClient,
  project: string | null
): Promise<string[]> {
  const { rows } = await client.query<{ slug: string }>(
    `SELECT slug FROM bio_pages
     WHERE slug IS NOT NULL AND project IS NOT DISTINCT FROM $1
     ORDER BY position, slug`,
    [project]
  )
  return rows.map(({ slug }) => slug)
}

/** Puts pages in a project, all together before the one at `index`. */
export async function placePages(
  client: PoolClient,
  slugs: string[],
  project: string | null,
  others: string[],
  index = others.length
) {
  await client.query(
    `UPDATE bio_pages p SET project = $2, position = o.place
     FROM unnest($1::text[]) WITH ORDINALITY o(slug, place) WHERE p.slug = o.slug`,
    [others.toSpliced(index, 0, ...slugs), project]
  )
}
