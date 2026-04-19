-- Notas personales por versículo (por usuario, texto libre)

CREATE TABLE IF NOT EXISTS verse_personal_notes (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    verse_id INT NOT NULL REFERENCES bible_verses("idVerse") ON DELETE CASCADE,
    note TEXT NOT NULL DEFAULT '',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (user_id, verse_id)
);

CREATE INDEX IF NOT EXISTS idx_verse_personal_notes_user ON verse_personal_notes(user_id);
