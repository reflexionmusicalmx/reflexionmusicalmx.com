-- Editorial content for RMX Studio. Private drafts only; nothing is published.
CREATE TABLE IF NOT EXISTS editorial_items (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('song_story','reflection','release','news')),
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 180),
  related_song TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','review','scheduled','published','archived')),
  publish_at TEXT,
  body TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  updated_by TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_editorial_kind_updated ON editorial_items(kind, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_editorial_release_date ON editorial_items(publish_at);
