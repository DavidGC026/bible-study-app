package main

import (
	"context"
	"errors"
	"net"
	"net/http"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"golang.org/x/crypto/bcrypt"
)

// ─── Middleware cabeceras de seguridad ─────────────────────

func securityHeadersMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("X-Frame-Options", "SAMEORIGIN")
		w.Header().Set("Referrer-Policy", "strict-origin-when-cross-origin")
		next.ServeHTTP(w, r)
	})
}

// ─── Normalización y red ───────────────────────────────────

func normalizeUsername(s string) string {
	return strings.TrimSpace(s)
}

func normalizeEmail(s string) string {
	return strings.ToLower(strings.TrimSpace(s))
}

func getClientIP(r *http.Request) string {
	if xff := r.Header.Get("X-Forwarded-For"); xff != "" {
		parts := strings.Split(xff, ",")
		return strings.TrimSpace(parts[0])
	}
	if xr := r.Header.Get("X-Real-IP"); xr != "" {
		return strings.TrimSpace(xr)
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return host
}

// ─── Configuración de seguridad (tabla security_settings) ──

type SecuritySettings struct {
	EnableAudit             bool
	RateLimitLoginPer10m    int
	RateLimitRegisterPer10m int
	MaxFailedAttempts       int
	LockMinutes             int
}

func getEffectiveSecuritySettings(ctx context.Context) SecuritySettings {
	def := SecuritySettings{
		EnableAudit:             true,
		RateLimitLoginPer10m:    20,
		RateLimitRegisterPer10m: 10,
		MaxFailedAttempts:       5,
		LockMinutes:             15,
	}
	var s SecuritySettings
	err := db.QueryRow(ctx, `
		SELECT enable_audit, rate_limit_login_per_10m, rate_limit_register_per_10m,
		       max_failed_attempts, lock_minutes
		FROM security_settings WHERE id = 1`,
	).Scan(&s.EnableAudit, &s.RateLimitLoginPer10m, &s.RateLimitRegisterPer10m,
		&s.MaxFailedAttempts, &s.LockMinutes)
	if err != nil {
		return def
	}
	if s.RateLimitLoginPer10m <= 0 {
		s.RateLimitLoginPer10m = def.RateLimitLoginPer10m
	}
	if s.RateLimitRegisterPer10m <= 0 {
		s.RateLimitRegisterPer10m = def.RateLimitRegisterPer10m
	}
	if s.MaxFailedAttempts <= 0 {
		s.MaxFailedAttempts = def.MaxFailedAttempts
	}
	if s.LockMinutes <= 0 {
		s.LockMinutes = def.LockMinutes
	}
	return s
}

func enforceRateLimit(ctx context.Context, endpoint, ip string, maxPerWindow int, window time.Duration) error {
	if maxPerWindow <= 0 || ip == "" {
		return nil
	}
	since := time.Now().Add(-window)
	var n int
	err := db.QueryRow(ctx, `
		SELECT COUNT(*) FROM login_attempt_audit
		WHERE endpoint = $1 AND ip = $2 AND created_at >= $3`,
		endpoint, ip, since).Scan(&n)
	if err != nil {
		return nil
	}
	if n >= maxPerWindow {
		return errors.New("rate limited")
	}
	return nil
}

type authAuditRecord struct {
	Endpoint  string
	Email     string
	IP        string
	UserAgent string
	Success   bool
	Reason    string
}

func auditAuthAttempt(ctx context.Context, rec authAuditRecord, enable bool) {
	if !enable || db == nil {
		return
	}
	_, _ = db.Exec(ctx, `
		INSERT INTO login_attempt_audit (endpoint, email, ip, user_agent, success, reason)
		VALUES ($1, $2, $3, $4, $5, $6)`,
		rec.Endpoint, rec.Email, rec.IP, rec.UserAgent, rec.Success, rec.Reason)
}

type authLockState struct {
	Active bool
}

func getActiveAuthLock(ctx context.Context, endpoint, emailNorm, ip string) authLockState {
	var until time.Time
	err := db.QueryRow(ctx, `
		SELECT blocked_until FROM auth_lockouts
		WHERE endpoint = $1 AND email_norm = $2 AND ip = $3`,
		endpoint, emailNorm, ip).Scan(&until)
	if err != nil {
		return authLockState{Active: false}
	}
	return authLockState{Active: time.Now().Before(until)}
}

func registerFailedAuthAttempt(ctx context.Context, endpoint, emailNorm, clientIP string, sec SecuritySettings) {
	if sec.MaxFailedAttempts <= 0 || sec.LockMinutes <= 0 {
		return
	}
	_, _ = db.Exec(ctx, `
		INSERT INTO auth_lockouts (endpoint, email_norm, ip, failed_count, blocked_until, last_failed_at)
		VALUES ($1, $2, $3, 1, NOW(), NOW())
		ON CONFLICT (endpoint, email_norm, ip) DO UPDATE SET
			failed_count = auth_lockouts.failed_count + 1,
			last_failed_at = NOW(),
			blocked_until = CASE
				WHEN auth_lockouts.failed_count + 1 >= $4
				THEN NOW() + ($5 * INTERVAL '1 minute')
				ELSE auth_lockouts.blocked_until
			END`,
		endpoint, emailNorm, clientIP, sec.MaxFailedAttempts, sec.LockMinutes)
}

func clearAuthLock(ctx context.Context, endpoint, emailNorm, clientIP string) {
	_, _ = db.Exec(ctx, `
		DELETE FROM auth_lockouts WHERE endpoint = $1 AND email_norm = $2 AND ip = $3`,
		endpoint, emailNorm, clientIP)
}

// ─── Perfil de usuario ─────────────────────────────────────

type profileUpdateRequest struct {
	Username string `json:"username"`
	Email    string `json:"email"`
	Password string `json:"password"`
}

func handleUpdateProfile(w http.ResponseWriter, r *http.Request) {
	userID := r.Context().Value("userID").(string)
	var req profileUpdateRequest
	if err := decodeJSONBody(w, r, &req, 32*1024); err != nil {
		respondError(w, err.Error(), 400)
		return
	}
	req.Username = normalizeUsername(req.Username)
	req.Email = normalizeEmail(req.Email)
	if req.Username == "" && req.Email == "" && req.Password == "" {
		respondError(w, "Nada que actualizar", 400)
		return
	}
	if req.Username != "" && !isValidUsername(req.Username) {
		respondError(w, "Nombre de usuario inválido", 400)
		return
	}
	if req.Email != "" && !isValidEmail(req.Email) {
		respondError(w, "Correo inválido", 400)
		return
	}
	if req.Password != "" && len(req.Password) < 6 {
		respondError(w, "La contraseña debe tener al menos 6 caracteres", 400)
		return
	}

	ctx := r.Context()
	var err error
	if req.Username != "" {
		_, err = db.Exec(ctx, `UPDATE users SET username = $1 WHERE id = $2`, req.Username, userID)
		if err != nil {
			if strings.Contains(err.Error(), "duplicate") || strings.Contains(err.Error(), "unique") {
				respondError(w, "Nombre de usuario ya en uso", 409)
				return
			}
			respondError(w, "No se pudo actualizar el perfil", 500)
			return
		}
	}
	if req.Email != "" {
		_, err = db.Exec(ctx, `UPDATE users SET email = $1 WHERE id = $2`, req.Email, userID)
		if err != nil {
			if strings.Contains(err.Error(), "duplicate") || strings.Contains(err.Error(), "unique") {
				respondError(w, "Correo ya en uso", 409)
				return
			}
			respondError(w, "No se pudo actualizar el perfil", 500)
			return
		}
	}
	if req.Password != "" {
		hash, herr := bcrypt.GenerateFromPassword([]byte(req.Password), 10)
		if herr != nil {
			respondError(w, "Error al procesar la contraseña", 500)
			return
		}
		_, err = db.Exec(ctx, `UPDATE users SET password_hash = $1 WHERE id = $2`, string(hash), userID)
		if err != nil {
			respondError(w, "No se pudo actualizar la contraseña", 500)
			return
		}
	}
	handleMe(w, r)
}

// ─── Calendario ────────────────────────────────────────────

type calendarEvent struct {
	ID         string   `json:"id"`
	Title      string   `json:"title"`
	StartAt    string   `json:"start_at"`
	EndAt      string   `json:"end_at"`
	Attendees  []string `json:"attendees"`
	Color      string   `json:"color"`
	Organizer  string   `json:"organizer"`
	CreatedBy  *string  `json:"created_by,omitempty"`
	CreatedAt  string   `json:"created_at"`
}

func handleListCalendarEvents(w http.ResponseWriter, r *http.Request) {
	userID := r.Context().Value("userID").(string)
	rows, err := db.Query(r.Context(), `
		SELECT e.id, e.title, e.start_at, e.end_at, e.attendees, e.color, e.organizer, e.created_by, e.created_at
		FROM calendar_events e
		WHERE e.created_by = $1::uuid
		   OR EXISTS (
		     SELECT 1 FROM calendar_event_invites i
		     WHERE i.event_id = e.id AND i.user_id = $1::uuid
		   )
		ORDER BY e.start_at ASC`,
		userID)
	if err != nil {
		respondError(w, "Error al listar eventos", 500)
		return
	}
	defer rows.Close()

	var out []calendarEvent
	for rows.Next() {
		var ev calendarEvent
		var createdBy *string
		var startAt, endAt, createdAt time.Time
		if err := rows.Scan(&ev.ID, &ev.Title, &startAt, &endAt, &ev.Attendees, &ev.Color, &ev.Organizer, &createdBy, &createdAt); err != nil {
			respondError(w, "Error al leer eventos", 500)
			return
		}
		ev.StartAt = startAt.UTC().Format(time.RFC3339)
		ev.EndAt = endAt.UTC().Format(time.RFC3339)
		ev.CreatedAt = createdAt.UTC().Format(time.RFC3339)
		ev.CreatedBy = createdBy
		out = append(out, ev)
	}
	if out == nil {
		out = []calendarEvent{}
	}
	respondJSON(w, out)
}

type createCalendarEventRequest struct {
	Title     string   `json:"title"`
	StartAt   string   `json:"start_at"`
	EndAt     string   `json:"end_at"`
	Attendees []string `json:"attendees"`
	Color     string   `json:"color"`
	Organizer string   `json:"organizer"`
}

func handleCreateCalendarEvent(w http.ResponseWriter, r *http.Request) {
	userID := r.Context().Value("userID").(string)
	var req createCalendarEventRequest
	if err := decodeJSONBody(w, r, &req, 64*1024); err != nil {
		respondError(w, err.Error(), 400)
		return
	}
	req.Title = strings.TrimSpace(req.Title)
	if req.Title == "" {
		respondError(w, "El título es obligatorio", 400)
		return
	}
	startAt, err1 := time.Parse(time.RFC3339, req.StartAt)
	endAt, err2 := time.Parse(time.RFC3339, req.EndAt)
	if err1 != nil || err2 != nil {
		respondError(w, "start_at y end_at deben ser ISO8601 (RFC3339)", 400)
		return
	}
	if !endAt.After(startAt) {
		respondError(w, "end_at debe ser posterior a start_at", 400)
		return
	}
	if req.Attendees == nil {
		req.Attendees = []string{}
	}
	if req.Color == "" {
		req.Color = "#6366f1"
	}
	uid, err := uuid.Parse(userID)
	if err != nil {
		respondError(w, "Sesión inválida", 401)
		return
	}
	var evID uuid.UUID
	err = db.QueryRow(r.Context(), `
		INSERT INTO calendar_events (title, start_at, end_at, attendees, color, organizer, created_by)
		VALUES ($1, $2, $3, $4, $5, $6, $7)
		RETURNING id`,
		req.Title, startAt, endAt, req.Attendees, req.Color, strings.TrimSpace(req.Organizer), uid).Scan(&evID)
	if err != nil {
		respondError(w, "No se pudo crear el evento", 500)
		return
	}
	w.WriteHeader(201)
	respondJSON(w, map[string]string{"id": evID.String()})
}

// ─── Admin ─────────────────────────────────────────────────

func requireAdmin(w http.ResponseWriter, r *http.Request) bool {
	userID := r.Context().Value("userID").(string)
	var role string
	err := db.QueryRow(r.Context(), `SELECT role FROM users WHERE id = $1`, userID).Scan(&role)
	if err != nil || role != "admin" {
		respondError(w, "Se requiere rol administrador", 403)
		return false
	}
	return true
}

func handleGetSecuritySettings(w http.ResponseWriter, r *http.Request) {
	if !requireAdmin(w, r) {
		return
	}
	var s struct {
		EnableAudit             bool `json:"enable_audit"`
		RateLimitLoginPer10m    int  `json:"rate_limit_login_per_10m"`
		RateLimitRegisterPer10m int  `json:"rate_limit_register_per_10m"`
		MaxFailedAttempts       int  `json:"max_failed_attempts"`
		LockMinutes             int  `json:"lock_minutes"`
	}
	err := db.QueryRow(r.Context(), `
		SELECT enable_audit, rate_limit_login_per_10m, rate_limit_register_per_10m,
		       max_failed_attempts, lock_minutes
		FROM security_settings WHERE id = 1`,
	).Scan(&s.EnableAudit, &s.RateLimitLoginPer10m, &s.RateLimitRegisterPer10m,
		&s.MaxFailedAttempts, &s.LockMinutes)
	if err != nil {
		respondError(w, "No se pudo leer la configuración", 500)
		return
	}
	respondJSON(w, s)
}

type updateSecuritySettingsRequest struct {
	EnableAudit             *bool `json:"enable_audit"`
	RateLimitLoginPer10m    *int  `json:"rate_limit_login_per_10m"`
	RateLimitRegisterPer10m *int  `json:"rate_limit_register_per_10m"`
	MaxFailedAttempts       *int  `json:"max_failed_attempts"`
	LockMinutes             *int  `json:"lock_minutes"`
}

func handleUpdateSecuritySettings(w http.ResponseWriter, r *http.Request) {
	if !requireAdmin(w, r) {
		return
	}
	var req updateSecuritySettingsRequest
	if err := decodeJSONBody(w, r, &req, 8*1024); err != nil {
		respondError(w, err.Error(), 400)
		return
	}
	_, err := db.Exec(r.Context(), `
		UPDATE security_settings SET
			enable_audit = COALESCE($1, enable_audit),
			rate_limit_login_per_10m = COALESCE($2, rate_limit_login_per_10m),
			rate_limit_register_per_10m = COALESCE($3, rate_limit_register_per_10m),
			max_failed_attempts = COALESCE($4, max_failed_attempts),
			lock_minutes = COALESCE($5, lock_minutes),
			updated_at = NOW()
		WHERE id = 1`,
		req.EnableAudit, req.RateLimitLoginPer10m, req.RateLimitRegisterPer10m,
		req.MaxFailedAttempts, req.LockMinutes)
	if err != nil {
		respondError(w, "No se pudo guardar", 500)
		return
	}
	handleGetSecuritySettings(w, r)
}

type loginAuditRow struct {
	ID        int64  `json:"id"`
	Endpoint  string `json:"endpoint"`
	Email     string `json:"email"`
	IP        string `json:"ip"`
	UserAgent string `json:"user_agent"`
	Success   bool   `json:"success"`
	Reason    string `json:"reason"`
	CreatedAt string `json:"created_at"`
}

func handleListLoginAudit(w http.ResponseWriter, r *http.Request) {
	if !requireAdmin(w, r) {
		return
	}
	rows, err := db.Query(r.Context(), `
		SELECT id, endpoint, email, ip, user_agent, success, reason, created_at
		FROM login_attempt_audit
		ORDER BY created_at DESC
		LIMIT 300`)
	if err != nil {
		respondError(w, "Error al listar auditoría", 500)
		return
	}
	defer rows.Close()
	var out []loginAuditRow
	for rows.Next() {
		var row loginAuditRow
		var t time.Time
		if err := rows.Scan(&row.ID, &row.Endpoint, &row.Email, &row.IP, &row.UserAgent, &row.Success, &row.Reason, &t); err != nil {
			respondError(w, "Error al leer auditoría", 500)
			return
		}
		row.CreatedAt = t.UTC().Format(time.RFC3339)
		out = append(out, row)
	}
	if out == nil {
		out = []loginAuditRow{}
	}
	respondJSON(w, out)
}

type adminUserRow struct {
	ID       string `json:"id"`
	Username string `json:"username"`
	Email    string `json:"email"`
	Role     string `json:"role"`
}

func handleListUsersForAdmin(w http.ResponseWriter, r *http.Request) {
	if !requireAdmin(w, r) {
		return
	}
	rows, err := db.Query(r.Context(), `
		SELECT id, username, email, role FROM users ORDER BY created_at ASC`)
	if err != nil {
		respondError(w, "Error al listar usuarios", 500)
		return
	}
	defer rows.Close()
	var out []adminUserRow
	for rows.Next() {
		var u adminUserRow
		if err := rows.Scan(&u.ID, &u.Username, &u.Email, &u.Role); err != nil {
			respondError(w, "Error al leer usuarios", 500)
			return
		}
		out = append(out, u)
	}
	if out == nil {
		out = []adminUserRow{}
	}
	respondJSON(w, out)
}

type setRoleRequest struct {
	Role string `json:"role"`
}

func handleSetUserRole(w http.ResponseWriter, r *http.Request) {
	if !requireAdmin(w, r) {
		return
	}
	targetID := chi.URLParam(r, "userID")
	if _, err := uuid.Parse(targetID); err != nil {
		respondError(w, "ID de usuario inválido", 400)
		return
	}
	var req setRoleRequest
	if err := decodeJSONBody(w, r, &req, 1024); err != nil {
		respondError(w, err.Error(), 400)
		return
	}
	if req.Role != "admin" && req.Role != "member" {
		respondError(w, "Rol debe ser admin o member", 400)
		return
	}
	actorID := r.Context().Value("userID").(string)
	if targetID == actorID && req.Role != "admin" {
		respondError(w, "No puedes quitarte el rol admin a ti mismo", 400)
		return
	}
	tag, err := db.Exec(r.Context(), `UPDATE users SET role = $1 WHERE id = $2`, req.Role, targetID)
	if err != nil {
		respondError(w, "No se pudo actualizar el rol", 500)
		return
	}
	if tag.RowsAffected() == 0 {
		respondError(w, "Usuario no encontrado", 404)
		return
	}
	respondJSON(w, map[string]string{"ok": "role_updated"})
}
