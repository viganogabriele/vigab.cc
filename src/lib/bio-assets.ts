import type { Pool, PoolClient } from "pg"

export const BIO_ASSET_TYPES = {
  webp: "image/webp",
  png: "image/png",
  jpg: "image/jpeg",
} as const

/** Longest side of an upload: small files can hold pictures of any size. */
export const MAX_IMAGE_SIDE = 4096
/** Decoders refuse anything larger, also when it was uploaded before the limit. */
export const MAX_IMAGE_PIXELS = MAX_IMAGE_SIDE ** 2

type BioAssetType = keyof typeof BIO_ASSET_TYPES

/** Identify an upload from its first bytes, never from what the client says. */
export function bioAssetType(data: Buffer): BioAssetType | null {
  if (
    data.toString("latin1", 0, 4) === "RIFF" &&
    data.toString("latin1", 8, 12) === "WEBP"
  )
    return "webp"
  if (data.toString("latin1", 0, 8) === "\x89PNG\r\n\x1a\n") return "png"
  if (data.toString("latin1", 0, 3) === "\xff\xd8\xff") return "jpg"
  return null
}

type Db = Pick<Pool | PoolClient, "query">

/** Names of the uploads in use, also when written with their full address. */
const USED_NAMES = `SELECT substring(url FROM '/bio-assets/(u-[\\w-]+\\.\\w+)')
 FROM (SELECT avatar_url AS url FROM bio_pages
 UNION ALL SELECT image_url FROM bio_blocks
 UNION ALL SELECT look->>'second' FROM bio_blocks
 UNION ALL SELECT look->>'third' FROM bio_blocks
 UNION ALL SELECT look->>'phone_image' FROM bio_blocks
 UNION ALL SELECT og_image FROM urls) AS images`
const IS_USED = `(name IN (${USED_NAMES})) IS TRUE`

/**
 * Delete the uploads that nothing has shown for a day, and note which ones
 * stopped or started being used. The day of grace covers editors still open,
 * and undoing a change that was already saved.
 */
export async function purgeUnusedAssets(db: Db) {
  await db.query(
    `DELETE FROM bio_assets
 WHERE unused_since < now() - interval '1 day' AND NOT ${IS_USED}`
  )
  await db.query(
    `UPDATE bio_assets
 SET unused_since = CASE WHEN unused_since IS NULL THEN now() END
 WHERE (unused_since IS NULL) <> ${IS_USED}`
  )
}

/**
 * Call it before saving images. Without it, an upload noted as unused long ago
 * would have no day of grace left when it is replaced again.
 */
export async function keepAssets(
  db: Db,
  urls: readonly (string | null | undefined)[]
) {
  const names = urls.flatMap(
    (url) => url?.match(/\/bio-assets\/(u-[\w-]+\.\w+)/)?.[1] ?? []
  )
  if (names.length)
    await db.query(
      `UPDATE bio_assets SET unused_since = NULL
 WHERE unused_since IS NOT NULL AND name = ANY($1::text[])`,
      [names]
    )
}
