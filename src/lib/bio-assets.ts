import type { Pool, PoolClient } from "pg"

export const BIO_ASSET_TYPES = {
  webp: "image/webp",
  png: "image/png",
  jpg: "image/jpeg",
} as const

/** Largest image the table takes (`bio_assets_size_chk`). */
export const MAX_ASSET_BYTES = 1024 * 1024

/** Longest side of an upload: small files can hold pictures of any size. */
export const MAX_IMAGE_SIDE = 4096
/** Decoders refuse anything larger, also when it was uploaded before the limit. */
export const MAX_IMAGE_PIXELS = MAX_IMAGE_SIDE ** 2

/** Files sent as raw bytes. Vercel refuses bodies over 4.5 MB by itself. */
export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024
/** They are shrunk to this longest side, like those of the editor. */
export const UPLOAD_SIDE = 1400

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

/**
 * Names of the uploads in use, wherever an address can be written, also inside
 * JSON and also with the full address.
 */
const USED_NAMES = `SELECT (regexp_matches(text, '/bio-assets/(u-[\\w-]+\\.\\w+)', 'g'))[1]
 FROM (SELECT concat_ws(' ', avatar_url, avatar_cutout_url, draft::text) AS text FROM bio_pages
 UNION ALL SELECT concat_ws(' ', image_url, extra::text, look::text) FROM bio_blocks
 UNION ALL SELECT concat_ws(' ', og_image, notice::text) FROM urls
 UNION ALL SELECT document::text FROM bio_versions
 UNION ALL SELECT data::text FROM presets
 UNION ALL SELECT style::text FROM qr_codes) AS places`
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
 * would have no day of grace left when it is replaced again. The texts can be
 * addresses, or JSON with addresses inside.
 */
export async function keepAssets(
  db: Db,
  urls: readonly (string | null | undefined)[]
) {
  const names = urls.flatMap((text) =>
    [...(text ?? "").matchAll(/\/bio-assets\/(u-[\w-]+\.\w+)/g)].map(
      ([, name]) => name
    )
  )
  if (names.length)
    await db.query(
      `UPDATE bio_assets SET unused_since = NULL
 WHERE unused_since IS NOT NULL AND name = ANY($1::text[])`,
      [names]
    )
}
