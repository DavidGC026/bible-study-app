package main

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

// ─── Modelos ───────────────────────────────────────────────────────────────

type StudyGroup struct {
	ID         string `json:"id"`
	Name       string `json:"name"`
	InviteCode string `json:"invite_code,omitempty"`
	Role       string `json:"role,omitempty"`
	Members    int    `json:"member_count,omitempty"`
	CreatedAt  string `json:"created_at"`
}

type GroupMember struct {
	UserID   string `json:"user_id"`
	Username string `json:"username"`
	Role     string `json:"role"`
}

type GroupNote struct {
	ID        string `json:"id"`
	Content   string `json:"content"`
	CreatedAt string `json:"created_at"`
	Author    string `json:"author"`
	BookName  string `json:"book_name"`
	BookID    int    `json:"book_id"`
	Chapter   int    `json:"chapter"`
	Verse     int    `json:"verse"`
	VerseText string `json:"verse_text,omitempty"`
}

type createGroupBody struct {
	Name string `json:"name"`
}

type joinGroupBody struct {
	InviteCode string `json:"invite_code"`
}

type createNoteBody struct {
	BookID  int    `json:"book_id"`
	Chapter int    `json:"chapter"`
	Verse   int    `json:"verse"`
	Content string `json:"content"`
}

func generateInviteCode() (string, error) {
	var b [4]byte
	if _, err := rand.Read(b[:]); err != nil {
		return "", err
	}
	return strings.ToUpper(hex.EncodeToString(b[:])), nil
}

func groupMemberRole(ctx context.Context, userID, groupID string) (string, bool) {
	var role string
	err := db.QueryRow(ctx,
		`SELECT role FROM group_users WHERE user_id = $1 AND group_id = $2`,
		userID, groupID).Scan(&role)
	if err != nil {
		return "", false
	}
	return role, true
}

// ─── Handlers ──────────────────────────────────────────────────────────────

func handleCreateGroup(w http.ResponseWriter, r *http.Request) {
	userID := r.Context().Value("userID").(string)

	var body createGroupBody
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		respondError(w, "JSON inválido", 400)
		return
	}
	name := strings.TrimSpace(body.Name)
	if name == "" || len(name) > 100 {
		respondError(w, "Nombre del grupo inválido", 400)
		return
	}

	for attempt := 0; attempt < 12; attempt++ {
		code, err := generateInviteCode()
		if err != nil {
			respondError(w, "Error interno", 500)
			return
		}
		tx, err := db.Begin(r.Context())
		if err != nil {
			respondError(w, "Error interno", 500)
			return
		}
		var gid string
		err = tx.QueryRow(r.Context(),
			`INSERT INTO groups (name, invite_code) VALUES ($1, $2) RETURNING id`,
			name, code).Scan(&gid)
		if err != nil {
			_ = tx.Rollback(r.Context())
			var pgErr *pgconn.PgError
			if errors.As(err, &pgErr) && pgErr.Code == "23505" {
				continue
			}
			if strings.Contains(err.Error(), "unique") || strings.Contains(err.Error(), "duplicate") {
				continue
			}
			respondError(w, "Error al crear grupo", 500)
			return
		}
		_, err = tx.Exec(r.Context(),
			`INSERT INTO group_users (group_id, user_id, role) VALUES ($1, $2, 'admin')`,
			gid, userID)
		if err != nil {
			_ = tx.Rollback(r.Context())
			respondError(w, "Error al crear membresía", 500)
			return
		}
		if err := tx.Commit(r.Context()); err != nil {
			respondError(w, "Error interno", 500)
			return
		}
		var created time.Time
		_ = db.QueryRow(r.Context(), `SELECT created_at FROM groups WHERE id = $1`, gid).Scan(&created)
		respondJSON(w, StudyGroup{
			ID: gid, Name: name, InviteCode: code, Role: "admin",
			CreatedAt: created.UTC().Format(time.RFC3339),
		})
		return
	}
	respondError(w, "No se pudo generar código de invitación", 500)
}

func handleListMyGroups(w http.ResponseWriter, r *http.Request) {
	userID := r.Context().Value("userID").(string)

	rows, err := db.Query(r.Context(), `
		SELECT g.id, g.name, g.invite_code, gu.role, g.created_at,
		       (SELECT COUNT(*)::int FROM group_users gu2 WHERE gu2.group_id = g.id)
		FROM groups g
		JOIN group_users gu ON gu.group_id = g.id AND gu.user_id = $1
		ORDER BY g.created_at DESC`, userID)
	if err != nil {
		respondError(w, "Error al listar grupos", 500)
		return
	}
	defer rows.Close()

	var out []StudyGroup
	for rows.Next() {
		var g StudyGroup
		var t time.Time
		if err := rows.Scan(&g.ID, &g.Name, &g.InviteCode, &g.Role, &t, &g.Members); err != nil {
			respondError(w, "Error al leer grupos", 500)
			return
		}
		g.CreatedAt = t.UTC().Format(time.RFC3339)
		out = append(out, g)
	}
	if out == nil {
		out = []StudyGroup{}
	}
	respondJSON(w, out)
}

func handleJoinGroup(w http.ResponseWriter, r *http.Request) {
	userID := r.Context().Value("userID").(string)

	var body joinGroupBody
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		respondError(w, "JSON inválido", 400)
		return
	}
	code := strings.TrimSpace(strings.ToUpper(body.InviteCode))
	if len(code) < 4 {
		respondError(w, "Código de invitación inválido", 400)
		return
	}

	var gid string
	err := db.QueryRow(r.Context(),
		`SELECT id FROM groups WHERE invite_code = $1`, code).Scan(&gid)
	if err == pgx.ErrNoRows {
		respondError(w, "Grupo no encontrado", 404)
		return
	}
	if err != nil {
		respondError(w, "Error interno", 500)
		return
	}

	_, err = db.Exec(r.Context(),
		`INSERT INTO group_users (group_id, user_id, role) VALUES ($1, $2, 'member')
		 ON CONFLICT (group_id, user_id) DO NOTHING`, gid, userID)
	if err != nil {
		respondError(w, "No se pudo unir al grupo", 500)
		return
	}

	var role string
	_ = db.QueryRow(r.Context(),
		`SELECT role FROM group_users WHERE group_id = $1 AND user_id = $2`, gid, userID).Scan(&role)

	var name, inviteCode string
	var created time.Time
	_ = db.QueryRow(r.Context(),
		`SELECT name, invite_code, created_at FROM groups WHERE id = $1`, gid).Scan(&name, &inviteCode, &created)

	respondJSON(w, StudyGroup{
		ID: gid, Name: name, InviteCode: inviteCode, Role: role,
		CreatedAt: created.UTC().Format(time.RFC3339),
	})
}

func handleGetGroup(w http.ResponseWriter, r *http.Request) {
	userID := r.Context().Value("userID").(string)
	gid := chi.URLParam(r, "groupID")
	if _, err := uuid.Parse(gid); err != nil {
		respondError(w, "ID inválido", 400)
		return
	}

	role, ok := groupMemberRole(r.Context(), userID, gid)
	if !ok {
		respondError(w, "No perteneces a este grupo", 403)
		return
	}

	var g StudyGroup
	var t time.Time
	err := db.QueryRow(r.Context(), `
		SELECT g.name, g.invite_code, g.created_at,
		       (SELECT COUNT(*)::int FROM group_users gu WHERE gu.group_id = g.id)
		FROM groups g WHERE g.id = $1`, gid).Scan(&g.Name, &g.InviteCode, &t, &g.Members)
	if err == pgx.ErrNoRows {
		respondError(w, "Grupo no encontrado", 404)
		return
	}
	if err != nil {
		respondError(w, "Error interno", 500)
		return
	}
	g.ID = gid
	g.Role = role
	g.CreatedAt = t.UTC().Format(time.RFC3339)
	respondJSON(w, g)
}

func handleListGroupMembers(w http.ResponseWriter, r *http.Request) {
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
		SELECT u.id, u.username, gu.role
		FROM group_users gu
		JOIN users u ON u.id = gu.user_id
		WHERE gu.group_id = $1
		ORDER BY CASE gu.role WHEN 'admin' THEN 0 ELSE 1 END, u.username`, gid)
	if err != nil {
		respondError(w, "Error al listar miembros", 500)
		return
	}
	defer rows.Close()

	var out []GroupMember
	for rows.Next() {
		var m GroupMember
		if err := rows.Scan(&m.UserID, &m.Username, &m.Role); err != nil {
			respondError(w, "Error interno", 500)
			return
		}
		out = append(out, m)
	}
	if out == nil {
		out = []GroupMember{}
	}
	respondJSON(w, out)
}

func handleListGroupNotes(w http.ResponseWriter, r *http.Request) {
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
		SELECT n.id, n.content, n.created_at, u.username,
		       b.name, v."idBook", v.chapter, v.verse, v.text
		FROM notes n
		JOIN users u ON u.id = n.author_id
		LEFT JOIN bible_verses v ON v."idVerse" = n.verse_id
		LEFT JOIN bible_books b ON b."idBook" = v."idBook"
		WHERE n.group_id = $1
		ORDER BY n.created_at DESC
		LIMIT 200`, gid)
	if err != nil {
		respondError(w, "Error al listar notas", 500)
		return
	}
	defer rows.Close()

	var out []GroupNote
	for rows.Next() {
		var n GroupNote
		var t time.Time
		var bookName *string
		var bookID *int
		var ch, vs *int
		var vtext *string
		if err := rows.Scan(&n.ID, &n.Content, &t, &n.Author, &bookName, &bookID, &ch, &vs, &vtext); err != nil {
			respondError(w, "Error interno", 500)
			return
		}
		n.CreatedAt = t.UTC().Format(time.RFC3339)
		if bookName != nil {
			n.BookName = *bookName
		}
		if bookID != nil {
			n.BookID = *bookID
		}
		if ch != nil {
			n.Chapter = *ch
		}
		if vs != nil {
			n.Verse = *vs
		}
		if vtext != nil {
			n.VerseText = *vtext
		}
		out = append(out, n)
	}
	if out == nil {
		out = []GroupNote{}
	}
	respondJSON(w, out)
}

func handleCreateGroupNote(w http.ResponseWriter, r *http.Request) {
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

	var body createNoteBody
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		respondError(w, "JSON inválido", 400)
		return
	}
	content := strings.TrimSpace(body.Content)
	if content == "" || len(content) > 8000 {
		respondError(w, "El mensaje es inválido", 400)
		return
	}
	if body.BookID < 1 || body.Chapter < 1 || body.Verse < 1 {
		respondError(w, "Referencia bíblica inválida", 400)
		return
	}

	var verseID int
	err := db.QueryRow(r.Context(),
		`SELECT "idVerse" FROM bible_verses WHERE "idBook" = $1 AND chapter = $2 AND verse = $3`,
		body.BookID, body.Chapter, body.Verse).Scan(&verseID)
	if err == pgx.ErrNoRows {
		respondError(w, "Versículo no encontrado", 404)
		return
	}
	if err != nil {
		respondError(w, "Error interno", 500)
		return
	}

	var nid string
	var created time.Time
	err = db.QueryRow(r.Context(),
		`INSERT INTO notes (group_id, verse_id, author_id, content)
		 VALUES ($1, $2, $3, $4)
		 RETURNING id, created_at`, gid, verseID, userID, content).Scan(&nid, &created)
	if err != nil {
		respondError(w, "No se pudo guardar la nota", 500)
		return
	}

	w.WriteHeader(201)
	respondJSON(w, map[string]string{
		"id":         nid,
		"created_at": created.UTC().Format(time.RFC3339),
	})
}
