export const BIO_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS bio_pages (
  id            SERIAL PRIMARY KEY,
  is_root       BOOLEAN NOT NULL DEFAULT FALSE,
  is_published  BOOLEAN NOT NULL DEFAULT FALSE,
  layout_mode   VARCHAR(8)  NOT NULL DEFAULT 'bento'
    CONSTRAINT bio_pages_layout_chk CHECK (layout_mode IN ('bento', 'list')),
  theme_preset  VARCHAR(24) NOT NULL DEFAULT 'minimal-dark'
    CONSTRAINT bio_pages_theme_chk CHECK (theme_preset IN
      ('minimal-dark', 'warm-editorial', 'clean-light', 'frosted-glass')),
  accent_color  CHAR(7)
    CONSTRAINT bio_pages_accent_chk CHECK (accent_color ~ '^#[0-9a-fA-F]{6}$'),
  lang          VARCHAR(8)   NOT NULL DEFAULT 'it',
  display_name  VARCHAR(100) NOT NULL,
  badge_text    VARCHAR(80),
  bio           TEXT NOT NULL DEFAULT ''
    CONSTRAINT bio_pages_bio_len_chk CHECK (char_length(bio) <= 500),
  avatar_url    TEXT,
  avatar_alt    VARCHAR(140) NOT NULL DEFAULT '',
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
      ('link', 'section', 'text', 'social', 'copy', 'image')),
  bento_size  VARCHAR(4) NOT NULL DEFAULT '2x1'
    CONSTRAINT bio_blocks_size_chk CHECK (bento_size IN ('1x1', '2x1', '2x2')),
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
`
