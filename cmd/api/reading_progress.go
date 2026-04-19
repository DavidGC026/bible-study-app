package main

import (
	"context"
	"encoding/json"
	"net/http"
	"strconv"

)

type readingProgressBook struct {
	ID             int     `json:"id"`
	Name           string  `json:"name"`
	Testament      string  `json:"testament"`
	ChaptersTotal  int     `json:"chapters_total"`
	ChaptersRead   int     `json:"chapters_read"`
	Percent        float64 `json:"percent"`
}

type readingProgressBible struct {
	ChaptersTotal int     `json:"chapters_total"`
	ChaptersRead  int     `json:"chapters_read"`
	Percent       float64 `json:"percent"`
}

type readingProgressOut struct {
	Bible readingProgressBible    `json:"bible"`
	Books []readingProgressBook   `json:"books"`
}

type readingChapterStatusOut struct {
	Read bool `json:"read"`
}

func handleGetReadingProgress(w http.ResponseWriter, r *http.Request) {
	userID := r.Context().Value("userID").(string)
	ctx := r.Context()

	rows, err := db.Query(ctx, `
		SELECT b."idBook", b.name, b.testament,
			COALESCE((SELECT MAX(v.chapter)::int FROM bible_verses v WHERE v."idBook" = b."idBook"), 0) AS chapters_total
		FROM bible_books b
		ORDER BY b."idBook"`)
	if err != nil {
		respondError(w, "Error al cargar libros", 500)
		return
	}
	defer rows.Close()

	readByBook := map[int]int{}
	rrows, err := db.Query(ctx,
		`SELECT book_id, COUNT(*)::int FROM user_read_chapters WHERE user_id = $1::uuid AND deleted_at IS NULL GROUP BY book_id`, userID)
	if err != nil {
		respondError(w, "Error al cargar progreso", 500)
		return
	}
	for rrows.Next() {
		var bid, cnt int
		if err := rrows.Scan(&bid, &cnt); err != nil {
			rrows.Close()
			respondError(w, "Error interno", 500)
			return
		}
		readByBook[bid] = cnt
	}
	rrows.Close()

	var out readingProgressOut
	var bibleTotal, bibleRead int

	for rows.Next() {
		var b readingProgressBook
		if err := rows.Scan(&b.ID, &b.Name, &b.Testament, &b.ChaptersTotal); err != nil {
			respondError(w, "Error interno", 500)
			return
		}
		b.ChaptersRead = readByBook[b.ID]
		bibleTotal += b.ChaptersTotal
		bibleRead += b.ChaptersRead
		if b.ChaptersTotal > 0 {
			b.Percent = float64(b.ChaptersRead) * 100.0 / float64(b.ChaptersTotal)
		}
		out.Books = append(out.Books, b)
	}

	if bibleTotal > 0 {
		out.Bible.Percent = float64(bibleRead) * 100.0 / float64(bibleTotal)
	}
	out.Bible.ChaptersTotal = bibleTotal
	out.Bible.ChaptersRead = bibleRead

	respondJSON(w, out)
}

func handleGetReadingChapterStatus(w http.ResponseWriter, r *http.Request) {
	userID := r.Context().Value("userID").(string)
	bookID, err := strconv.Atoi(r.URL.Query().Get("book_id"))
	if err != nil || bookID < 1 {
		respondError(w, "book_id inválido", 400)
		return
	}
	chapter, err := strconv.Atoi(r.URL.Query().Get("chapter"))
	if err != nil || chapter < 1 {
		respondError(w, "chapter inválido", 400)
		return
	}

	var n int
	err = db.QueryRow(r.Context(),
		`SELECT COUNT(*) FROM user_read_chapters WHERE user_id = $1::uuid AND book_id = $2 AND chapter = $3 AND deleted_at IS NULL`,
		userID, bookID, chapter).Scan(&n)
	if err != nil {
		respondError(w, "Error interno", 500)
		return
	}
	respondJSON(w, readingChapterStatusOut{Read: n > 0})
}

type putReadingProgressBody struct {
	BookID  int  `json:"book_id"`
	Chapter int  `json:"chapter"`
	Read    bool `json:"read"`
}

func handlePutReadingProgress(w http.ResponseWriter, r *http.Request) {
	userID := r.Context().Value("userID").(string)
	var body putReadingProgressBody
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		respondError(w, "JSON inválido", 400)
		return
	}
	if body.BookID < 1 || body.Chapter < 1 {
		respondError(w, "book_id y chapter deben ser válidos", 400)
		return
	}

	ctx := context.Background()
	if body.Read {
		_, err := db.Exec(ctx,
			`INSERT INTO user_read_chapters (user_id, book_id, chapter, read_at) VALUES ($1::uuid, $2, $3, NOW())
			 ON CONFLICT (user_id, book_id, chapter) DO UPDATE SET read_at = NOW(), deleted_at = NULL`,
			userID, body.BookID, body.Chapter)
		if err != nil {
			respondError(w, "No se pudo guardar el progreso", 500)
			return
		}
	} else {
		_, err := db.Exec(ctx,
			`UPDATE user_read_chapters SET deleted_at = NOW(), read_at = NOW()
			 WHERE user_id = $1::uuid AND book_id = $2 AND chapter = $3 AND deleted_at IS NULL`,
			userID, body.BookID, body.Chapter)
		if err != nil {
			respondError(w, "No se pudo actualizar", 500)
			return
		}
	}
	w.WriteHeader(http.StatusNoContent)
}
