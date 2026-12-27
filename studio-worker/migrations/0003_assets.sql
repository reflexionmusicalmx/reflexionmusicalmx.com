CREATE TABLE IF NOT EXISTS assets (
  id TEXT PRIMARY KEY,
  object_key TEXT NOT NULL UNIQUE,
  filename TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL CHECK (size_bytes > 0),
  category TEXT NOT NULL CHECK (category IN ('album','single','cover','song_story','reflection','release','news','other')),
  related_title TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_assets_category_created ON assets(category, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_assets_related_title ON assets(related_title);
