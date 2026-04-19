-- Resaltados por versículo (color fijo por usuario)

CREATE TABLE IF NOT EXISTS verse_highlights (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    verse_id INT NOT NULL REFERENCES bible_verses("idVerse") ON DELETE CASCADE,
    color VARCHAR(16) NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (user_id, verse_id)
);

CREATE INDEX IF NOT EXISTS idx_verse_highlights_user ON verse_highlights(user_id);
