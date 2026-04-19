package main

import (
	"encoding/json"
	"net/http"
	"strconv"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

type verseBookmarkEntry struct {
	VerseID int `json:"verse_id"`
	Verse   int `json:"verse"`
}

type bookmarkListRow struct {
	VerseID   int    `json:"verse_id"`
	BookID    int    `json:"book_id"`
	BookName  string `json:"book_name"`
	Chapter   int    `json:"chapter"`
	Verse     int    `json:"verse"`
	Text      string `json:"text"`
	CreatedAt string `json:"created_at"`
}

type putVerseBookmarkBody struct {
	VerseID int  `json:"verse_id"`
	Saved   bool `json:"saved"`
}

// GET /api/my-verse-bookmarks?book_id=1&chapter=1
func handleListMyVerseBookmarksChapter(w http.ResponseWriter, r *http.Request) {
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
		SELECT v."idVerse", v.verse
		FROM verse_bookmarks b
		JOIN bible_verses v ON v."idVerse" = b.verse_id
		WHERE b.user_id = $1 AND v."idBook" = $2 AND v.chapter = $3 AND b.deleted_at IS NULL
		ORDER BY v.verse`, userID, bookID, chapter)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	defer rows.Close()

	out := []verseBookmarkEntry{}
	for rows.Next() {
		var e verseBookmarkEntry
		if err := rows.Scan(&e.VerseID, &e.Verse); err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		out = append(out, e)
	}
	respondJSON(w, out)
}

// GET /api/my-verse-bookmarks/all?limit=400
func handleListAllMyBookmarks(w http.ResponseWriter, r *http.Request) {
	userID := r.Context().Value("userID").(string)
	limit := 400
	if q := r.URL.Query().Get("limit"); q != "" {
		if n, err := strconv.Atoi(q); err == nil && n > 0 && n <= 800 {
			limit = n
		}
	}

	rows, err := db.Query(r.Context(), `
		SELECT m.verse_id, bb."idBook", bb.name, v.chapter, v.verse, v.text, m.created_at::text
		FROM verse_bookmarks m
		JOIN bible_verses v ON v."idVerse" = m.verse_id
		JOIN bible_books bb ON bb."idBook" = v."idBook"
		WHERE m.user_id = $1 AND m.deleted_at IS NULL
		ORDER BY m.created_at DESC
		LIMIT $2`, userID, limit)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	defer rows.Close()

	out := []bookmarkListRow{}
	for rows.Next() {
		var row bookmarkListRow
		if err := rows.Scan(&row.VerseID, &row.BookID, &row.BookName, &row.Chapter, &row.Verse, &row.Text, &row.CreatedAt); err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		out = append(out, row)
	}
	respondJSON(w, out)
}

// PUT /api/my-verse-bookmarks  { "verse_id": 123, "saved": true|false }
func handlePutMyVerseBookmark(w http.ResponseWriter, r *http.Request) {
	userID := r.Context().Value("userID").(string)
	uid, err := uuid.Parse(userID)
	if err != nil {
		respondError(w, "usuario inválido", http.StatusUnauthorized)
		return
	}

	var body putVerseBookmarkBody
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

	if !body.Saved {
		_, err = db.Exec(r.Context(),
			`UPDATE verse_bookmarks SET deleted_at = NOW(), updated_at = NOW()
			 WHERE user_id = $1 AND verse_id = $2 AND deleted_at IS NULL`,
			uid, body.VerseID)
	} else {
		_, err = db.Exec(r.Context(), `
			INSERT INTO verse_bookmarks (user_id, verse_id, created_at, updated_at)
			VALUES ($1, $2, NOW(), NOW())
			ON CONFLICT (user_id, verse_id)
			DO UPDATE SET updated_at = NOW(), deleted_at = NULL`,
			uid, body.VerseID)
	}
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
