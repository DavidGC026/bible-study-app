package main

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

func notebookOwnedBy(ctx context.Context, userID, notebookID string) bool {
	var cnt int
	err := db.QueryRow(ctx,
		`SELECT COUNT(*) FROM personal_notebooks WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL`,
		notebookID, userID).Scan(&cnt)
	return err == nil && cnt == 1
}

type personalNotebookOut struct {
	ID        string `json:"id"`
	Title     string `json:"title"`
	NoteCount int    `json:"note_count"`
	CreatedAt string `json:"created_at"`
	UpdatedAt string `json:"updated_at"`
}

type personalNoteListOut struct {
	ID        string `json:"id"`
	Title     string `json:"title"`
	UpdatedAt string `json:"updated_at"`
}

type personalNoteOut struct {
	ID         string `json:"id"`
	NotebookID string `json:"notebook_id"`
	Title      string `json:"title"`
	Body       string `json:"body"`
	CreatedAt  string `json:"created_at"`
	UpdatedAt  string `json:"updated_at"`
}

func handleListPersonalNotebooks(w http.ResponseWriter, r *http.Request) {
	userID := r.Context().Value("userID").(string)
	rows, err := db.Query(r.Context(), `
		SELECT n.id, n.title, n.created_at, n.updated_at,
		       (SELECT COUNT(*)::int FROM personal_notes p WHERE p.notebook_id = n.id AND p.deleted_at IS NULL)
		FROM personal_notebooks n
		WHERE n.user_id = $1 AND n.deleted_at IS NULL
		ORDER BY n.sort_order, n.updated_at DESC`, userID)
	if err != nil {
		respondError(w, "Error al listar cuadernos", 500)
		return
	}
	defer rows.Close()
	var out []personalNotebookOut
	for rows.Next() {
		var nb personalNotebookOut
		var c, u time.Time
		if err := rows.Scan(&nb.ID, &nb.Title, &c, &u, &nb.NoteCount); err != nil {
			respondError(w, "Error interno", 500)
			return
		}
		nb.CreatedAt = c.UTC().Format(time.RFC3339)
		nb.UpdatedAt = u.UTC().Format(time.RFC3339)
		out = append(out, nb)
	}
	if out == nil {
		out = []personalNotebookOut{}
	}
	respondJSON(w, out)
}

func handleCreatePersonalNotebook(w http.ResponseWriter, r *http.Request) {
	userID := r.Context().Value("userID").(string)
	var body struct {
		Title string `json:"title"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		respondError(w, "JSON inválido", 400)
		return
	}
	title := strings.TrimSpace(body.Title)
	if title == "" || len(title) > 200 {
		respondError(w, "Título inválido", 400)
		return
	}
	var id string
	var c, u time.Time
	err := db.QueryRow(r.Context(), `
		INSERT INTO personal_notebooks (user_id, title) VALUES ($1, $2)
		RETURNING id, created_at, updated_at`, userID, title).Scan(&id, &c, &u)
	if err != nil {
		respondError(w, "No se pudo crear el cuaderno", 500)
		return
	}
	w.WriteHeader(201)
	respondJSON(w, personalNotebookOut{
		ID: id, Title: title, NoteCount: 0,
		CreatedAt: c.UTC().Format(time.RFC3339),
		UpdatedAt: u.UTC().Format(time.RFC3339),
	})
}

func handleGetPersonalNotebook(w http.ResponseWriter, r *http.Request) {
	userID := r.Context().Value("userID").(string)
	nid := chi.URLParam(r, "notebookID")
	if _, err := uuid.Parse(nid); err != nil {
		respondError(w, "ID inválido", 400)
		return
	}
	var nb personalNotebookOut
	var c, u time.Time
	err := db.QueryRow(r.Context(), `
		SELECT n.id, n.title, n.created_at, n.updated_at,
		       (SELECT COUNT(*)::int FROM personal_notes p WHERE p.notebook_id = n.id AND p.deleted_at IS NULL)
		FROM personal_notebooks n WHERE n.id = $1 AND n.user_id = $2 AND n.deleted_at IS NULL`, nid, userID).Scan(&nb.ID, &nb.Title, &c, &u, &nb.NoteCount)
	if errors.Is(err, pgx.ErrNoRows) {
		respondError(w, "Cuaderno no encontrado", 404)
		return
	}
	if err != nil {
		respondError(w, "Error interno", 500)
		return
	}
	nb.CreatedAt = c.UTC().Format(time.RFC3339)
	nb.UpdatedAt = u.UTC().Format(time.RFC3339)
	respondJSON(w, nb)
}

func handleUpdatePersonalNotebook(w http.ResponseWriter, r *http.Request) {
	userID := r.Context().Value("userID").(string)
	nid := chi.URLParam(r, "notebookID")
	if _, err := uuid.Parse(nid); err != nil {
		respondError(w, "ID inválido", 400)
		return
	}
	if !notebookOwnedBy(r.Context(), userID, nid) {
		respondError(w, "Cuaderno no encontrado", 404)
		return
	}
	var body struct {
		Title string `json:"title"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		respondError(w, "JSON inválido", 400)
		return
	}
	title := strings.TrimSpace(body.Title)
	if title == "" || len(title) > 200 {
		respondError(w, "Título inválido", 400)
		return
	}
	_, err := db.Exec(r.Context(),
		`UPDATE personal_notebooks SET title = $1, updated_at = NOW() WHERE id = $2 AND user_id = $3`,
		title, nid, userID)
	if err != nil {
		respondError(w, "No se pudo actualizar", 500)
		return
	}
	respondJSON(w, map[string]string{"ok": "true"})
}

func handleDeletePersonalNotebook(w http.ResponseWriter, r *http.Request) {
	userID := r.Context().Value("userID").(string)
	nid := chi.URLParam(r, "notebookID")
	if _, err := uuid.Parse(nid); err != nil {
		respondError(w, "ID inválido", 400)
		return
	}
	res, err := db.Exec(r.Context(),
		`UPDATE personal_notebooks SET deleted_at = NOW(), updated_at = NOW() WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL`, nid, userID)
	if err != nil {
		respondError(w, "Error al eliminar", 500)
		return
	}
	if res.RowsAffected() == 0 {
		respondError(w, "Cuaderno no encontrado", 404)
		return
	}
	_, _ = db.Exec(r.Context(),
		`UPDATE personal_notes SET deleted_at = NOW(), updated_at = NOW() WHERE notebook_id = $1 AND deleted_at IS NULL`, nid)
	w.WriteHeader(204)
}

func handleListPersonalNotes(w http.ResponseWriter, r *http.Request) {
	userID := r.Context().Value("userID").(string)
	nid := chi.URLParam(r, "notebookID")
	if _, err := uuid.Parse(nid); err != nil {
		respondError(w, "ID inválido", 400)
		return
	}
	if !notebookOwnedBy(r.Context(), userID, nid) {
		respondError(w, "Cuaderno no encontrado", 404)
		return
	}
	rows, err := db.Query(r.Context(), `
		SELECT id, title, updated_at FROM personal_notes
		WHERE notebook_id = $1 AND deleted_at IS NULL
		ORDER BY sort_order, updated_at DESC`, nid)
	if err != nil {
		respondError(w, "Error al listar notas", 500)
		return
	}
	defer rows.Close()
	var out []personalNoteListOut
	for rows.Next() {
		var n personalNoteListOut
		var u time.Time
		if err := rows.Scan(&n.ID, &n.Title, &u); err != nil {
			respondError(w, "Error interno", 500)
			return
		}
		n.UpdatedAt = u.UTC().Format(time.RFC3339)
		out = append(out, n)
	}
	if out == nil {
		out = []personalNoteListOut{}
	}
	respondJSON(w, out)
}

func handleCreatePersonalNote(w http.ResponseWriter, r *http.Request) {
	userID := r.Context().Value("userID").(string)
	nid := chi.URLParam(r, "notebookID")
	if _, err := uuid.Parse(nid); err != nil {
		respondError(w, "ID inválido", 400)
		return
	}
	if !notebookOwnedBy(r.Context(), userID, nid) {
		respondError(w, "Cuaderno no encontrado", 404)
		return
	}
	var body struct {
		Title string `json:"title"`
		Body  string `json:"body"`
	}
	_ = json.NewDecoder(r.Body).Decode(&body)
	title := strings.TrimSpace(body.Title)
	if title == "" {
		title = "Sin título"
	}
	if len(title) > 300 {
		respondError(w, "Título demasiado largo", 400)
		return
	}
	if len(body.Body) > 500000 {
		respondError(w, "Contenido demasiado largo", 400)
		return
	}
	var id string
	var c, u time.Time
	err := db.QueryRow(r.Context(), `
		INSERT INTO personal_notes (notebook_id, title, body) VALUES ($1, $2, $3)
		RETURNING id, created_at, updated_at`, nid, title, body.Body).Scan(&id, &c, &u)
	if err != nil {
		respondError(w, "No se pudo crear la nota", 500)
		return
	}
	_, _ = db.Exec(r.Context(), `UPDATE personal_notebooks SET updated_at = NOW() WHERE id = $1`, nid)
	w.WriteHeader(201)
	respondJSON(w, personalNoteOut{
		ID: id, NotebookID: nid, Title: title, Body: body.Body,
		CreatedAt: c.UTC().Format(time.RFC3339),
		UpdatedAt: u.UTC().Format(time.RFC3339),
	})
}

func handleGetPersonalNote(w http.ResponseWriter, r *http.Request) {
	userID := r.Context().Value("userID").(string)
	nid := chi.URLParam(r, "notebookID")
	noteID := chi.URLParam(r, "noteID")
	if _, err := uuid.Parse(nid); err != nil {
		respondError(w, "ID inválido", 400)
		return
	}
	if _, err := uuid.Parse(noteID); err != nil {
		respondError(w, "ID inválido", 400)
		return
	}
	if !notebookOwnedBy(r.Context(), userID, nid) {
		respondError(w, "No encontrado", 404)
		return
	}
	var out personalNoteOut
	var c, u time.Time
	err := db.QueryRow(r.Context(), `
		SELECT p.id, p.notebook_id, p.title, p.body, p.created_at, p.updated_at
		FROM personal_notes p
		WHERE p.id = $1 AND p.notebook_id = $2 AND p.deleted_at IS NULL`, noteID, nid).Scan(
		&out.ID, &out.NotebookID, &out.Title, &out.Body, &c, &u)
	if err == pgx.ErrNoRows {
		respondError(w, "Nota no encontrada", 404)
		return
	}
	if err != nil {
		respondError(w, "Error interno", 500)
		return
	}
	out.CreatedAt = c.UTC().Format(time.RFC3339)
	out.UpdatedAt = u.UTC().Format(time.RFC3339)
	respondJSON(w, out)
}

func handleUpdatePersonalNote(w http.ResponseWriter, r *http.Request) {
	userID := r.Context().Value("userID").(string)
	nid := chi.URLParam(r, "notebookID")
	noteID := chi.URLParam(r, "noteID")
	if _, err := uuid.Parse(nid); err != nil {
		respondError(w, "ID inválido", 400)
		return
	}
	if _, err := uuid.Parse(noteID); err != nil {
		respondError(w, "ID inválido", 400)
		return
	}
	if !notebookOwnedBy(r.Context(), userID, nid) {
		respondError(w, "No encontrado", 404)
		return
	}
	var body struct {
		Title string `json:"title"`
		Body  string `json:"body"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		respondError(w, "JSON inválido", 400)
		return
	}
	title := strings.TrimSpace(body.Title)
	if title == "" {
		title = "Sin título"
	}
	if len(title) > 300 || len(body.Body) > 500000 {
		respondError(w, "Contenido inválido", 400)
		return
	}
	res, err := db.Exec(r.Context(), `
		UPDATE personal_notes SET title = $1, body = $2, updated_at = NOW()
		WHERE id = $3 AND notebook_id = $4 AND deleted_at IS NULL`, title, body.Body, noteID, nid)
	if err != nil {
		respondError(w, "No se pudo guardar", 500)
		return
	}
	if res.RowsAffected() == 0 {
		respondError(w, "Nota no encontrada", 404)
		return
	}
	_, _ = db.Exec(r.Context(), `UPDATE personal_notebooks SET updated_at = NOW() WHERE id = $1`, nid)
	respondJSON(w, map[string]string{"ok": "true"})
}

func handleDeletePersonalNote(w http.ResponseWriter, r *http.Request) {
	userID := r.Context().Value("userID").(string)
	nid := chi.URLParam(r, "notebookID")
	noteID := chi.URLParam(r, "noteID")
	if _, err := uuid.Parse(nid); err != nil {
		respondError(w, "ID inválido", 400)
		return
	}
	if _, err := uuid.Parse(noteID); err != nil {
		respondError(w, "ID inválido", 400)
		return
	}
	if !notebookOwnedBy(r.Context(), userID, nid) {
		respondError(w, "No encontrado", 404)
		return
	}
	res, err := db.Exec(r.Context(), `UPDATE personal_notes SET deleted_at = NOW(), updated_at = NOW() WHERE id = $1 AND notebook_id = $2 AND deleted_at IS NULL`, noteID, nid)
	if err != nil {
		respondError(w, "Error al eliminar", 500)
		return
	}
	if res.RowsAffected() == 0 {
		respondError(w, "Nota no encontrada", 404)
		return
	}
	_, _ = db.Exec(r.Context(), `UPDATE personal_notebooks SET updated_at = NOW() WHERE id = $1`, nid)
	w.WriteHeader(204)
}
