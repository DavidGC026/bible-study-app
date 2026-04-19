package main

import (
	"net/http"
)

type bibleSnapshotBook struct {
	ID        int    `json:"id"`
	Name      string `json:"name"`
	Testament string `json:"testament"`
}

type bibleSnapshotVerse struct {
	ID      int    `json:"id"`
	Book    int    `json:"book"`
	Chapter int    `json:"chapter"`
	Verse   int    `json:"verse"`
	Text    string `json:"text"`
}

type bibleSnapshotOut struct {
	Books  []bibleSnapshotBook  `json:"books"`
	Verses []bibleSnapshotVerse `json:"verses"`
}

// GET /api/bible/snapshot
// Devuelve la Biblia completa (libros + versículos) en una sola respuesta para
// guardarla en IndexedDB del cliente y poder usar la app sin red.
// Tamaño aproximado: ~10 MB JSON, ~3 MB con compresión gzip que aplica chi.
func handleBibleSnapshot(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()

	bookRows, err := db.Query(ctx, `
		SELECT "idBook", name, testament
		FROM bible_books
		ORDER BY "idBook"`)
	if err != nil {
		respondError(w, "Error al cargar libros", 500)
		return
	}
	defer bookRows.Close()

	out := bibleSnapshotOut{
		Books:  make([]bibleSnapshotBook, 0, 80),
		Verses: make([]bibleSnapshotVerse, 0, 32000),
	}
	for bookRows.Next() {
		var b bibleSnapshotBook
		if err := bookRows.Scan(&b.ID, &b.Name, &b.Testament); err != nil {
			respondError(w, "Error interno", 500)
			return
		}
		out.Books = append(out.Books, b)
	}

	verseRows, err := db.Query(ctx, `
		SELECT "idVerse", "idBook", chapter, verse, text
		FROM bible_verses
		ORDER BY "idBook", chapter, verse`)
	if err != nil {
		respondError(w, "Error al cargar versículos", 500)
		return
	}
	defer verseRows.Close()

	for verseRows.Next() {
		var v bibleSnapshotVerse
		if err := verseRows.Scan(&v.ID, &v.Book, &v.Chapter, &v.Verse, &v.Text); err != nil {
			respondError(w, "Error interno", 500)
			return
		}
		out.Verses = append(out.Verses, v)
	}

	w.Header().Set("Cache-Control", "public, max-age=86400")
	respondJSON(w, out)
}
