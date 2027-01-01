import { BIO_BENTO_SIZES, BIO_THEMES } from "./validations"

const blockTypes = `'link', 'section', 'text', 'social', 'copy', 'image',
       'embed', 'countdown', 'feed', 'contributions', 'location', 'stats', 'now', 'tech',
       'activity', 'terminal', 'experience',
       'faq', 'gallery', 'list', 'event', 'qr',
       'carousel', 'compare', 'scratch', 'marquee'`
const quoted = (names: readonly string[]) =>
  names.map((name) => `'${name}'`).join(", ")
const themes = quoted(BIO_THEMES)
const sizes = quoted(BIO_BENTO_SIZES)

export const BIO_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS bio_pages (
  id            SERIAL PRIMARY KEY,
  is_root       BOOLEAN NOT NULL DEFAULT FALSE,
  is_published  BOOLEAN NOT NULL DEFAULT FALSE,
  layout_mode   VARCHAR(8)  NOT NULL DEFAULT 'bento'
    CONSTRAINT bio_pages_layout_chk CHECK (layout_mode IN ('bento', 'list')),
  theme_preset  VARCHAR(24) NOT NULL DEFAULT 'minimal-dark'
    CONSTRAINT bio_pages_theme_chk CHECK (theme_preset IN
      (${themes})),
  accent_color  CHAR(7)
    CONSTRAINT bio_pages_accent_chk CHECK (accent_color ~ '^#[0-9a-fA-F]{6}$'),
  lang          VARCHAR(8)   NOT NULL DEFAULT 'it',
  display_name  VARCHAR(100) NOT NULL,
  badge_text    VARCHAR(80),
  bio           TEXT NOT NULL DEFAULT ''
    CONSTRAINT bio_pages_bio_len_chk CHECK (char_length(bio) <= 500),
  avatar_url    TEXT,
  -- The same person without background, for the looks that ask for it
  avatar_cutout_url TEXT,
  -- Shows the photo of the main page instead; its own one stays above
  main_photo    BOOLEAN NOT NULL DEFAULT FALSE,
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
      (${blockTypes})),
  bento_size  VARCHAR(4) NOT NULL DEFAULT '2x1'
    CONSTRAINT bio_blocks_size_chk CHECK (bento_size IN (${sizes})),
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
DO $do$ BEGIN
  IF to_regclass('idx_bio_block_clicks_direct_date') IS NULL THEN
    CREATE INDEX idx_bio_block_clicks_direct_date
      ON bio_block_clicks (bucket_date) WHERE is_direct;
  END IF;
END $do$;

-- Compatibility changes for databases created before these options existed
ALTER TABLE bio_pages ADD COLUMN IF NOT EXISTS style JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE bio_pages ADD COLUMN IF NOT EXISTS vcard JSONB;
ALTER TABLE bio_blocks ADD COLUMN IF NOT EXISTS color CHAR(7)
  CONSTRAINT bio_blocks_color_chk CHECK (color ~ '^#[0-9a-fA-F]{6}$');
ALTER TABLE bio_pages DROP CONSTRAINT IF EXISTS bio_pages_theme_chk;
ALTER TABLE bio_pages ADD CONSTRAINT bio_pages_theme_chk CHECK (theme_preset IN
  (${themes}));
ALTER TABLE bio_blocks DROP CONSTRAINT IF EXISTS bio_blocks_size_chk;
ALTER TABLE bio_blocks ADD CONSTRAINT bio_blocks_size_chk
  CHECK (bento_size IN (${sizes}));
ALTER TABLE bio_pages ADD COLUMN IF NOT EXISTS slug VARCHAR(25);
ALTER TABLE bio_pages ADD COLUMN IF NOT EXISTS translation JSONB;
ALTER TABLE bio_pages ADD COLUMN IF NOT EXISTS avatar_cutout_url TEXT;
ALTER TABLE bio_pages ADD COLUMN IF NOT EXISTS main_photo BOOLEAN NOT NULL DEFAULT FALSE;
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
  CHECK (block_type IN (${blockTypes}));
ALTER TABLE bio_blocks DROP CONSTRAINT IF EXISTS bio_blocks_extra_types_chk;
ALTER TABLE bio_blocks ADD CONSTRAINT bio_blocks_extra_types_chk CHECK (
  (block_type NOT IN ('embed', 'feed') OR (direct_url IS NOT NULL AND url_id IS NULL))
  AND (block_type IN ('countdown', 'event')) = (event_at IS NOT NULL));
`
