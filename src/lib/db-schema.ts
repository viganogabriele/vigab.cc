import { ANALYTICS_SCHEMA_SQL } from "./analytics-schema"
import { BIO_SCHEMA_SQL } from "./bio-schema"
import { PLATFORM_SCHEMA_SQL } from "./platform-schema"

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
  -- Altering a table needs an exclusive lock. If that waits for a long read, such
  -- as a pg_dump, every later query on the table waits behind it, so give up
  -- instead: the script is one transaction and changes nothing when it fails.
  SET LOCAL lock_timeout = '5s';

  -- A click locks this table first and urls last. Lock it before urls here too, so
  -- that clicks in progress can finish: in the opposite order the two deadlock,
  -- and either the click or this script fails. Keep it first.
  ALTER TABLE IF EXISTS daily_unique_click_dedup
    DROP COLUMN IF EXISTS id, DROP COLUMN IF EXISTS created_at;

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

  -- Online window, click limit and password. NULL means "no restriction".
  -- limited_clicks counts only the clicks taken since the limit was set.
  ALTER TABLE urls ADD COLUMN IF NOT EXISTS active_from TIMESTAMPTZ;
  ALTER TABLE urls ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ;
  ALTER TABLE urls ADD COLUMN IF NOT EXISTS fallback_url TEXT;
  ALTER TABLE urls ADD COLUMN IF NOT EXISTS max_clicks INTEGER
    CONSTRAINT urls_max_clicks_chk CHECK (max_clicks > 0);
  ALTER TABLE urls ADD COLUMN IF NOT EXISTS limited_clicks INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE urls ADD COLUMN IF NOT EXISTS password_hash TEXT;

  -- Last check of the destination by the daily job. check_error is NULL when it
  -- answered; check_failures counts the failed checks in a row.
  ALTER TABLE urls ADD COLUMN IF NOT EXISTS checked_at TIMESTAMPTZ;
  ALTER TABLE urls ADD COLUMN IF NOT EXISTS check_status INTEGER;
  ALTER TABLE urls ADD COLUMN IF NOT EXISTS check_error TEXT;
  ALTER TABLE urls ADD COLUMN IF NOT EXISTS check_failures INTEGER NOT NULL DEFAULT 0;

  -- Card shown to link preview crawlers, and other destinations by country and
  -- device: [{"countries": ["IT"], "devices": ["Mobile"], "url": "..."}].
  ALTER TABLE urls ADD COLUMN IF NOT EXISTS og_title VARCHAR(200);
  ALTER TABLE urls ADD COLUMN IF NOT EXISTS og_description VARCHAR(300);
  ALTER TABLE urls ADD COLUMN IF NOT EXISTS og_image TEXT;
  ALTER TABLE urls ADD COLUMN IF NOT EXISTS targets JSONB NOT NULL DEFAULT '[]'::jsonb;

  -- API tokens. Only the SHA-256 of a token is stored; revoking deletes the row.
  CREATE TABLE IF NOT EXISTS api_tokens (
    id SERIAL PRIMARY KEY,
    name VARCHAR(80) NOT NULL,
    token_hash CHAR(64) NOT NULL UNIQUE,
    hint CHAR(4) NOT NULL,
    scopes TEXT[] NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at TIMESTAMPTZ,
    last_used_at TIMESTAMPTZ
  );

  -- Password rate limit, in 15-minute windows. visitor is a rotating daily
  -- HMAC of the IP, or 'all' for the total of the link. Purged after a day.
  CREATE TABLE IF NOT EXISTS url_password_attempts (
    url_id INTEGER NOT NULL REFERENCES urls(id) ON DELETE CASCADE,
    visitor VARCHAR(64) NOT NULL,
    window_start TIMESTAMPTZ NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 1,
    PRIMARY KEY (url_id, visitor, window_start)
  );

  -- The admin account of sites without an OpenID Connect provider: one row.
  -- Until the account exists, setup_nonce is half of the code that creates it
  -- (the other half is SESSION_SECRET). session_key changes with the password.
  CREATE TABLE IF NOT EXISTS local_admin (
    id SMALLINT PRIMARY KEY DEFAULT 1
      CONSTRAINT local_admin_single_chk CHECK (id = 1),
    setup_nonce VARCHAR(64),
    username VARCHAR(60),
    password_hash VARCHAR(255),
    session_key VARCHAR(64),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT local_admin_complete_chk CHECK (password_hash IS NULL
      OR (username IS NOT NULL AND session_key IS NOT NULL))
  );

  -- Like url_password_attempts, for signing in and for the setup code.
  CREATE TABLE IF NOT EXISTS local_login_attempts (
    kind VARCHAR(10) NOT NULL,
    visitor VARCHAR(64) NOT NULL,
    window_start TIMESTAMPTZ NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 1,
    PRIMARY KEY (kind, visitor, window_start)
  );

  CREATE INDEX IF NOT EXISTS idx_created_at ON urls(created_at);
  CREATE INDEX IF NOT EXISTS idx_updated_at ON urls(updated_at);
  CREATE INDEX IF NOT EXISTS idx_is_starred ON urls(is_starred);
  -- Without an index on click_count, counting a click can update the row in place
  -- (HOT) and does not have to write to every index. Sorting links needs none.
  DROP INDEX IF EXISTS idx_click_count;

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

  -- Move any legacy single-tag values into url_tags. Clearing them keeps a tag
  -- that is removed later from coming back the next time this runs.
  INSERT INTO url_tags (url_id, tag_name)
  SELECT id, tag FROM urls WHERE tag IS NOT NULL
  ON CONFLICT DO NOTHING;
  UPDATE urls SET tag = NULL WHERE tag IS NOT NULL;

  ${ANALYTICS_SCHEMA_SQL}
  ${PLATFORM_SCHEMA_SQL}
`
