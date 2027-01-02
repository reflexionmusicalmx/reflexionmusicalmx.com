PRAGMA foreign_keys = ON;

-- Audiomack ya está permitido por el Worker y la interfaz. La tabla 0006
-- conservaba una restricción CHECK anterior que lo rechazaba al guardar
-- enlaces de lanzamientos. Reconstruir la tabla conserva los registros.
CREATE TABLE release_links_new (
  id TEXT PRIMARY KEY,
  release_id TEXT NOT NULL REFERENCES releases(id) ON DELETE CASCADE,
  platform TEXT NOT NULL CHECK (
    platform IN (
      'spotify',
      'youtube',
      'youtube_music',
      'apple_music',
      'amazon_music',
      'soundcloud',
      'deezer',
      'tidal',
      'audiomack',
      'other'
    )
  ),
  label TEXT NOT NULL DEFAULT '',
  url TEXT NOT NULL CHECK (length(url) BETWEEN 8 AND 2048),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (release_id, platform, url)
);

INSERT INTO release_links_new (
  id, release_id, platform, label, url, created_at, updated_at
)
SELECT
  id, release_id, platform, label, url, created_at, updated_at
FROM release_links;

DROP TABLE release_links;
ALTER TABLE release_links_new RENAME TO release_links;

CREATE INDEX IF NOT EXISTS idx_release_links_release
  ON release_links(release_id, platform);
