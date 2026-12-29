/**
 * DDL for the privacy-preserving analytics tables. Kept in one place so the
 * startup migration (src/lib/db.ts) and the test harness create identical
 * schemas.
 *
 * All tables are AGGREGATE-ONLY: they hold no IP addresses, no User-Agent
 * strings, no full referrer addresses, and no per-user rows beyond a
 * short-lived, daily-rotating dedup hash. `alias_id` is a scope tag:
 *   -3 = QR source, -2 = bio source, -1 = the whole link, 0 = the primary short_code,
 *   >0 = a url_aliases.id.
 * The integer column accepts scope sentinels. Rows are still cleaned up
 * because url_id cascades on URL deletion.
 */
export const ANALYTICS_SCHEMA_SQL = `
  CREATE TABLE IF NOT EXISTS click_analytics_buckets (
    url_id INTEGER NOT NULL REFERENCES urls(id) ON DELETE CASCADE,
    alias_id INTEGER NOT NULL DEFAULT 0,
    bucket_type VARCHAR(5) NOT NULL,
    bucket_start TIMESTAMP WITH TIME ZONE NOT NULL,
    clicks_count INTEGER NOT NULL DEFAULT 0,
    unique_estimated_count INTEGER NOT NULL DEFAULT 0,
    updated_at TIMESTAMP WITH TIME ZONE, -- unused, see below
    UNIQUE (url_id, alias_id, bucket_type, bucket_start)
  );
  DROP INDEX IF EXISTS idx_click_buckets_url; -- the unique constraint starts with url_id too

  CREATE TABLE IF NOT EXISTS click_country_analytics (
    url_id INTEGER NOT NULL REFERENCES urls(id) ON DELETE CASCADE,
    alias_id INTEGER NOT NULL DEFAULT 0,
    bucket_date DATE NOT NULL,
    country_code VARCHAR(16) NOT NULL,
    clicks_count INTEGER NOT NULL DEFAULT 0,
    updated_at TIMESTAMP WITH TIME ZONE, -- unused, see below
    UNIQUE (url_id, alias_id, bucket_date, country_code)
  );
  DROP INDEX IF EXISTS idx_click_country_url; -- the unique constraint starts with url_id too

  -- Daily clicks per referring host name and per kind of device. The two are
  -- counted apart, so they cannot be combined into a description of a visitor.
  CREATE TABLE IF NOT EXISTS click_dimension_analytics (
    url_id INTEGER NOT NULL REFERENCES urls(id) ON DELETE CASCADE,
    alias_id INTEGER NOT NULL DEFAULT 0,
    bucket_date DATE NOT NULL,
    dimension VARCHAR(8) NOT NULL
      CONSTRAINT click_dimension_chk
        CHECK (dimension IN ('referrer', 'device', 'variant', 'place')),
    value VARCHAR(100) NOT NULL,
    clicks_count INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (url_id, alias_id, bucket_date, dimension, value)
  );

  -- 'variant' is the side of a split test, 'place' the printed QR code. Adding a
  -- check reads the whole table, so only databases with the old one do it.
  DO $do$ BEGIN
    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint WHERE conname = 'click_dimension_chk'
        AND conrelid = 'click_dimension_analytics'::regclass
        AND pg_get_constraintdef(oid) LIKE '%variant%'
    ) THEN
      ALTER TABLE click_dimension_analytics DROP CONSTRAINT IF EXISTS click_dimension_chk;
      ALTER TABLE click_dimension_analytics ADD CONSTRAINT click_dimension_chk
        CHECK (dimension IN ('referrer', 'device', 'variant', 'place'));
    END IF;
  END $do$;

  -- Short-lived dedup table: the ONLY place a (hashed) visitor identifier lives.
  -- daily_visitor_hash = HMAC-SHA256(secret, scope + UTC-date + IP + UA); it
  -- rotates every day and is purged after ~24-48h. No raw IP/UA is stored.
  CREATE TABLE IF NOT EXISTS daily_unique_click_dedup (
    url_id INTEGER NOT NULL REFERENCES urls(id) ON DELETE CASCADE,
    alias_id INTEGER NOT NULL DEFAULT 0,
    bucket_date DATE NOT NULL,
    daily_visitor_hash CHAR(64) NOT NULL,
    UNIQUE (url_id, alias_id, bucket_date, daily_visitor_hash)
  );
  CREATE INDEX IF NOT EXISTS idx_dedup_bucket_date ON daily_unique_click_dedup(bucket_date);
  -- Guard new indexes with pg_indexes checks so deploys do not acquire
  -- redundant SHARE locks on hot click tables once the indexes exist.
  DO $do$ BEGIN
    IF NOT EXISTS (
      SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'idx_click_buckets_overview'
    ) THEN
      CREATE INDEX idx_click_buckets_overview
        ON click_analytics_buckets(bucket_start)
        WHERE alias_id IN (-1, -2, -3) AND bucket_type = 'day';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'idx_country_analytics_link_date'
    ) THEN
      CREATE INDEX idx_country_analytics_link_date
        ON click_country_analytics(bucket_date)
        WHERE alias_id = -1;
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'idx_click_dim_link_date'
    ) THEN
      CREATE INDEX idx_click_dim_link_date
        ON click_dimension_analytics(bucket_date)
        WHERE alias_id = -1;
    END IF;
  END $do$;

  -- Columns of databases created before they were removed from the tables above.
  -- The 32-bit id sequences advanced on every click, also without a new row, and
  -- no click could be recorded once one of them ran out. created_at held the
  -- exact time of a click, while only its bucket may be stored. The ones of
  -- daily_unique_click_dedup are dropped at the start of db-schema.ts.
  ALTER TABLE click_analytics_buckets
    DROP COLUMN IF EXISTS id, DROP COLUMN IF EXISTS created_at;
  ALTER TABLE click_country_analytics
    DROP COLUMN IF EXISTS id, DROP COLUMN IF EXISTS created_at;

  -- TODO in the next release: DROP COLUMN updated_at on both tables, here and in
  -- their CREATE TABLE. Nothing writes it any more, but the release before this
  -- one still does, and it keeps running while this script upgrades the database.
  -- Without the column every click it records would be lost.
  ALTER TABLE click_analytics_buckets ALTER COLUMN updated_at DROP DEFAULT;
  ALTER TABLE click_country_analytics ALTER COLUMN updated_at DROP DEFAULT;
`
