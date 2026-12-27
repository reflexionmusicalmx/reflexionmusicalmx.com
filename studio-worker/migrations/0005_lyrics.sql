PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS lyrics (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 180),
  release_id TEXT REFERENCES releases(id) ON DELETE SET NULL,
  track_id TEXT REFERENCES tracks(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','review','final')),
  body TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  updated_by TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_lyrics_title ON lyrics(title);
CREATE INDEX IF NOT EXISTS idx_lyrics_updated ON lyrics(updated_at DESC);

CREATE TABLE IF NOT EXISTS lyric_versions (
  id TEXT PRIMARY KEY,
  lyric_id TEXT NOT NULL REFERENCES lyrics(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  title TEXT NOT NULL,
  status TEXT NOT NULL,
  body TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  UNIQUE (lyric_id, version)
);
CREATE INDEX IF NOT EXISTS idx_lyric_versions_history ON lyric_versions(lyric_id, version DESC);
