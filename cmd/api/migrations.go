package main

import (
	"context"
	"log"
)

// runStartupMigrations aplica DDL idempotente para soportar sincronización offline.
// Se ejecuta en cada arranque; los IF NOT EXISTS evitan errores si ya está aplicado.
func runStartupMigrations(ctx context.Context) {
	stmts := []string{
		`ALTER TABLE personal_notebooks ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ`,
		`ALTER TABLE personal_notes      ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ`,
		`ALTER TABLE verse_personal_notes ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ`,
		`ALTER TABLE verse_highlights     ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ`,
		`ALTER TABLE verse_bookmarks      ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ`,
		`ALTER TABLE verse_bookmarks      ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW()`,
		`ALTER TABLE user_read_chapters   ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ`,
		`CREATE INDEX IF NOT EXISTS personal_notebooks_user_updated_idx ON personal_notebooks (user_id, updated_at)`,
		`CREATE INDEX IF NOT EXISTS personal_notes_notebook_updated_idx ON personal_notes (notebook_id, updated_at)`,
		`CREATE INDEX IF NOT EXISTS verse_personal_notes_user_updated_idx ON verse_personal_notes (user_id, updated_at)`,
		`CREATE INDEX IF NOT EXISTS verse_highlights_user_updated_idx ON verse_highlights (user_id, updated_at)`,
		`CREATE INDEX IF NOT EXISTS verse_bookmarks_user_updated_idx ON verse_bookmarks (user_id, updated_at)`,
		`CREATE INDEX IF NOT EXISTS user_read_chapters_user_read_idx ON user_read_chapters (user_id, read_at)`,
	}

	for _, s := range stmts {
		if _, err := db.Exec(ctx, s); err != nil {
			log.Printf("[migrations] ignorando: %v (sql=%s)", err, s)
		}
	}
	log.Println("Migraciones de sync aplicadas (idempotente)")
}
