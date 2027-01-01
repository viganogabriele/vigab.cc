/** Columns of `urls` whose changes are kept in `link_changes`. */
export const TRACKED_LINK_COLUMNS = [
  "original_url",
  "short_code",
  "targets",
  "variants",
  "notice",
  "active_from",
  "expires_at",
  "fallback_url",
  "backup_url",
  "max_clicks",
  "og_title",
  "og_description",
  "og_image",
  "project",
  "notes",
  "archived_at",
  "track_conversions",
] as const

/** Runs after the tables of links and of the bio exist. */
export const PLATFORM_SCHEMA_SQL = `
  -- Codes can hold a path ("events/2027") and, on another domain, its name
  -- ("go.example.com:promo"). Making a VARCHAR longer does not rewrite rows, but
  -- it is refused once the trigger below uses the column.
  DO $do$ BEGIN
    IF EXISTS (
      SELECT 1 FROM pg_attribute WHERE attrelid = 'urls'::regclass
        AND attname = 'short_code' AND atttypmod < 160 + 4
    ) THEN
      ALTER TABLE urls ALTER COLUMN short_code TYPE VARCHAR(160);
      ALTER TABLE url_aliases ALTER COLUMN alias_code TYPE VARCHAR(160);
    END IF;
  END $do$;

  ALTER TABLE urls ADD COLUMN IF NOT EXISTS project VARCHAR(50);
  ALTER TABLE urls ADD COLUMN IF NOT EXISTS notes TEXT;
  -- Archived links keep working; the list leaves them out.
  ALTER TABLE urls ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ;
  -- Traffic split: [{"name": "A", "url": "...", "weight": 50}]
  ALTER TABLE urls ADD COLUMN IF NOT EXISTS variants JSONB NOT NULL DEFAULT '[]'::jsonb;
  -- Page shown before the redirect
  ALTER TABLE urls ADD COLUMN IF NOT EXISTS notice JSONB;
  -- Opened instead of the destination while the daily check finds it broken
  ALTER TABLE urls ADD COLUMN IF NOT EXISTS backup_url TEXT;
  ALTER TABLE urls ADD COLUMN IF NOT EXISTS track_conversions BOOLEAN NOT NULL DEFAULT FALSE;
  CREATE INDEX IF NOT EXISTS idx_urls_project ON urls(project) WHERE project IS NOT NULL;

  -- What changed in a link, by whom. No foreign key: deleted links stay here,
  -- with everything needed to bring them back.
  CREATE TABLE IF NOT EXISTS link_changes (
    id         SERIAL PRIMARY KEY,
    url_id     INTEGER NOT NULL,
    short_code VARCHAR(160) NOT NULL,
    kind       VARCHAR(8) NOT NULL
      CONSTRAINT link_changes_kind_chk CHECK (kind IN ('updated', 'deleted')),
    actor      VARCHAR(140),
    changed_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    before     JSONB NOT NULL,
    after      JSONB NOT NULL DEFAULT '{}'::jsonb,
    UNIQUE (url_id, changed_at, kind)
  );
  CREATE INDEX IF NOT EXISTS idx_link_changes_at ON link_changes(changed_at);

  -- A trigger, so that no way of writing a link can forget the history.
  CREATE OR REPLACE FUNCTION record_link_change() RETURNS trigger
  LANGUAGE plpgsql AS $fn$
  DECLARE
    was JSONB;
    now_is JSONB;
  BEGIN
    IF TG_OP = 'DELETE' THEN
      INSERT INTO link_changes (url_id, short_code, kind, actor, before)
      VALUES (OLD.id, OLD.short_code, 'deleted',
        NULLIF(current_setting('vigab.actor', TRUE), ''),
        to_jsonb(OLD) || jsonb_build_object(
          'tags', (SELECT COALESCE(jsonb_agg(tag_name), '[]') FROM url_tags WHERE url_id = OLD.id),
          'aliases', (SELECT COALESCE(jsonb_agg(alias_code), '[]') FROM url_aliases WHERE url_id = OLD.id)))
      ON CONFLICT DO NOTHING;
      RETURN OLD;
    END IF;
    SELECT jsonb_object_agg(o.key, o.value), jsonb_object_agg(o.key, n.value)
    INTO was, now_is
    FROM jsonb_each(to_jsonb(OLD)) o JOIN jsonb_each(to_jsonb(NEW)) n USING (key)
    WHERE o.value IS DISTINCT FROM n.value
      AND o.key IN (${TRACKED_LINK_COLUMNS.map((name) => `'${name}'`).join(", ")});
    IF OLD.password_hash IS DISTINCT FROM NEW.password_hash THEN
      was := COALESCE(was, '{}') || jsonb_build_object('has_password', OLD.password_hash IS NOT NULL);
      now_is := COALESCE(now_is, '{}') || jsonb_build_object('has_password', NEW.password_hash IS NOT NULL);
    END IF;
    IF was IS NOT NULL THEN
      INSERT INTO link_changes AS c (url_id, short_code, kind, actor, before, after)
      VALUES (NEW.id, NEW.short_code, 'updated',
        NULLIF(current_setting('vigab.actor', TRUE), ''), was, now_is)
      -- One save can take several statements: keep the oldest and newest values.
      ON CONFLICT (url_id, changed_at, kind) DO UPDATE SET
        short_code = EXCLUDED.short_code,
        before = EXCLUDED.before || c.before,
        after = c.after || EXCLUDED.after;
    END IF;
    RETURN NULL;
  END $fn$;
  -- Counting a click sets none of these columns, so it does not run this.
  CREATE OR REPLACE TRIGGER link_updated
    AFTER UPDATE OF ${TRACKED_LINK_COLUMNS.join(", ")}, password_hash ON urls
    FOR EACH ROW EXECUTE FUNCTION record_link_change();
  CREATE OR REPLACE TRIGGER link_deleted
    BEFORE DELETE ON urls FOR EACH ROW EXECUTE FUNCTION record_link_change();

  -- Addresses that people asked for and that lead nowhere
  CREATE TABLE IF NOT EXISTS missing_codes (
    code     VARCHAR(160) PRIMARY KEY,
    hits     INTEGER NOT NULL DEFAULT 1,
    last_day DATE NOT NULL
  );

  -- One printed code each: a poster, a badge, a slide. "style" is its look.
  CREATE TABLE IF NOT EXISTS qr_codes (
    id         SERIAL PRIMARY KEY,
    url_id     INTEGER NOT NULL REFERENCES urls(id) ON DELETE CASCADE,
    key        VARCHAR(40) NOT NULL,
    label      VARCHAR(80) NOT NULL,
    style      JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (url_id, key)
  );

  -- Things done on our own sites after a click, added up by day
  CREATE TABLE IF NOT EXISTS link_conversions (
    url_id      INTEGER NOT NULL REFERENCES urls(id) ON DELETE CASCADE,
    variant     VARCHAR(40) NOT NULL DEFAULT '',
    event       VARCHAR(40) NOT NULL,
    bucket_date DATE NOT NULL,
    total       INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (url_id, bucket_date, event, variant)
  );

  -- Named choices to use again: campaign fields, QR styles, bio looks
  CREATE TABLE IF NOT EXISTS presets (
    kind       VARCHAR(8) NOT NULL
      CONSTRAINT presets_kind_chk CHECK (kind IN ('utm', 'qr', 'look')),
    name       VARCHAR(60) NOT NULL,
    data       JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (kind, name)
  );

  -- PDFs and slides, served from /files/<name>
  CREATE TABLE IF NOT EXISTS files (
    name       VARCHAR(40) PRIMARY KEY,
    filename   VARCHAR(140) NOT NULL,
    data       BYTEA NOT NULL
      CONSTRAINT files_size_chk CHECK (octet_length(data) <= 3145728),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS webhooks (
    id          SERIAL PRIMARY KEY,
    url         TEXT NOT NULL,
    events      TEXT[] NOT NULL,
    secret      VARCHAR(80) NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    last_at     TIMESTAMPTZ,
    last_status INTEGER,
    last_error  TEXT
  );
  CREATE TABLE IF NOT EXISTS webhook_deliveries (
    id         SERIAL PRIMARY KEY,
    webhook_id INTEGER NOT NULL REFERENCES webhooks(id) ON DELETE CASCADE,
    event      VARCHAR(40) NOT NULL,
    payload    JSONB NOT NULL,
    attempts   INTEGER NOT NULL DEFAULT 0,
    next_at    TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    -- An event that must be sent once, such as "expires soon"
    once_key   VARCHAR(120),
    UNIQUE (webhook_id, once_key)
  );
  CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_next ON webhook_deliveries(next_at);

  -- Read-only reports for people without an account. The address holds a random
  -- token, of which only the hash is stored.
  CREATE TABLE IF NOT EXISTS shared_reports (
    id         SERIAL PRIMARY KEY,
    token_hash CHAR(64) NOT NULL UNIQUE,
    name       VARCHAR(80) NOT NULL,
    project    VARCHAR(50),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at TIMESTAMPTZ
  );

  -- Bio: changes kept apart from the page visitors see, and who can open it
  ALTER TABLE bio_pages ADD COLUMN IF NOT EXISTS project VARCHAR(50);
  -- Place among the pages of its project; 0 until someone moves it by hand
  ALTER TABLE bio_pages ADD COLUMN IF NOT EXISTS position INTEGER NOT NULL DEFAULT 0;
  -- The projects as folders of the editor: their order, and those still empty
  CREATE TABLE IF NOT EXISTS bio_folders (
    name     VARCHAR(50) PRIMARY KEY,
    position INTEGER
  );
  ALTER TABLE bio_pages ADD COLUMN IF NOT EXISTS visibility VARCHAR(8) NOT NULL DEFAULT 'public'
    CONSTRAINT bio_pages_visibility_chk CHECK (visibility IN ('public', 'unlisted'));
  ALTER TABLE bio_pages ADD COLUMN IF NOT EXISTS password_hash TEXT;
  -- {"url": "...", "until": "..."}: the page leads there for a while
  ALTER TABLE bio_pages ADD COLUMN IF NOT EXISTS takeover JSONB;
  -- Whether /avatar-png gives the photo without background of the main page
  ALTER TABLE bio_pages ADD COLUMN IF NOT EXISTS cutout_public BOOLEAN NOT NULL DEFAULT FALSE;
  ALTER TABLE bio_pages ADD COLUMN IF NOT EXISTS draft JSONB;
  ALTER TABLE bio_pages ADD COLUMN IF NOT EXISTS draft_token VARCHAR(40);
  ALTER TABLE bio_pages ADD COLUMN IF NOT EXISTS publish_at TIMESTAMPTZ;
  ALTER TABLE bio_blocks ADD COLUMN IF NOT EXISTS extra JSONB;

  CREATE TABLE IF NOT EXISTS bio_versions (
    id       SERIAL PRIMARY KEY,
    page_id  INTEGER NOT NULL REFERENCES bio_pages(id) ON DELETE CASCADE,
    saved_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    actor    VARCHAR(140),
    document JSONB NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_bio_versions_page ON bio_versions(page_id, id);

  -- Like url_password_attempts, for bio pages
  CREATE TABLE IF NOT EXISTS bio_password_attempts (
    page_id      INTEGER NOT NULL REFERENCES bio_pages(id) ON DELETE CASCADE,
    visitor      VARCHAR(64) NOT NULL,
    window_start TIMESTAMPTZ NOT NULL,
    attempts     INTEGER NOT NULL DEFAULT 1,
    PRIMARY KEY (page_id, visitor, window_start)
  );
`
