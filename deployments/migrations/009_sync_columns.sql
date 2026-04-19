-- 009_sync_columns.sql
-- Soft-delete + updated_at uniformes para soportar sincronización offline (LWW).
-- Idempotente: usa IF NOT EXISTS donde aplica.

-- Cuadernos y notas personales (ya tienen updated_at; falta deleted_at).
ALTER TABLE personal_notebooks ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE personal_notes      ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;

-- Notas, resaltados y marcadores por versículo.
ALTER TABLE verse_personal_notes ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE verse_highlights     ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE verse_bookmarks      ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE verse_bookmarks      ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

-- Progreso de lectura: read_at sirve como updated_at; añadimos deleted_at.
ALTER TABLE user_read_chapters ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;

-- Índices para sync incremental por usuario y timestamp.
CREATE INDEX IF NOT EXISTS personal_notebooks_user_updated_idx
    ON personal_notebooks (user_id, updated_at);
CREATE INDEX IF NOT EXISTS personal_notes_notebook_updated_idx
    ON personal_notes (notebook_id, updated_at);
CREATE INDEX IF NOT EXISTS verse_personal_notes_user_updated_idx
    ON verse_personal_notes (user_id, updated_at);
CREATE INDEX IF NOT EXISTS verse_highlights_user_updated_idx
    ON verse_highlights (user_id, updated_at);
CREATE INDEX IF NOT EXISTS verse_bookmarks_user_updated_idx
    ON verse_bookmarks (user_id, updated_at);
CREATE INDEX IF NOT EXISTS user_read_chapters_user_read_idx
    ON user_read_chapters (user_id, read_at);
