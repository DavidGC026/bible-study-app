package main

import (
	"encoding/json"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

type studyPlanItemIn struct {
	StepKind   string `json:"step_kind"` // "passage" | "free" (vacío = passage)
	Label      string `json:"label"`
	BookID     int    `json:"book_id"`
	Chapter    int    `json:"chapter"`
	VerseStart int    `json:"verse_start"`
	VerseEnd   int    `json:"verse_end"`
	Notes      string `json:"notes"`
}

type createStudyPlanBody struct {
	Title       string            `json:"title"`
	Description string            `json:"description"`
	Items       []studyPlanItemIn `json:"items"`
}

type studyPlanItemOut struct {
	StepKind   string `json:"step_kind"`
	ID         string `json:"id"`
	SortOrder  int    `json:"sort_order"`
	Label      string `json:"label"`
	BookID     int    `json:"book_id,omitempty"`
	BookName   string `json:"book_name,omitempty"`
	Chapter    int    `json:"chapter,omitempty"`
	VerseStart int    `json:"verse_start,omitempty"`
	VerseEnd   int    `json:"verse_end,omitempty"`
	Notes      string `json:"notes,omitempty"`
}

type studyPlanListOut struct {
	ID               string `json:"id"`
	Title            string `json:"title"`
	Description      string `json:"description,omitempty"`
	ItemCount        int    `json:"item_count"`
	AttachmentCount  int    `json:"attachment_count"`
	CreatedAt        string `json:"created_at"`
	CreatedBy        string `json:"created_by,omitempty"`
}

type studyPlanDetailOut struct {
	ID          string                   `json:"id"`
	Title       string                   `json:"title"`
	Description string                   `json:"description,omitempty"`
	CreatedAt   string                   `json:"created_at"`
	CreatedBy   string                   `json:"created_by,omitempty"`
	Items       []studyPlanItemOut       `json:"items"`
	Attachments []studyPlanAttachmentOut `json:"attachments"`
}

func handleListStudyPlans(w http.ResponseWriter, r *http.Request) {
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
		SELECT p.id, p.title, COALESCE(p.description,''), p.created_at,
		       COALESCE(u.username,''),
		       (SELECT COUNT(*)::int FROM group_study_plan_items i WHERE i.plan_id = p.id),
		       (SELECT COUNT(*)::int FROM group_study_plan_attachments a WHERE a.plan_id = p.id)
		FROM group_study_plans p
		LEFT JOIN users u ON u.id = p.created_by
		WHERE p.group_id = $1
		ORDER BY p.created_at DESC`, gid)
	if err != nil {
		respondError(w, "Error al listar planes", 500)
		return
	}
	defer rows.Close()

	var out []studyPlanListOut
	for rows.Next() {
		var p studyPlanListOut
		var t time.Time
		if err := rows.Scan(&p.ID, &p.Title, &p.Description, &t, &p.CreatedBy, &p.ItemCount, &p.AttachmentCount); err != nil {
			respondError(w, "Error interno", 500)
			return
		}
		p.CreatedAt = t.UTC().Format(time.RFC3339)
		out = append(out, p)
	}
	if out == nil {
		out = []studyPlanListOut{}
	}
	respondJSON(w, out)
}

func handleCreateStudyPlan(w http.ResponseWriter, r *http.Request) {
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

	var body createStudyPlanBody
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		respondError(w, "JSON inválido", 400)
		return
	}
	title := strings.TrimSpace(body.Title)
	if title == "" || len(title) > 200 {
		respondError(w, "Título inválido", 400)
		return
	}
	if len(body.Items) > 100 {
		respondError(w, "Máximo 100 pasos por plan", 400)
		return
	}

	for i, it := range body.Items {
		kind := strings.TrimSpace(strings.ToLower(it.StepKind))
		if kind == "" {
			kind = "passage"
		}
		if kind != "passage" && kind != "free" {
			respondError(w, "Tipo de paso inválido en el paso "+strconv.Itoa(i+1)+" (usa passage o free)", 400)
			return
		}
		lbl := strings.TrimSpace(it.Label)
		if lbl == "" || len(lbl) > 120 {
			respondError(w, "Cada paso necesita una etiqueta (ej. Semana 1)", 400)
			return
		}
		if kind == "passage" {
			if it.BookID < 1 || it.Chapter < 1 || it.VerseStart < 1 || it.VerseEnd < 1 {
				respondError(w, "Referencias bíblicas inválidas en el paso "+strconv.Itoa(i+1), 400)
				return
			}
			if it.VerseStart > it.VerseEnd {
				respondError(w, "El versículo inicial no puede ser mayor que el final (paso "+strconv.Itoa(i+1)+")", 400)
				return
			}
		} else if it.BookID != 0 || it.Chapter != 0 || it.VerseStart != 0 || it.VerseEnd != 0 {
			// ignorar refs enviadas por error en paso libre
		}
		body.Items[i].Label = lbl
		body.Items[i].StepKind = kind
	}

	tx, err := db.Begin(r.Context())
	if err != nil {
		respondError(w, "Error interno", 500)
		return
	}
	defer tx.Rollback(r.Context())

	var pid string
	var created time.Time
	err = tx.QueryRow(r.Context(), `
		INSERT INTO group_study_plans (group_id, title, description, created_by)
		VALUES ($1, $2, $3, $4)
		RETURNING id, created_at`, gid, title, strings.TrimSpace(body.Description), userID).Scan(&pid, &created)
	if err != nil {
		respondError(w, "No se pudo crear el plan", 500)
		return
	}

	for i, it := range body.Items {
		if it.StepKind == "free" {
			_, err = tx.Exec(r.Context(), `
				INSERT INTO group_study_plan_items (plan_id, sort_order, label, step_kind, book_id, chapter, verse_start, verse_end, notes)
				VALUES ($1, $2, $3, 'free', NULL, NULL, NULL, NULL, $4)`,
				pid, i, it.Label, nullIfEmpty(it.Notes))
		} else {
			_, err = tx.Exec(r.Context(), `
				INSERT INTO group_study_plan_items (plan_id, sort_order, label, step_kind, book_id, chapter, verse_start, verse_end, notes)
				VALUES ($1, $2, $3, 'passage', $4, $5, $6, $7, $8)`,
				pid, i, it.Label, it.BookID, it.Chapter, it.VerseStart, it.VerseEnd, nullIfEmpty(it.Notes))
		}
		if err != nil {
			respondError(w, "Error al guardar los pasos del plan", 500)
			return
		}
	}

	if err := tx.Commit(r.Context()); err != nil {
		respondError(w, "Error interno", 500)
		return
	}

	w.WriteHeader(201)
	respondJSON(w, map[string]string{
		"id":         pid,
		"created_at": created.UTC().Format(time.RFC3339),
	})
}

func handleGetStudyPlan(w http.ResponseWriter, r *http.Request) {
	userID := r.Context().Value("userID").(string)
	gid := chi.URLParam(r, "groupID")
	planID := chi.URLParam(r, "planID")
	if _, err := uuid.Parse(gid); err != nil {
		respondError(w, "ID inválido", 400)
		return
	}
	if _, err := uuid.Parse(planID); err != nil {
		respondError(w, "ID de plan inválido", 400)
		return
	}
	if _, ok := groupMemberRole(r.Context(), userID, gid); !ok {
		respondError(w, "No perteneces a este grupo", 403)
		return
	}

	var out studyPlanDetailOut
	var t time.Time
	err := db.QueryRow(r.Context(), `
		SELECT p.id, p.title, COALESCE(p.description,''), p.created_at, COALESCE(u.username,'')
		FROM group_study_plans p
		LEFT JOIN users u ON u.id = p.created_by
		WHERE p.id = $1 AND p.group_id = $2`, planID, gid).Scan(
		&out.ID, &out.Title, &out.Description, &t, &out.CreatedBy)
	if err == pgx.ErrNoRows {
		respondError(w, "Plan no encontrado", 404)
		return
	}
	if err != nil {
		respondError(w, "Error interno", 500)
		return
	}
	out.CreatedAt = t.UTC().Format(time.RFC3339)

	rows, err := db.Query(r.Context(), `
		SELECT i.id, i.sort_order, i.label, COALESCE(NULLIF(trim(i.step_kind),''), 'passage'),
		       COALESCE(i.book_id, 0), COALESCE(b.name,''), COALESCE(i.chapter, 0),
		       COALESCE(i.verse_start, 0), COALESCE(i.verse_end, 0), COALESCE(i.notes,'')
		FROM group_study_plan_items i
		LEFT JOIN bible_books b ON b."idBook" = i.book_id
		WHERE i.plan_id = $1
		ORDER BY i.sort_order`, planID)
	if err != nil {
		respondError(w, "Error al cargar el plan", 500)
		return
	}
	defer rows.Close()

	for rows.Next() {
		var it studyPlanItemOut
		var notes string
		if err := rows.Scan(&it.ID, &it.SortOrder, &it.Label, &it.StepKind, &it.BookID, &it.BookName, &it.Chapter, &it.VerseStart, &it.VerseEnd, &notes); err != nil {
			respondError(w, "Error interno", 500)
			return
		}
		it.Notes = notes
		if it.StepKind == "free" {
			it.BookID = 0
			it.BookName = ""
			it.Chapter = 0
			it.VerseStart = 0
			it.VerseEnd = 0
		}
		out.Items = append(out.Items, it)
	}
	if out.Items == nil {
		out.Items = []studyPlanItemOut{}
	}

	atts, err := listStudyPlanAttachments(r.Context(), planID)
	if err != nil {
		respondError(w, "Error al cargar adjuntos", 500)
		return
	}
	out.Attachments = atts
	respondJSON(w, out)
}

func nullIfEmpty(s string) interface{} {
	s = strings.TrimSpace(s)
	if s == "" {
		return nil
	}
	return s
}
