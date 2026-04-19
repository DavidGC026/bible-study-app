-- Progreso de lectura: capítulos marcados como leídos por usuario

CREATE TABLE IF NOT EXISTS user_read_chapters (
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    book_id INT NOT NULL REFERENCES bible_books("idBook") ON DELETE CASCADE,
    chapter INT NOT NULL CHECK (chapter >= 1),
    read_at TIMESTAMPTZ DEFAULT NOW(),
    PRIMARY KEY (user_id, book_id, chapter)
);

CREATE INDEX IF NOT EXISTS idx_user_read_chapters_user ON user_read_chapters(user_id);
