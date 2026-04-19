package main

import (
	"encoding/json"
	"net/http"
	"strconv"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

type verseNoteEntry struct {
	VerseID int    `json:"verse_id"`
	Verse   int    `json:"verse"`
	Note    string `json:"note"`
}

type putVerseNoteBody struct {
	VerseID int    `json:"verse_id"`
	Note    string `json:"note"`
}

// GET /api/my-verse-notes?book_id=1&chapter=1
func handleListMyVerseNotes(w http.ResponseWriter, r *http.Request) {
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
		SELECT v."idVerse", v.verse, COALESCE(n.note, '')
		FROM bible_verses v
		LEFT JOIN verse_personal_notes n
		  ON n.verse_id = v."idVerse" AND n.user_id = $1 AND n.deleted_at IS NULL
		WHERE v."idBook" = $2 AND v.chapter = $3
		ORDER BY v.verse`, userID, bookID, chapter)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	defer rows.Close()

	out := []verseNoteEntry{}
	for rows.Next() {
		var e verseNoteEntry
		if err := rows.Scan(&e.VerseID, &e.Verse, &e.Note); err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		if e.Note != "" {
			out = append(out, e)
		}
	}
	respondJSON(w, out)
}

// PUT /api/my-verse-notes  { "verse_id": 123, "note": "texto" }
func handlePutMyVerseNote(w http.ResponseWriter, r *http.Request) {
	userID := r.Context().Value("userID").(string)
	uid, err := uuid.Parse(userID)
	if err != nil {
		respondError(w, "usuario inválido", http.StatusUnauthorized)
		return
	}

	var body putVerseNoteBody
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

	if body.Note == "" {
		_, err = db.Exec(r.Context(),
			`UPDATE verse_personal_notes SET note = '', deleted_at = NOW(), updated_at = NOW()
			 WHERE user_id = $1 AND verse_id = $2 AND deleted_at IS NULL`,
			uid, body.VerseID)
	} else {
		_, err = db.Exec(r.Context(), `
			INSERT INTO verse_personal_notes (user_id, verse_id, note, updated_at)
			VALUES ($1, $2, $3, NOW())
			ON CONFLICT (user_id, verse_id)
			DO UPDATE SET note = EXCLUDED.note, updated_at = NOW(), deleted_at = NULL`,
			uid, body.VerseID, body.Note)
	}
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
