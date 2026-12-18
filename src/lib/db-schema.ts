import { ANALYTICS_SCHEMA_SQL } from "./analytics-schema"
import { BIO_SCHEMA_SQL } from "./bio-schema"

/**
 * Consolidated, idempotent database bootstrap DDL.
 *
 * Combining all schema creation, compatibility column additions, indexes, the
 * legacy `urls.tag -> url_tags` backfill, and analytics tables into a single
 * multi-statement SQL script lets PostgreSQL execute cold-start initialization
 * in one round-trip instead of 6 sequential queries, and lets `PGlite` tests
 * spin up the exact same schema.
 */
export const DATABASE_BOOTSTRAP_SQL = `
  CREATE TABLE IF NOT EXISTS urls (
    id SERIAL PRIMARY KEY,
    is_custom BOOLEAN NOT NULL DEFAULT FALSE,
    original_url TEXT NOT NULL,
    short_code VARCHAR(25) UNIQUE NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    click_count INTEGER DEFAULT 0,
    is_starred BOOLEAN NOT NULL DEFAULT FALSE,
    tag VARCHAR(50) DEFAULT NULL,
    last_clicked_at TIMESTAMP WITH TIME ZONE DEFAULT NULL
  );

  ${BIO_SCHEMA_SQL}

  -- Compatibility additions for databases created before these columns existed
  ALTER TABLE urls ADD COLUMN IF NOT EXISTS is_starred BOOLEAN NOT NULL DEFAULT FALSE;
  ALTER TABLE urls ADD COLUMN IF NOT EXISTS tag VARCHAR(50) DEFAULT NULL;
  ALTER TABLE urls ADD COLUMN IF NOT EXISTS last_clicked_at TIMESTAMP WITH TIME ZONE DEFAULT NULL;

  CREATE INDEX IF NOT EXISTS idx_created_at ON urls(created_at);
  CREATE INDEX IF NOT EXISTS idx_updated_at ON urls(updated_at);
  CREATE INDEX IF NOT EXISTS idx_click_count ON urls(click_count);
  CREATE INDEX IF NOT EXISTS idx_is_starred ON urls(is_starred);

  CREATE TABLE IF NOT EXISTS url_aliases (
    id SERIAL PRIMARY KEY,
    url_id INTEGER NOT NULL REFERENCES urls(id) ON DELETE CASCADE,
    alias_code VARCHAR(25) UNIQUE NOT NULL,
    click_count INTEGER DEFAULT 0 NOT NULL,
    last_clicked_at TIMESTAMP WITH TIME ZONE DEFAULT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
  );

  ALTER TABLE url_aliases ADD COLUMN IF NOT EXISTS click_count INTEGER DEFAULT 0 NOT NULL;
  ALTER TABLE url_aliases ADD COLUMN IF NOT EXISTS last_clicked_at TIMESTAMP WITH TIME ZONE DEFAULT NULL;

  CREATE INDEX IF NOT EXISTS idx_alias_url_id_created_at ON url_aliases(url_id, created_at);

  CREATE TABLE IF NOT EXISTS url_tags (
    url_id INTEGER NOT NULL REFERENCES urls(id) ON DELETE CASCADE,
    tag_name VARCHAR(50) NOT NULL,
    PRIMARY KEY (url_id, tag_name)
  );
  CREATE INDEX IF NOT EXISTS idx_url_tags_tag_name ON url_tags(tag_name);

  -- Migrate any legacy single-tag values into url_tags (idempotent)
  INSERT INTO url_tags (url_id, tag_name)
  SELECT id, tag FROM urls WHERE tag IS NOT NULL
  ON CONFLICT DO NOTHING;

  ${ANALYTICS_SCHEMA_SQL}
`
