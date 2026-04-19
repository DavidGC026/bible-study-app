package main

import (
	"errors"
	"io"
	"log"
	"mime"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
)

var uploadDir string

func initUploadDir() {
	uploadDir = os.Getenv("UPLOAD_DIR")
	if uploadDir == "" {
		uploadDir = "data/uploads"
	}
	if err := os.MkdirAll(uploadDir, 0755); err != nil {
		log.Fatalf("No se pudo crear directorio de subidas: %v", err)
	}
}

var safeUploadedName = regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.[a-zA-Z0-9]{1,8}$`)

func servePublicFile(w http.ResponseWriter, r *http.Request) {
	name := chi.URLParam(r, "name")
	if !safeUploadedName.MatchString(name) {
		http.NotFound(w, r)
		return
	}
	path := filepath.Join(uploadDir, name)
	if !strings.HasPrefix(filepath.Clean(path), filepath.Clean(uploadDir)) {
		http.NotFound(w, r)
		return
	}
	st, err := os.Stat(path)
	if err != nil || st.IsDir() {
		http.NotFound(w, r)
		return
	}
	ct := mime.TypeByExtension(filepath.Ext(name))
	if ct == "" {
		ct = "application/octet-stream"
	}
	w.Header().Set("Content-Type", ct)
	w.Header().Set("Cache-Control", "public, max-age=86400")
	http.ServeFile(w, r, path)
}

type chatMessageOut struct {
	ID        string `json:"id"`
	Body      string `json:"body"`
	Author    string `json:"author"`
	CreatedAt string `json:"created_at"`
	ImageURL  string `json:"image_url,omitempty"`
}

func handleListGroupChat(w http.ResponseWriter, r *http.Request) {
	userID := r.Context().Value("userID").(string)
	gid := chi.URLParam(r, "groupID")
	if _, err := uuid.Parse(gid); err != nil {
		respondError(w, "ID inválido", 400)
		return
	}
	if _, ok := groupMemberRole(r.Context(), userID, gid); !ok {
		respondError(w, "No perteneces a este grupo", 403)
		return
	}

	rows, err := db.Query(r.Context(), `
		SELECT m.id, m.body, m.image_filename, m.created_at, u.username
		FROM group_chat_messages m
		JOIN users u ON u.id = m.author_id
		WHERE m.group_id = $1
		ORDER BY m.created_at DESC
		LIMIT 150`, gid)
	if err != nil {
		respondError(w, "Error al cargar el chat", 500)
		return
	}
	defer rows.Close()

	var out []chatMessageOut
	for rows.Next() {
		var m chatMessageOut
		var img *string
		var t time.Time
		if err := rows.Scan(&m.ID, &m.Body, &img, &t, &m.Author); err != nil {
			respondError(w, "Error interno", 500)
			return
		}
		m.CreatedAt = t.UTC().Format(time.RFC3339)
		if img != nil && *img != "" {
			m.ImageURL = "/api/public/files/" + *img
		}
		out = append(out, m)
	}
	if out == nil {
		out = []chatMessageOut{}
	}
	// Orden cronológico para mostrar (más antiguo arriba)
	for i, j := 0, len(out)-1; i < j; i, j = i+1, j-1 {
		out[i], out[j] = out[j], out[i]
	}
	respondJSON(w, out)
}

func handlePostGroupChat(w http.ResponseWriter, r *http.Request) {
	userID := r.Context().Value("userID").(string)
	gid := chi.URLParam(r, "groupID")
	if _, err := uuid.Parse(gid); err != nil {
		respondError(w, "ID inválido", 400)
		return
	}
	if _, ok := groupMemberRole(r.Context(), userID, gid); !ok {
		respondError(w, "No perteneces a este grupo", 403)
		return
	}

	const maxImageBytes = 25 << 20 // 25 MiB por imagen
	// Memoria para parsear multipart (archivo grande puede ir a disco temporal)
	if err := r.ParseMultipartForm(int64(maxImageBytes + (4 << 20))); err != nil {
		respondError(w, "Formulario demasiado grande (máx. ~25 MB de imagen)", 400)
		return
	}

	body := strings.TrimSpace(r.FormValue("body"))
	file, header, formErr := r.FormFile("image")
	var savedName string
	if formErr != nil && !errors.Is(formErr, http.ErrMissingFile) {
		respondError(w, "Error al leer la imagen", 400)
		return
	}
	if formErr == nil && header != nil {
		defer file.Close()
		ext := strings.ToLower(filepath.Ext(header.Filename))
		allowed := map[string]bool{".jpg": true, ".jpeg": true, ".png": true, ".webp": true, ".gif": true}
		if !allowed[ext] {
			respondError(w, "Formato de imagen no permitido (jpg, png, webp, gif)", 400)
			return
		}
		savedName = uuid.New().String() + ext
		dst := filepath.Join(uploadDir, savedName)
		out, cErr := os.Create(dst)
		if cErr != nil {
			respondError(w, "No se pudo guardar la imagen", 500)
			return
		}
		lr := io.LimitReader(file, maxImageBytes+1)
		n, cErr := io.Copy(out, lr)
		_ = out.Close()
		if cErr != nil || n == 0 {
			_ = os.Remove(dst)
			respondError(w, "Error al guardar la imagen", 500)
			return
		}
		if n > maxImageBytes {
			_ = os.Remove(dst)
			respondError(w, "Imagen demasiado grande (máx. 25 MB)", 400)
			return
		}
	}

	if body == "" && savedName == "" {
		respondError(w, "Escribe un mensaje o adjunta una imagen", 400)
		return
	}

	var imgPtr *string
	if savedName != "" {
		imgPtr = &savedName
	}

	var mid string
	var created time.Time
	if err := db.QueryRow(r.Context(), `
		INSERT INTO group_chat_messages (group_id, author_id, body, image_filename)
		VALUES ($1, $2, $3, $4)
		RETURNING id, created_at`, gid, userID, body, imgPtr).Scan(&mid, &created); err != nil {
		if savedName != "" {
			_ = os.Remove(filepath.Join(uploadDir, savedName))
		}
		log.Printf("chat insert: %v", err)
		respondError(w, "No se pudo enviar el mensaje", 500)
		return
	}

	w.WriteHeader(201)
	respondJSON(w, map[string]string{
		"id":         mid,
		"created_at": created.UTC().Format(time.RFC3339),
	})
}
