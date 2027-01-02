PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS track_links (
  id TEXT PRIMARY KEY,
  track_id TEXT NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
  platform TEXT NOT NULL,
  label TEXT NOT NULL DEFAULT '',
  url TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(track_id, platform, url)
);

CREATE INDEX IF NOT EXISTS idx_track_links_track ON track_links(track_id);
