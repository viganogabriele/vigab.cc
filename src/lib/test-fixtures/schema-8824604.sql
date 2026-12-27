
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

  
CREATE TABLE IF NOT EXISTS bio_pages (
  id            SERIAL PRIMARY KEY,
  is_root       BOOLEAN NOT NULL DEFAULT FALSE,
  is_published  BOOLEAN NOT NULL DEFAULT FALSE,
  layout_mode   VARCHAR(8)  NOT NULL DEFAULT 'bento'
    CONSTRAINT bio_pages_layout_chk CHECK (layout_mode IN ('bento', 'list')),
  theme_preset  VARCHAR(24) NOT NULL DEFAULT 'minimal-dark'
    CONSTRAINT bio_pages_theme_chk CHECK (theme_preset IN
      ('minimal-dark', 'clean-light', 'warm-editorial', 'frosted-glass', 'neo-brutal', 'terminal', 'synthwave', 'forest', 'ember', 'liquid', 'horizon', 'headline', 'pearl', 'ambient', 'polinetwork', 'bento', 'liquid-glass', 'spatial', 'ticket', 'gabriele', 'prism', 'vinyl', 'helix', 'tide', 'eclipse', 'spectrum', 'hologram', 'cosmos', 'orbit', 'keycap', 'chrome', 'arcade', 'lava', 'desktop')),
  accent_color  CHAR(7)
    CONSTRAINT bio_pages_accent_chk CHECK (accent_color ~ '^#[0-9a-fA-F]{6}$'),
  lang          VARCHAR(8)   NOT NULL DEFAULT 'it',
  display_name  VARCHAR(100) NOT NULL,
  badge_text    VARCHAR(80),
  bio           TEXT NOT NULL DEFAULT ''
    CONSTRAINT bio_pages_bio_len_chk CHECK (char_length(bio) <= 500),
  avatar_url    TEXT,
  avatar_alt    VARCHAR(140) NOT NULL DEFAULT '',
  style         JSONB NOT NULL DEFAULT '{}'::jsonb,
  vcard         JSONB,
  -- NULL for the main page, which lives at /
  slug          VARCHAR(25),
  -- The texts in a second language
  translation   JSONB,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Al massimo una pagina radice
CREATE UNIQUE INDEX IF NOT EXISTS idx_bio_pages_single_root
  ON bio_pages (is_root) WHERE is_root;

CREATE TABLE IF NOT EXISTS bio_blocks (
  id          SERIAL PRIMARY KEY,
  page_id     INTEGER NOT NULL REFERENCES bio_pages(id) ON DELETE CASCADE,
  block_type  VARCHAR(16) NOT NULL
    CONSTRAINT bio_blocks_type_chk CHECK (block_type IN
      ('link', 'section', 'text', 'social', 'copy', 'image',
       'embed', 'countdown', 'feed', 'contributions', 'location', 'stats', 'now', 'tech',
       'activity', 'terminal', 'experience',
       'faq', 'gallery', 'list', 'event', 'qr',
       'carousel', 'compare', 'scratch', 'marquee')),
  bento_size  VARCHAR(4) NOT NULL DEFAULT '2x1'
    CONSTRAINT bio_blocks_size_chk CHECK (bento_size IN ('1x1', '2x1', '1x2', '2x2', '4x1', '2x0', '4x0')),
  position    INTEGER NOT NULL,
  is_active   BOOLEAN NOT NULL DEFAULT TRUE,
  is_featured BOOLEAN NOT NULL DEFAULT FALSE,
  starts_at   TIMESTAMPTZ,
  ends_at     TIMESTAMPTZ,
  url_id      INTEGER CONSTRAINT bio_blocks_url_fk REFERENCES urls(id) ON DELETE RESTRICT,
  direct_url  TEXT,
  title       VARCHAR(80)  NOT NULL DEFAULT '',
  subtitle    VARCHAR(140),
  content     TEXT
    CONSTRAINT bio_blocks_content_len_chk CHECK (content IS NULL OR char_length(content) <= 1000),
  icon_key    VARCHAR(40),
  image_url   TEXT,
  image_alt   VARCHAR(140),
  color       CHAR(7)
    CONSTRAINT bio_blocks_color_chk CHECK (color ~ '^#[0-9a-fA-F]{6}$'),
  -- What this card does differently from the page
  look        JSONB,
  event_at    TIMESTAMPTZ,
  -- When an experience took place, in free words
  period      VARCHAR(60),
  translation JSONB,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT bio_blocks_schedule_chk
    CHECK (starts_at IS NULL OR ends_at IS NULL OR ends_at > starts_at),
  -- Un blocco non può avere due destinazioni
  CONSTRAINT bio_blocks_single_target_chk
    CHECK (url_id IS NULL OR direct_url IS NULL),
  -- link e social devono avere una destinazione
  CONSTRAINT bio_blocks_target_required_chk
    CHECK (block_type NOT IN ('link', 'social') OR url_id IS NOT NULL OR direct_url IS NOT NULL),
  -- section, text e copy non hanno destinazione
  CONSTRAINT bio_blocks_target_forbidden_chk
    CHECK (block_type NOT IN ('section', 'text', 'copy') OR (url_id IS NULL AND direct_url IS NULL)),
  -- Riordino in un'unica transazione senza collisioni intermedie
  CONSTRAINT bio_blocks_position_uq
    UNIQUE (page_id, position) DEFERRABLE INITIALLY DEFERRED
);

-- Serve anche al controllo ON DELETE RESTRICT quando si cancella un URL
CREATE INDEX IF NOT EXISTS idx_bio_blocks_url_id ON bio_blocks (url_id);

-- Uploaded avatars and card images, served from /bio-assets/<name>
CREATE TABLE IF NOT EXISTS bio_assets (
  name        VARCHAR(40) PRIMARY KEY,
  data        BYTEA NOT NULL
    CONSTRAINT bio_assets_size_chk CHECK (octet_length(data) <= 1048576),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  -- Since when nothing shows it; NULL while in use or not looked at yet
  unused_since TIMESTAMPTZ
);

-- Aggregated page views; the dedup table holds rotating daily hashes only
CREATE TABLE IF NOT EXISTS bio_page_views (
  page_id      INTEGER NOT NULL REFERENCES bio_pages(id) ON DELETE CASCADE,
  bucket_date  DATE NOT NULL,
  views_count  INTEGER NOT NULL DEFAULT 0,
  unique_estimated_count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (page_id, bucket_date)
);
-- The same views by where they came from, kind of device and country
CREATE TABLE IF NOT EXISTS bio_view_dimensions (
  page_id      INTEGER NOT NULL REFERENCES bio_pages(id) ON DELETE CASCADE,
  bucket_date  DATE NOT NULL,
  dimension    VARCHAR(10) NOT NULL
    CONSTRAINT bio_view_dimensions_chk CHECK (dimension IN ('source', 'device', 'country')),
  value        VARCHAR(100) NOT NULL,
  views_count  INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (page_id, bucket_date, dimension, value)
);
CREATE TABLE IF NOT EXISTS bio_page_view_dedup (
  page_id      INTEGER NOT NULL REFERENCES bio_pages(id) ON DELETE CASCADE,
  bucket_date  DATE NOT NULL,
  daily_visitor_hash CHAR(64) NOT NULL,
  PRIMARY KEY (page_id, bucket_date, daily_visitor_hash)
);

-- Daily clicks per block, sent by the public page. block_id has no foreign key
-- so the page total survives a deleted block. is_direct marks clicks that did
-- not go through a short link, which counts its own clicks.
CREATE TABLE IF NOT EXISTS bio_block_clicks (
  page_id      INTEGER NOT NULL REFERENCES bio_pages(id) ON DELETE CASCADE,
  block_id     INTEGER NOT NULL,
  bucket_date  DATE NOT NULL,
  is_direct    BOOLEAN NOT NULL,
  clicks_count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (block_id, bucket_date, is_direct)
);

-- Compatibility changes for databases created before these options existed
ALTER TABLE bio_pages ADD COLUMN IF NOT EXISTS style JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE bio_pages ADD COLUMN IF NOT EXISTS vcard JSONB;
ALTER TABLE bio_blocks ADD COLUMN IF NOT EXISTS color CHAR(7)
  CONSTRAINT bio_blocks_color_chk CHECK (color ~ '^#[0-9a-fA-F]{6}$');
ALTER TABLE bio_pages DROP CONSTRAINT IF EXISTS bio_pages_theme_chk;
ALTER TABLE bio_pages ADD CONSTRAINT bio_pages_theme_chk CHECK (theme_preset IN
  ('minimal-dark', 'clean-light', 'warm-editorial', 'frosted-glass', 'neo-brutal', 'terminal', 'synthwave', 'forest', 'ember', 'liquid', 'horizon', 'headline', 'pearl', 'ambient', 'polinetwork', 'bento', 'liquid-glass', 'spatial', 'ticket', 'gabriele', 'prism', 'vinyl', 'helix', 'tide', 'eclipse', 'spectrum', 'hologram', 'cosmos', 'orbit', 'keycap', 'chrome', 'arcade', 'lava', 'desktop'));
ALTER TABLE bio_blocks DROP CONSTRAINT IF EXISTS bio_blocks_size_chk;
ALTER TABLE bio_blocks ADD CONSTRAINT bio_blocks_size_chk
  CHECK (bento_size IN ('1x1', '2x1', '1x2', '2x2', '4x1', '2x0', '4x0'));
ALTER TABLE bio_pages ADD COLUMN IF NOT EXISTS slug VARCHAR(25);
ALTER TABLE bio_pages ADD COLUMN IF NOT EXISTS translation JSONB;
ALTER TABLE bio_blocks ADD COLUMN IF NOT EXISTS event_at TIMESTAMPTZ;
ALTER TABLE bio_blocks ADD COLUMN IF NOT EXISTS translation JSONB;
ALTER TABLE bio_blocks ADD COLUMN IF NOT EXISTS period VARCHAR(60);
ALTER TABLE bio_blocks ADD COLUMN IF NOT EXISTS look JSONB;
ALTER TABLE bio_assets ADD COLUMN IF NOT EXISTS unused_since TIMESTAMPTZ;
CREATE UNIQUE INDEX IF NOT EXISTS idx_bio_pages_slug ON bio_pages (slug);
ALTER TABLE bio_pages DROP CONSTRAINT IF EXISTS bio_pages_slug_chk;
ALTER TABLE bio_pages ADD CONSTRAINT bio_pages_slug_chk
  CHECK (is_root = (slug IS NULL));
ALTER TABLE bio_blocks DROP CONSTRAINT IF EXISTS bio_blocks_type_chk;
ALTER TABLE bio_blocks ADD CONSTRAINT bio_blocks_type_chk
  CHECK (block_type IN ('link', 'section', 'text', 'social', 'copy', 'image',
       'embed', 'countdown', 'feed', 'contributions', 'location', 'stats', 'now', 'tech',
       'activity', 'terminal', 'experience',
       'faq', 'gallery', 'list', 'event', 'qr',
       'carousel', 'compare', 'scratch', 'marquee'));
ALTER TABLE bio_blocks DROP CONSTRAINT IF EXISTS bio_blocks_extra_types_chk;
ALTER TABLE bio_blocks ADD CONSTRAINT bio_blocks_extra_types_chk CHECK (
  (block_type NOT IN ('embed', 'feed') OR (direct_url IS NOT NULL AND url_id IS NULL))
  AND (block_type IN ('countdown', 'event')) = (event_at IS NOT NULL));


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
      AND o.key IN ('original_url', 'short_code', 'targets', 'variants', 'notice', 'active_from', 'expires_at', 'fallback_url', 'backup_url', 'max_clicks', 'og_title', 'og_description', 'og_image', 'project', 'notes', 'archived_at', 'track_conversions');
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
    AFTER UPDATE OF original_url, short_code, targets, variants, notice, active_from, expires_at, fallback_url, backup_url, max_clicks, og_title, og_description, og_image, project, notes, archived_at, track_conversions, password_hash ON urls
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

