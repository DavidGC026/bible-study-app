package main

import (
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// ─── Tipos de la respuesta de PULL ──────────────────────────────

type syncNotebook struct {
	ID        string  `json:"id"`
	Title     string  `json:"title"`
	SortOrder int     `json:"sort_order"`
	UpdatedAt string  `json:"updated_at"`
	CreatedAt string  `json:"created_at"`
	Deleted   bool    `json:"deleted"`
	DeletedAt *string `json:"deleted_at,omitempty"`
}

type syncPersonalNote struct {
	ID         string  `json:"id"`
	NotebookID string  `json:"notebook_id"`
	Title      string  `json:"title"`
	Body       string  `json:"body"`
	SortOrder  int     `json:"sort_order"`
	UpdatedAt  string  `json:"updated_at"`
	CreatedAt  string  `json:"created_at"`
	Deleted    bool    `json:"deleted"`
	DeletedAt  *string `json:"deleted_at,omitempty"`
}

type syncVerseNote struct {
	VerseID   int    `json:"verse_id"`
	Note      string `json:"note"`
	UpdatedAt string `json:"updated_at"`
	Deleted   bool   `json:"deleted"`
}

type syncVerseHighlight struct {
	VerseID   int    `json:"verse_id"`
	Color     string `json:"color"`
	UpdatedAt string `json:"updated_at"`
	Deleted   bool   `json:"deleted"`
}

type syncVerseBookmark struct {
	VerseID   int    `json:"verse_id"`
	UpdatedAt string `json:"updated_at"`
	CreatedAt string `json:"created_at"`
	Deleted   bool   `json:"deleted"`
}

type syncReadChapter struct {
	BookID    int    `json:"book_id"`
	Chapter   int    `json:"chapter"`
	UpdatedAt string `json:"updated_at"`
	Deleted   bool   `json:"deleted"`
}

type syncPullOut struct {
	ServerNow     string               `json:"server_now"`
	Notebooks     []syncNotebook       `json:"notebooks"`
	PersonalNotes []syncPersonalNote   `json:"personal_notes"`
	VerseNotes    []syncVerseNote      `json:"verse_notes"`
	Highlights    []syncVerseHighlight `json:"highlights"`
	Bookmarks     []syncVerseBookmark  `json:"bookmarks"`
	ReadChapters  []syncReadChapter    `json:"read_chapters"`
}

// ─── PULL ──────────────────────────────────────────────────────
//
// GET /api/sync/pull[?since=<rfc3339>]
//
// Devuelve TODAS las filas del usuario (incluidas las marcadas como
// deleted_at != NULL → deleted: true) cuyo updated_at sea > since.
// Sin `since` devuelve el snapshot completo del usuario.
func handleSyncPull(w http.ResponseWriter, r *http.Request) {
	userID := r.Context().Value("userID").(string)
	ctx := r.Context()

	var since time.Time
	if q := strings.TrimSpace(r.URL.Query().Get("since")); q != "" {
		t, err := time.Parse(time.RFC3339Nano, q)
		if err != nil {
			t, err = time.Parse(time.RFC3339, q)
		}
		if err == nil {
			since = t
		}
	}

	out := syncPullOut{
		ServerNow:     time.Now().UTC().Format(time.RFC3339Nano),
		Notebooks:     []syncNotebook{},
		PersonalNotes: []syncPersonalNote{},
		VerseNotes:    []syncVerseNote{},
		Highlights:    []syncVerseHighlight{},
		Bookmarks:     []syncVerseBookmark{},
		ReadChapters:  []syncReadChapter{},
	}

	// ── Notebooks ──
	{
		rows, err := db.Query(ctx, `
			SELECT id, title, COALESCE(sort_order, 0), created_at, updated_at, deleted_at
			FROM personal_notebooks
			WHERE user_id = $1::uuid AND updated_at > $2`,
			userID, since)
		if err != nil {
			respondError(w, "Error al sincronizar cuadernos", 500)
			return
		}
		for rows.Next() {
			var nb syncNotebook
			var c, u time.Time
			var d *time.Time
			if err := rows.Scan(&nb.ID, &nb.Title, &nb.SortOrder, &c, &u, &d); err != nil {
				rows.Close()
				respondError(w, "Error interno", 500)
				return
			}
			nb.CreatedAt = c.UTC().Format(time.RFC3339Nano)
			nb.UpdatedAt = u.UTC().Format(time.RFC3339Nano)
			if d != nil {
				nb.Deleted = true
				s := d.UTC().Format(time.RFC3339Nano)
				nb.DeletedAt = &s
			}
			out.Notebooks = append(out.Notebooks, nb)
		}
		rows.Close()
	}

	// ── Personal notes ──
	{
		rows, err := db.Query(ctx, `
			SELECT pn.id, pn.notebook_id, pn.title, pn.body, COALESCE(pn.sort_order, 0),
			       pn.created_at, pn.updated_at, pn.deleted_at
			FROM personal_notes pn
			JOIN personal_notebooks nb ON nb.id = pn.notebook_id
			WHERE nb.user_id = $1::uuid AND pn.updated_at > $2`,
			userID, since)
		if err != nil {
			respondError(w, "Error al sincronizar notas personales", 500)
			return
		}
		for rows.Next() {
			var n syncPersonalNote
			var c, u time.Time
			var d *time.Time
			if err := rows.Scan(&n.ID, &n.NotebookID, &n.Title, &n.Body, &n.SortOrder, &c, &u, &d); err != nil {
				rows.Close()
				respondError(w, "Error interno", 500)
				return
			}
			n.CreatedAt = c.UTC().Format(time.RFC3339Nano)
			n.UpdatedAt = u.UTC().Format(time.RFC3339Nano)
			if d != nil {
				n.Deleted = true
				s := d.UTC().Format(time.RFC3339Nano)
				n.DeletedAt = &s
			}
			out.PersonalNotes = append(out.PersonalNotes, n)
		}
		rows.Close()
	}

	// ── Verse notes ──
	{
		rows, err := db.Query(ctx, `
			SELECT verse_id, note, updated_at, deleted_at
			FROM verse_personal_notes
			WHERE user_id = $1::uuid AND updated_at > $2`,
			userID, since)
		if err != nil {
			respondError(w, "Error al sincronizar notas de versículo", 500)
			return
		}
		for rows.Next() {
			var v syncVerseNote
			var u time.Time
			var d *time.Time
			if err := rows.Scan(&v.VerseID, &v.Note, &u, &d); err != nil {
				rows.Close()
				respondError(w, "Error interno", 500)
				return
			}
			v.UpdatedAt = u.UTC().Format(time.RFC3339Nano)
			if d != nil {
				v.Deleted = true
			}
			out.VerseNotes = append(out.VerseNotes, v)
		}
		rows.Close()
	}

	// ── Highlights ──
	{
		rows, err := db.Query(ctx, `
			SELECT verse_id, color, updated_at, deleted_at
			FROM verse_highlights
			WHERE user_id = $1::uuid AND updated_at > $2`,
			userID, since)
		if err != nil {
			respondError(w, "Error al sincronizar resaltados", 500)
			return
		}
		for rows.Next() {
			var v syncVerseHighlight
			var u time.Time
			var d *time.Time
			if err := rows.Scan(&v.VerseID, &v.Color, &u, &d); err != nil {
				rows.Close()
				respondError(w, "Error interno", 500)
				return
			}
			v.UpdatedAt = u.UTC().Format(time.RFC3339Nano)
			if d != nil {
				v.Deleted = true
			}
			out.Highlights = append(out.Highlights, v)
		}
		rows.Close()
	}

	// ── Bookmarks ──
	{
		rows, err := db.Query(ctx, `
			SELECT verse_id, created_at, COALESCE(updated_at, created_at), deleted_at
			FROM verse_bookmarks
			WHERE user_id = $1::uuid AND COALESCE(updated_at, created_at) > $2`,
			userID, since)
		if err != nil {
			respondError(w, "Error al sincronizar marcadores", 500)
			return
		}
		for rows.Next() {
			var b syncVerseBookmark
			var c, u time.Time
			var d *time.Time
			if err := rows.Scan(&b.VerseID, &c, &u, &d); err != nil {
				rows.Close()
				respondError(w, "Error interno", 500)
				return
			}
			b.CreatedAt = c.UTC().Format(time.RFC3339Nano)
			b.UpdatedAt = u.UTC().Format(time.RFC3339Nano)
			if d != nil {
				b.Deleted = true
			}
			out.Bookmarks = append(out.Bookmarks, b)
		}
		rows.Close()
	}

	// ── Read chapters ──
	{
		rows, err := db.Query(ctx, `
			SELECT book_id, chapter, read_at, deleted_at
			FROM user_read_chapters
			WHERE user_id = $1::uuid AND read_at > $2`,
			userID, since)
		if err != nil {
			respondError(w, "Error al sincronizar progreso", 500)
			return
		}
		for rows.Next() {
			var rc syncReadChapter
			var u time.Time
			var d *time.Time
			if err := rows.Scan(&rc.BookID, &rc.Chapter, &u, &d); err != nil {
				rows.Close()
				respondError(w, "Error interno", 500)
				return
			}
			rc.UpdatedAt = u.UTC().Format(time.RFC3339Nano)
			if d != nil {
				rc.Deleted = true
			}
			out.ReadChapters = append(out.ReadChapters, rc)
		}
		rows.Close()
	}

	respondJSON(w, out)
}

// ─── PUSH ──────────────────────────────────────────────────────

type syncPushOp struct {
	Type            string `json:"type"`
	ID              string `json:"id,omitempty"`
	NotebookID      string `json:"notebook_id,omitempty"`
	Title           string `json:"title,omitempty"`
	Body            string `json:"body,omitempty"`
	VerseID         int    `json:"verse_id,omitempty"`
	BookID          int    `json:"book_id,omitempty"`
	Chapter         int    `json:"chapter,omitempty"`
	Note            string `json:"note,omitempty"`
	Color           string `json:"color,omitempty"`
	Saved           bool   `json:"saved,omitempty"`
	Read            bool   `json:"read,omitempty"`
	Deleted         bool   `json:"deleted,omitempty"`
	ClientUpdatedAt string `json:"client_updated_at,omitempty"`
	ClientID        string `json:"client_id,omitempty"`
}

type syncPushResult struct {
	ClientID string `json:"client_id"`
	OK       bool   `json:"ok"`
	Error    string `json:"error,omitempty"`
	ServerID string `json:"server_id,omitempty"`
}

type syncPushBody struct {
	Ops []syncPushOp `json:"ops"`
}

type syncPushOut struct {
	ServerNow string           `json:"server_now"`
	Results   []syncPushResult `json:"results"`
}

// POST /api/sync/push
//
// Aplica una lista de operaciones (creates/updates/deletes) generadas mientras
// el cliente estaba offline. Reglas:
//   - LWW (last-write-wins) por updated_at.
//   - Soft delete: deleted_at = NOW() en lugar de borrar.
//   - Para creates, el cliente provee `id` (UUID) que debe ser estable.
func handleSyncPush(w http.ResponseWriter, r *http.Request) {
	userID := r.Context().Value("userID").(string)
	uid, err := uuid.Parse(userID)
	if err != nil {
		respondError(w, "usuario inválido", 401)
		return
	}

	var body syncPushBody
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		respondError(w, "JSON inválido", 400)
		return
	}
	if len(body.Ops) > 500 {
		respondError(w, "demasiadas operaciones (máx 500)", 400)
		return
	}

	out := syncPushOut{
		ServerNow: time.Now().UTC().Format(time.RFC3339Nano),
		Results:   make([]syncPushResult, 0, len(body.Ops)),
	}

	for _, op := range body.Ops {
		res := syncPushResult{ClientID: op.ClientID}
		clientTS, _ := time.Parse(time.RFC3339Nano, op.ClientUpdatedAt)
		if clientTS.IsZero() {
			clientTS = time.Now().UTC()
		}

		switch op.Type {
		case "notebook":
			res = applyNotebookOp(r, uid, op, clientTS)
		case "personal_note":
			res = applyPersonalNoteOp(r, uid, op, clientTS)
		case "verse_note":
			res = applyVerseNoteOp(r, uid, op, clientTS)
		case "highlight":
			res = applyHighlightOp(r, uid, op, clientTS)
		case "bookmark":
			res = applyBookmarkOp(r, uid, op, clientTS)
		case "read_chapter":
			res = applyReadChapterOp(r, uid, op, clientTS)
		default:
			res.OK = false
			res.Error = "tipo desconocido: " + op.Type
		}
		res.ClientID = op.ClientID
		out.Results = append(out.Results, res)
	}

	respondJSON(w, out)
}

// ─── Aplicadores LWW por entidad ─────────────────────────────────

func applyNotebookOp(r *http.Request, uid uuid.UUID, op syncPushOp, clientTS time.Time) syncPushResult {
	res := syncPushResult{}
	if _, err := uuid.Parse(op.ID); err != nil {
		return syncPushResult{OK: false, Error: "id inválido"}
	}
	ctx := r.Context()
	if op.Deleted {
		_, err := db.Exec(ctx, `
			UPDATE personal_notebooks
			SET deleted_at = $3, updated_at = $3
			WHERE id = $1 AND user_id = $2 AND (updated_at IS NULL OR updated_at <= $3)`,
			op.ID, uid, clientTS)
		if err != nil {
			return syncPushResult{OK: false, Error: err.Error()}
		}
		res.OK = true
		res.ServerID = op.ID
		return res
	}
	title := strings.TrimSpace(op.Title)
	if title == "" {
		title = "Sin título"
	}
	if len(title) > 200 {
		title = title[:200]
	}
	_, err := db.Exec(ctx, `
		INSERT INTO personal_notebooks (id, user_id, title, created_at, updated_at)
		VALUES ($1, $2, $3, $4, $4)
		ON CONFLICT (id) DO UPDATE
		SET title = EXCLUDED.title,
		    updated_at = EXCLUDED.updated_at,
		    deleted_at = NULL
		WHERE personal_notebooks.user_id = EXCLUDED.user_id
		  AND (personal_notebooks.updated_at IS NULL OR personal_notebooks.updated_at <= EXCLUDED.updated_at)`,
		op.ID, uid, title, clientTS)
	if err != nil {
		return syncPushResult{OK: false, Error: err.Error()}
	}
	res.OK = true
	res.ServerID = op.ID
	return res
}

func applyPersonalNoteOp(r *http.Request, uid uuid.UUID, op syncPushOp, clientTS time.Time) syncPushResult {
	res := syncPushResult{}
	if _, err := uuid.Parse(op.ID); err != nil {
		return syncPushResult{OK: false, Error: "id inválido"}
	}
	if _, err := uuid.Parse(op.NotebookID); err != nil {
		return syncPushResult{OK: false, Error: "notebook_id inválido"}
	}
	ctx := r.Context()

	var owner uuid.UUID
	err := db.QueryRow(ctx, `SELECT user_id FROM personal_notebooks WHERE id = $1`, op.NotebookID).Scan(&owner)
	if errors.Is(err, pgx.ErrNoRows) || (err == nil && owner != uid) {
		return syncPushResult{OK: false, Error: "cuaderno no encontrado"}
	}
	if err != nil {
		return syncPushResult{OK: false, Error: err.Error()}
	}

	if op.Deleted {
		_, err := db.Exec(ctx, `
			UPDATE personal_notes
			SET deleted_at = $2, updated_at = $2
			WHERE id = $1 AND (updated_at IS NULL OR updated_at <= $2)`,
			op.ID, clientTS)
		if err != nil {
			return syncPushResult{OK: false, Error: err.Error()}
		}
		res.OK = true
		res.ServerID = op.ID
		return res
	}
	title := strings.TrimSpace(op.Title)
	if title == "" {
		title = "Sin título"
	}
	if len(title) > 300 {
		title = title[:300]
	}
	if len(op.Body) > 500000 {
		return syncPushResult{OK: false, Error: "contenido demasiado largo"}
	}
	_, err = db.Exec(ctx, `
		INSERT INTO personal_notes (id, notebook_id, title, body, created_at, updated_at)
		VALUES ($1, $2, $3, $4, $5, $5)
		ON CONFLICT (id) DO UPDATE
		SET title = EXCLUDED.title,
		    body = EXCLUDED.body,
		    notebook_id = EXCLUDED.notebook_id,
		    updated_at = EXCLUDED.updated_at,
		    deleted_at = NULL
		WHERE personal_notes.updated_at IS NULL OR personal_notes.updated_at <= EXCLUDED.updated_at`,
		op.ID, op.NotebookID, title, op.Body, clientTS)
	if err != nil {
		return syncPushResult{OK: false, Error: err.Error()}
	}
	_, _ = db.Exec(ctx, `UPDATE personal_notebooks SET updated_at = NOW() WHERE id = $1`, op.NotebookID)
	res.OK = true
	res.ServerID = op.ID
	return res
}

func applyVerseNoteOp(r *http.Request, uid uuid.UUID, op syncPushOp, clientTS time.Time) syncPushResult {
	if op.VerseID < 1 {
		return syncPushResult{OK: false, Error: "verse_id inválido"}
	}
	ctx := r.Context()
	if op.Deleted || strings.TrimSpace(op.Note) == "" {
		_, err := db.Exec(ctx, `
			UPDATE verse_personal_notes
			SET note = '', deleted_at = $3, updated_at = $3
			WHERE user_id = $1 AND verse_id = $2 AND (updated_at IS NULL OR updated_at <= $3)`,
			uid, op.VerseID, clientTS)
		if err != nil {
			return syncPushResult{OK: false, Error: err.Error()}
		}
		return syncPushResult{OK: true}
	}
	_, err := db.Exec(ctx, `
		INSERT INTO verse_personal_notes (user_id, verse_id, note, updated_at)
		VALUES ($1, $2, $3, $4)
		ON CONFLICT (user_id, verse_id) DO UPDATE
		SET note = EXCLUDED.note,
		    updated_at = EXCLUDED.updated_at,
		    deleted_at = NULL
		WHERE verse_personal_notes.updated_at IS NULL OR verse_personal_notes.updated_at <= EXCLUDED.updated_at`,
		uid, op.VerseID, op.Note, clientTS)
	if err != nil {
		return syncPushResult{OK: false, Error: err.Error()}
	}
	return syncPushResult{OK: true}
}

func applyHighlightOp(r *http.Request, uid uuid.UUID, op syncPushOp, clientTS time.Time) syncPushResult {
	if op.VerseID < 1 {
		return syncPushResult{OK: false, Error: "verse_id inválido"}
	}
	ctx := r.Context()
	if op.Deleted || op.Color == "" {
		_, err := db.Exec(ctx, `
			UPDATE verse_highlights
			SET deleted_at = $3, updated_at = $3
			WHERE user_id = $1 AND verse_id = $2 AND (updated_at IS NULL OR updated_at <= $3)`,
			uid, op.VerseID, clientTS)
		if err != nil {
			return syncPushResult{OK: false, Error: err.Error()}
		}
		return syncPushResult{OK: true}
	}
	if !isAllowedHighlightColor(op.Color) {
		return syncPushResult{OK: false, Error: "color no permitido"}
	}
	_, err := db.Exec(ctx, `
		INSERT INTO verse_highlights (user_id, verse_id, color, updated_at)
		VALUES ($1, $2, $3, $4)
		ON CONFLICT (user_id, verse_id) DO UPDATE
		SET color = EXCLUDED.color,
		    updated_at = EXCLUDED.updated_at,
		    deleted_at = NULL
		WHERE verse_highlights.updated_at IS NULL OR verse_highlights.updated_at <= EXCLUDED.updated_at`,
		uid, op.VerseID, op.Color, clientTS)
	if err != nil {
		return syncPushResult{OK: false, Error: err.Error()}
	}
	return syncPushResult{OK: true}
}

func applyBookmarkOp(r *http.Request, uid uuid.UUID, op syncPushOp, clientTS time.Time) syncPushResult {
	if op.VerseID < 1 {
		return syncPushResult{OK: false, Error: "verse_id inválido"}
	}
	ctx := r.Context()
	if op.Deleted || !op.Saved {
		_, err := db.Exec(ctx, `
			UPDATE verse_bookmarks
			SET deleted_at = $3, updated_at = $3
			WHERE user_id = $1 AND verse_id = $2 AND (updated_at IS NULL OR updated_at <= $3)`,
			uid, op.VerseID, clientTS)
		if err != nil {
			return syncPushResult{OK: false, Error: err.Error()}
		}
		return syncPushResult{OK: true}
	}
	_, err := db.Exec(ctx, `
		INSERT INTO verse_bookmarks (user_id, verse_id, created_at, updated_at)
		VALUES ($1, $2, $3, $3)
		ON CONFLICT (user_id, verse_id) DO UPDATE
		SET updated_at = EXCLUDED.updated_at,
		    deleted_at = NULL
		WHERE verse_bookmarks.updated_at IS NULL OR verse_bookmarks.updated_at <= EXCLUDED.updated_at`,
		uid, op.VerseID, clientTS)
	if err != nil {
		return syncPushResult{OK: false, Error: err.Error()}
	}
	return syncPushResult{OK: true}
}

func applyReadChapterOp(r *http.Request, uid uuid.UUID, op syncPushOp, clientTS time.Time) syncPushResult {
	if op.BookID < 1 || op.Chapter < 1 {
		return syncPushResult{OK: false, Error: "book_id/chapter inválido"}
	}
	ctx := r.Context()
	if op.Deleted || !op.Read {
		_, err := db.Exec(ctx, `
			UPDATE user_read_chapters
			SET deleted_at = $4, read_at = $4
			WHERE user_id = $1 AND book_id = $2 AND chapter = $3 AND (read_at IS NULL OR read_at <= $4)`,
			uid, op.BookID, op.Chapter, clientTS)
		if err != nil {
			return syncPushResult{OK: false, Error: err.Error()}
		}
		return syncPushResult{OK: true}
	}
	_, err := db.Exec(ctx, `
		INSERT INTO user_read_chapters (user_id, book_id, chapter, read_at)
		VALUES ($1, $2, $3, $4)
		ON CONFLICT (user_id, book_id, chapter) DO UPDATE
		SET read_at = EXCLUDED.read_at,
		    deleted_at = NULL
		WHERE user_read_chapters.read_at IS NULL OR user_read_chapters.read_at <= EXCLUDED.read_at`,
		uid, op.BookID, op.Chapter, clientTS)
	if err != nil {
		return syncPushResult{OK: false, Error: err.Error()}
	}
	return syncPushResult{OK: true}
}
