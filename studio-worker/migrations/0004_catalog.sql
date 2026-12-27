PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS releases (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 180),
  release_type TEXT NOT NULL CHECK (release_type IN ('album','single','ep')),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','preparing','scheduled','released','archived')),
  release_date TEXT,
  description TEXT NOT NULL DEFAULT '',
  cover_asset_id TEXT REFERENCES assets(id) ON DELETE SET NULL,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  updated_by TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_releases_date ON releases(release_date);
CREATE INDEX IF NOT EXISTS idx_releases_updated ON releases(updated_at DESC);

CREATE TABLE IF NOT EXISTS tracks (
  id TEXT PRIMARY KEY,
  release_id TEXT NOT NULL REFERENCES releases(id) ON DELETE CASCADE,
  track_number INTEGER NOT NULL CHECK (track_number BETWEEN 1 AND 999),
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 180),
  duration_seconds INTEGER CHECK (duration_seconds IS NULL OR duration_seconds BETWEEN 1 AND 7200),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','review','final')),
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (release_id, track_number)
);
CREATE INDEX IF NOT EXISTS idx_tracks_release_order ON tracks(release_id, track_number);
