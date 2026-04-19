-- Marcadores / favoritos por versículo (por usuario)

CREATE TABLE IF NOT EXISTS verse_bookmarks (
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    verse_id INT NOT NULL REFERENCES bible_verses("idVerse") ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, verse_id)
);

CREATE INDEX IF NOT EXISTS idx_verse_bookmarks_user_created ON verse_bookmarks(user_id, created_at DESC);
