PRAGMA foreign_keys = ON;

-- Enlaces oficiales asociados a lanzamientos. Se mantienen separados del catálogo
-- para permitir varias plataformas y evitar URLs arbitrarias en columnas JSON.
CREATE TABLE IF NOT EXISTS release_links (
  id TEXT PRIMARY KEY,
  release_id TEXT NOT NULL REFERENCES releases(id) ON DELETE CASCADE,
  platform TEXT NOT NULL CHECK (platform IN ('spotify','youtube','youtube_music','apple_music','amazon_music','soundcloud','deezer','tidal','other')),
  label TEXT NOT NULL DEFAULT '',
  url TEXT NOT NULL CHECK (length(url) BETWEEN 8 AND 2048),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (release_id, platform, url)
);
CREATE INDEX IF NOT EXISTS idx_release_links_release ON release_links(release_id, platform);
