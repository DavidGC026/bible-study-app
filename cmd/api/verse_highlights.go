package main

import (
	"encoding/json"
	"net/http"
	"slices"
	"strconv"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

var allowedHighlightColors = []string{"yellow", "lime", "cyan", "orange", "pink"}

func isAllowedHighlightColor(c string) bool {
	return slices.Contains(allowedHighlightColors, c)
}

type verseHighlightEntry struct {
	VerseID int    `json:"verse_id"`
	Verse   int    `json:"verse"`
	Color   string `json:"color"`
}

type highlightListRow struct {
	VerseID   int    `json:"verse_id"`
	BookID    int    `json:"book_id"`
	BookName  string `json:"book_name"`
	Chapter   int    `json:"chapter"`
	Verse     int    `json:"verse"`
	Text      string `json:"text"`
	Color     string `json:"color"`
	UpdatedAt string `json:"updated_at"`
}

type putVerseHighlightBody struct {
	VerseID int    `json:"verse_id"`
	Color   string `json:"color"`
}

// GET /api/my-verse-highlights?book_id=1&chapter=1
func handleListMyVerseHighlightsChapter(w http.ResponseWriter, r *http.Request) {
	userID := r.Context().Value("userID").(string)
	bookID, err := strconv.Atoi(r.URL.Query().Get("book_id"))
	if err != nil || bookID < 1 {
		respondError(w, "book_id inválido", http.StatusBadRequest)
		return
	}
	chapter, err := strconv.Atoi(r.URL.Query().Get("chapter"))
	if err != nil || chapter < 1 {
		respondError(w, "chapter inválido", http.StatusBadRequest)
		return
	}

	rows, err := db.Query(r.Context(), `
		SELECT v."idVerse", v.verse, h.color
		FROM verse_highlights h
		JOIN bible_verses v ON v."idVerse" = h.verse_id
		WHERE h.user_id = $1 AND v."idBook" = $2 AND v.chapter = $3 AND h.deleted_at IS NULL
		ORDER BY v.verse`, userID, bookID, chapter)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	defer rows.Close()

	out := []verseHighlightEntry{}
	for rows.Next() {
		var e verseHighlightEntry
		if err := rows.Scan(&e.VerseID, &e.Verse, &e.Color); err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		out = append(out, e)
	}
	respondJSON(w, out)
}

// GET /api/my-verse-highlights/all?limit=400
func handleListAllMyHighlights(w http.ResponseWriter, r *http.Request) {
	userID := r.Context().Value("userID").(string)
	limit := 400
	if q := r.URL.Query().Get("limit"); q != "" {
		if n, err := strconv.Atoi(q); err == nil && n > 0 && n <= 800 {
			limit = n
		}
	}

	rows, err := db.Query(r.Context(), `
		SELECT h.verse_id, b."idBook", b.name, v.chapter, v.verse, v.text, h.color,
		       h.updated_at::text
		FROM verse_highlights h
		JOIN bible_verses v ON v."idVerse" = h.verse_id
		JOIN bible_books b ON b."idBook" = v."idBook"
		WHERE h.user_id = $1 AND h.deleted_at IS NULL
		ORDER BY h.updated_at DESC
		LIMIT $2`, userID, limit)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	defer rows.Close()

	out := []highlightListRow{}
	for rows.Next() {
		var row highlightListRow
		if err := rows.Scan(&row.VerseID, &row.BookID, &row.BookName, &row.Chapter, &row.Verse, &row.Text, &row.Color, &row.UpdatedAt); err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		out = append(out, row)
	}
	respondJSON(w, out)
}

// PUT /api/my-verse-highlights  { "verse_id": 123, "color": "yellow" }  — color "" borra
func handlePutMyVerseHighlight(w http.ResponseWriter, r *http.Request) {
	userID := r.Context().Value("userID").(string)
	uid, err := uuid.Parse(userID)
	if err != nil {
		respondError(w, "usuario inválido", http.StatusUnauthorized)
		return
	}

	var body putVerseHighlightBody
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		respondError(w, "JSON inválido", http.StatusBadRequest)
		return
	}
	if body.VerseID < 1 {
		respondError(w, "verse_id inválido", http.StatusBadRequest)
		return
	}

	var one int
	err = db.QueryRow(r.Context(),
		`SELECT 1 FROM bible_verses WHERE "idVerse" = $1`, body.VerseID).Scan(&one)
	if err != nil {
		if err == pgx.ErrNoRows {
			respondError(w, "versículo no encontrado", http.StatusNotFound)
			return
		}
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}

	if body.Color == "" {
		_, err = db.Exec(r.Context(),
			`UPDATE verse_highlights SET deleted_at = NOW(), updated_at = NOW()
			 WHERE user_id = $1 AND verse_id = $2 AND deleted_at IS NULL`,
			uid, body.VerseID)
	} else {
		if !isAllowedHighlightColor(body.Color) {
			respondError(w, "color no permitido", http.StatusBadRequest)
			return
		}
		_, err = db.Exec(r.Context(), `
			INSERT INTO verse_highlights (user_id, verse_id, color, updated_at)
			VALUES ($1, $2, $3, NOW())
			ON CONFLICT (user_id, verse_id)
			DO UPDATE SET color = EXCLUDED.color, updated_at = NOW(), deleted_at = NULL`,
			uid, body.VerseID, body.Color)
	}
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
