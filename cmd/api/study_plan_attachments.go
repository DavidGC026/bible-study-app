package main

import (
	"context"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
)

const studyPlanAttachmentMaxBytes = 12 << 20 // 12 MiB

var studyPlanDocExts = map[string]bool{
	".pdf": true, ".txt": true, ".md": true, ".markdown": true,
}

type studyPlanAttachmentOut struct {
	ID       string `json:"id"`
	URL      string `json:"url"`
	Filename string `json:"filename"`
	MimeType string `json:"mime_type,omitempty"`
}

func handlePostStudyPlanAttachment(w http.ResponseWriter, r *http.Request) {
	userID := r.Context().Value("userID").(string)
	gid := chi.URLParam(r, "groupID")
	planID := chi.URLParam(r, "planID")
	if _, err := uuid.Parse(gid); err != nil {
		respondError(w, "ID inválido", http.StatusBadRequest)
		return
	}
	if _, err := uuid.Parse(planID); err != nil {
		respondError(w, "ID de plan inválido", http.StatusBadRequest)
		return
	}
	if _, ok := groupMemberRole(r.Context(), userID, gid); !ok {
		respondError(w, "No perteneces a este grupo", http.StatusForbidden)
		return
	}

	var groupID string
	err := db.QueryRow(r.Context(),
		`SELECT p.group_id::text FROM group_study_plans p WHERE p.id = $1`, planID).Scan(&groupID)
	if err != nil || groupID != gid {
		respondError(w, "Plan no encontrado", http.StatusNotFound)
		return
	}

	if err := r.ParseMultipartForm(int64(studyPlanAttachmentMaxBytes + (1 << 20))); err != nil {
		respondError(w, "Archivo demasiado grande (máx. 12 MB)", http.StatusBadRequest)
		return
	}
	file, header, err := r.FormFile("file")
	if err != nil {
		respondError(w, "Selecciona un archivo", http.StatusBadRequest)
		return
	}
	defer file.Close()

	ext := strings.ToLower(filepath.Ext(header.Filename))
	if ext == "" || !studyPlanDocExts[ext] {
		respondError(w, "Solo se permiten .pdf, .txt o .md", http.StatusBadRequest)
		return
	}

	stored := uuid.New().String() + ext
	dstPath := filepath.Join(uploadDir, stored)
	out, err := os.Create(dstPath)
	if err != nil {
		respondError(w, "No se pudo guardar el archivo", http.StatusInternalServerError)
		return
	}
	n, err := io.Copy(out, io.LimitReader(file, studyPlanAttachmentMaxBytes+1))
	_ = out.Close()
	if err != nil || n == 0 {
		_ = os.Remove(dstPath)
		respondError(w, "Error al guardar el archivo", http.StatusInternalServerError)
		return
	}
	if n > studyPlanAttachmentMaxBytes {
		_ = os.Remove(dstPath)
		respondError(w, "Archivo demasiado grande (máx. 12 MB)", http.StatusBadRequest)
		return
	}

	orig := strings.TrimSpace(header.Filename)
	if len(orig) > 200 {
		orig = orig[:200]
	}
	mt := header.Header.Get("Content-Type")
	if mt == "" {
		mt = "application/octet-stream"
	}

	var aid string
	err = db.QueryRow(r.Context(), `
		INSERT INTO group_study_plan_attachments (plan_id, stored_filename, original_filename, mime_type)
		VALUES ($1, $2, $3, $4)
		RETURNING id::text`, planID, stored, orig, mt).Scan(&aid)
	if err != nil {
		_ = os.Remove(dstPath)
		respondError(w, "No se pudo registrar el archivo", http.StatusInternalServerError)
		return
	}

	w.WriteHeader(http.StatusCreated)
	respondJSON(w, map[string]string{
		"id":  aid,
		"url": "/api/public/files/" + stored,
	})
}

func listStudyPlanAttachments(ctx context.Context, planID string) ([]studyPlanAttachmentOut, error) {
	rows, err := db.Query(ctx, `
		SELECT id::text, stored_filename, original_filename, COALESCE(mime_type,'')
		FROM group_study_plan_attachments
		WHERE plan_id = $1
		ORDER BY created_at`, planID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var out []studyPlanAttachmentOut
	for rows.Next() {
		var a studyPlanAttachmentOut
		var stored, orig, mt string
		if err := rows.Scan(&a.ID, &stored, &orig, &mt); err != nil {
			return nil, err
		}
		a.URL = "/api/public/files/" + stored
		a.Filename = orig
		a.MimeType = mt
		out = append(out, a)
	}
	if out == nil {
		out = []studyPlanAttachmentOut{}
	}
	return out, nil
}
