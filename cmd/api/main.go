package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/mail"
	"os"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/go-chi/cors"
	"github.com/golang-jwt/jwt/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"golang.org/x/crypto/bcrypt"
)

// ─── Modelos ───────────────────────────────────────────────

type Book struct {
	ID        int    `json:"id"`
	Name      string `json:"name"`
	Testament string `json:"testament"`
}

type Verse struct {
	ID      int    `json:"id"`
	Book    int    `json:"book"`
	Chapter int    `json:"chapter"`
	Verse   int    `json:"verse"`
	Text    string `json:"text"`
}

type SearchResult struct {
	BookName string `json:"book_name"`
	BookID   int    `json:"book_id"`
	Chapter  int    `json:"chapter"`
	Verse    int    `json:"verse"`
	Text     string `json:"text"`
}

type User struct {
	ID       string `json:"id"`
	Username string `json:"username"`
	Email    string `json:"email"`
	Role     string `json:"role,omitempty"`
}

type RegisterRequest struct {
	Username string `json:"username"`
	Email    string `json:"email"`
	Password string `json:"password"`
}

type LoginRequest struct {
	Email    string `json:"email"`
	Password string `json:"password"`
}

type AuthResponse struct {
	Token string `json:"token"`
	User  User   `json:"user"`
}

// ─── Base de Datos y Config ────────────────────────────────

var db *pgxpool.Pool
var jwtSecret []byte
var usernamePattern = regexp.MustCompile(`^[a-zA-Z0-9._-]{3,50}$`)
var dummyPasswordHash []byte

func init() {
	h, err := bcrypt.GenerateFromPassword([]byte("dummy-not-used-password"), 10)
	if err == nil {
		dummyPasswordHash = h
	}
}

// ─── Main ──────────────────────────────────────────────────

func main() {
	dbURL := os.Getenv("DATABASE_URL")
	if dbURL == "" {
		dbURL = "postgres://bible_admin:supersecret_dev123@localhost:5432/bibledb?sslmode=disable"
	}

	secret := os.Getenv("JWT_SECRET")
	if secret == "" {
		secret = "biblia_jwt_secret_2026_templo"
	}
	jwtSecret = []byte(secret)

	var err error
	db, err = pgxpool.New(context.Background(), dbURL)
	if err != nil {
		log.Printf("No se pudo conectar a la base de datos: %v\n", err)
		log.Println("Para la app en la nube: estudio-biblico-desktop")
		os.Exit(1)
	}
	defer db.Close()

	if err := db.Ping(context.Background()); err != nil {
		log.Printf("No se pudo hacer ping a la BD: %v\n", err)
		log.Println("")
		log.Println("Este comando es el SERVIDOR (API + base de datos local). Necesita PostgreSQL.")
		log.Println("Para usar la aplicación contra bible.dvguzman.com, ejecuta en su lugar:")
		log.Println("  estudio-biblico-desktop")
		log.Println("")
		log.Println("Servidor local: instala PostgreSQL, importa los SQL de /usr/share/estudio-biblico/sql/")
		log.Println("y revisa DATABASE_URL en /etc/estudio-biblico/server.conf")
		os.Exit(1)
	}
	log.Println("Conexión a PostgreSQL establecida correctamente")

	runStartupMigrations(context.Background())

	initUploadDir()

	// Sembrar usuarios de prueba
	seedTestUsers()

	debateHub := newDebateHub()

	// ─── Router Chi ────────────────────────────────────────
	r := chi.NewRouter()
	r.Use(middleware.Logger)
	r.Use(middleware.Recoverer)
	r.Use(middleware.Compress(5))
	r.Use(securityHeadersMiddleware)
	r.Use(cors.Handler(cors.Options{
		AllowedOrigins:   []string{"https://*", "http://*"},
		AllowedMethods:   []string{"GET", "POST", "PUT", "DELETE", "OPTIONS"},
		AllowedHeaders:   []string{"Accept", "Authorization", "Content-Type"},
		AllowCredentials: true,
		MaxAge:           300,
	}))

	// Health para balanceadores / curl (la raíz / sirve la SPA si hay WEB_DIR)
	r.Get("/health", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]string{
			"status":  "ok",
			"message": "API de Estudio Bíblico - Funcionando",
		})
	})

	// ─── Rutas Públicas ────────────────────────────────────
	r.Route("/api", func(r chi.Router) {
		// Auth
		r.Post("/auth/register", handleRegister)
		r.Post("/auth/login", handleLogin)

		// Biblia (público)
		r.Get("/books", getBooks)
		r.Get("/books/{bookId}/chapters/{chapter}", getVerses)
		r.Get("/books/{bookId}/chapter-count", getChapterCount)
		r.Get("/search", searchVerses)
		r.Get("/bible/snapshot", handleBibleSnapshot)

		// Debate en vivo (WebSocket; token JWT en query ?token=)
		r.Get("/ws/debate", handleDebateWebSocket(debateHub))

		// Archivos subidos al chat (sin JWT; nombre opaco UUID)
		r.Get("/public/files/{name}", servePublicFile)

		// ─── Rutas Protegidas ──────────────────────────────
		r.Group(func(r chi.Router) {
			r.Use(authMiddleware)
			r.Get("/auth/me", handleMe)
			r.Put("/auth/profile", handleUpdateProfile)

			r.Post("/groups", handleCreateGroup)
			r.Get("/groups", handleListMyGroups)
			r.Post("/groups/join", handleJoinGroup)
			r.Get("/groups/{groupID}", handleGetGroup)
			r.Get("/groups/{groupID}/members", handleListGroupMembers)
			r.Get("/groups/{groupID}/notes", handleListGroupNotes)
			r.Post("/groups/{groupID}/notes", handleCreateGroupNote)
			r.Get("/groups/{groupID}/chat", handleListGroupChat)
			r.Post("/groups/{groupID}/chat", handlePostGroupChat)
			r.Get("/groups/{groupID}/study-plans/{planID}", handleGetStudyPlan)
			r.Get("/groups/{groupID}/study-plans", handleListStudyPlans)
			r.Post("/groups/{groupID}/study-plans", handleCreateStudyPlan)
			r.Post("/groups/{groupID}/study-plans/{planID}/attachments", handlePostStudyPlanAttachment)

			r.Get("/notebooks/{notebookID}/notes/{noteID}", handleGetPersonalNote)
			r.Put("/notebooks/{notebookID}/notes/{noteID}", handleUpdatePersonalNote)
			r.Delete("/notebooks/{notebookID}/notes/{noteID}", handleDeletePersonalNote)
			r.Get("/notebooks/{notebookID}/notes", handleListPersonalNotes)
			r.Post("/notebooks/{notebookID}/notes", handleCreatePersonalNote)
			r.Get("/notebooks/{notebookID}", handleGetPersonalNotebook)
			r.Put("/notebooks/{notebookID}", handleUpdatePersonalNotebook)
			r.Delete("/notebooks/{notebookID}", handleDeletePersonalNotebook)
			r.Get("/notebooks", handleListPersonalNotebooks)
			r.Post("/notebooks", handleCreatePersonalNotebook)

			r.Get("/reading-progress", handleGetReadingProgress)
			r.Get("/reading-progress/status", handleGetReadingChapterStatus)
			r.Put("/reading-progress", handlePutReadingProgress)

			r.Get("/my-verse-notes", handleListMyVerseNotes)
			r.Put("/my-verse-notes", handlePutMyVerseNote)

			r.Get("/my-verse-highlights/all", handleListAllMyHighlights)
			r.Get("/my-verse-highlights", handleListMyVerseHighlightsChapter)
			r.Put("/my-verse-highlights", handlePutMyVerseHighlight)

			r.Get("/my-verse-bookmarks/all", handleListAllMyBookmarks)
			r.Get("/my-verse-bookmarks", handleListMyVerseBookmarksChapter)
			r.Put("/my-verse-bookmarks", handlePutMyVerseBookmark)

			r.Get("/calendar/events", handleListCalendarEvents)
			r.Post("/calendar/events", handleCreateCalendarEvent)

			r.Get("/admin/security-settings", handleGetSecuritySettings)
			r.Put("/admin/security-settings", handleUpdateSecuritySettings)
			r.Get("/admin/login-audit", handleListLoginAudit)
			r.Get("/admin/users", handleListUsersForAdmin)
			r.Put("/admin/users/{userID}/role", handleSetUserRole)

			r.Get("/sync/pull", handleSyncPull)
			r.Post("/sync/push", handleSyncPush)
		})
	})

	// ─── Frontend estático (SPA) ──────────────────────────
	webDir := os.Getenv("WEB_DIR")
	if webDir == "" {
		webDir = "frontend/dist"
	}
	if info, err := os.Stat(webDir); err == nil && info.IsDir() {
		fs := http.FileServer(http.Dir(webDir))
		r.Get("/*", func(w http.ResponseWriter, req *http.Request) {
			path := webDir + req.URL.Path
			if _, err := os.Stat(path); os.IsNotExist(err) {
				w.Header().Set("Cache-Control", "no-cache, must-revalidate")
				http.ServeFile(w, req, webDir+"/index.html")
				return
			}
			// Entrada SPA (p. ej. Electron o navegador): no cachear el documento raíz.
			if req.URL.Path == "/" || req.URL.Path == "/index.html" {
				w.Header().Set("Cache-Control", "no-cache, must-revalidate")
			}
			fs.ServeHTTP(w, req)
		})
		log.Printf("Sirviendo frontend desde %s", webDir)
	} else {
		r.Get("/", func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			json.NewEncoder(w).Encode(map[string]string{
				"status":  "ok",
				"message": "API de Estudio Bíblico - Funcionando (sin frontend)",
			})
		})
		log.Printf("WEB_DIR=%s no encontrado, solo API", webDir)
	}

	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}
	log.Printf("Servidor escuchando en :%s\n", port)
	log.Fatal(http.ListenAndServe(":"+port, r))
}

// ─── Auth Handlers ─────────────────────────────────────────

func handleRegister(w http.ResponseWriter, r *http.Request) {
	var req RegisterRequest
	if err := decodeJSONBody(w, r, &req, 16*1024); err != nil {
		respondError(w, err.Error(), 400)
		return
	}

	req.Username = normalizeUsername(req.Username)
	req.Email = normalizeEmail(req.Email)
	clientIP := getClientIP(r)
	security := getEffectiveSecuritySettings(r.Context())

	if err := enforceRateLimit(r.Context(), "register", clientIP, security.RateLimitRegisterPer10m, 10*time.Minute); err != nil {
		auditAuthAttempt(r.Context(), authAuditRecord{
			Endpoint:  "register",
			Email:     req.Email,
			IP:        clientIP,
			UserAgent: r.UserAgent(),
			Success:   false,
			Reason:    "rate_limited",
		}, security.EnableAudit)
		respondError(w, "Demasiados intentos. Intenta nuevamente en unos minutos.", 429)
		return
	}

	if req.Username == "" || req.Email == "" || req.Password == "" {
		registerFailedAuthAttempt(r.Context(), "register", req.Email, clientIP, security)
		auditAuthAttempt(r.Context(), authAuditRecord{
			Endpoint:  "register",
			Email:     req.Email,
			IP:        clientIP,
			UserAgent: r.UserAgent(),
			Success:   false,
			Reason:    "missing_fields",
		}, security.EnableAudit)
		respondError(w, "Todos los campos son requeridos", 400)
		return
	}

	if !isValidUsername(req.Username) {
		registerFailedAuthAttempt(r.Context(), "register", req.Email, clientIP, security)
		auditAuthAttempt(r.Context(), authAuditRecord{
			Endpoint:  "register",
			Email:     req.Email,
			IP:        clientIP,
			UserAgent: r.UserAgent(),
			Success:   false,
			Reason:    "invalid_username",
		}, security.EnableAudit)
		respondError(w, "El nombre de usuario debe tener 3-50 caracteres y solo letras, números, punto, guion o guion bajo", 400)
		return
	}

	if !isValidEmail(req.Email) {
		registerFailedAuthAttempt(r.Context(), "register", req.Email, clientIP, security)
		auditAuthAttempt(r.Context(), authAuditRecord{
			Endpoint:  "register",
			Email:     req.Email,
			IP:        clientIP,
			UserAgent: r.UserAgent(),
			Success:   false,
			Reason:    "invalid_email",
		}, security.EnableAudit)
		respondError(w, "Formato de correo inválido", 400)
		return
	}

	if len(req.Password) < 6 {
		registerFailedAuthAttempt(r.Context(), "register", req.Email, clientIP, security)
		auditAuthAttempt(r.Context(), authAuditRecord{
			Endpoint:  "register",
			Email:     req.Email,
			IP:        clientIP,
			UserAgent: r.UserAgent(),
			Success:   false,
			Reason:    "weak_password",
		}, security.EnableAudit)
		respondError(w, "La contraseña debe tener al menos 6 caracteres", 400)
		return
	}

	if lock := getActiveAuthLock(r.Context(), "register", req.Email, clientIP); lock.Active {
		auditAuthAttempt(r.Context(), authAuditRecord{
			Endpoint:  "register",
			Email:     req.Email,
			IP:        clientIP,
			UserAgent: r.UserAgent(),
			Success:   false,
			Reason:    "temporarily_blocked",
		}, security.EnableAudit)
		respondError(w, "Registro bloqueado temporalmente por intentos fallidos. Intenta más tarde.", 429)
		return
	}

	// Hash de contraseña con bcrypt (costo 10)
	hash, err := bcrypt.GenerateFromPassword([]byte(req.Password), 10)
	if err != nil {
		registerFailedAuthAttempt(r.Context(), "register", req.Email, clientIP, security)
		auditAuthAttempt(r.Context(), authAuditRecord{
			Endpoint:  "register",
			Email:     req.Email,
			IP:        clientIP,
			UserAgent: r.UserAgent(),
			Success:   false,
			Reason:    "hash_error",
		}, security.EnableAudit)
		respondError(w, "Error interno al procesar la contraseña", 500)
		return
	}

	var user User
	err = db.QueryRow(r.Context(),
		`INSERT INTO users (username, email, password_hash)
		 VALUES ($1, $2, $3)
		 RETURNING id, username, email, role`,
		req.Username, req.Email, string(hash)).Scan(&user.ID, &user.Username, &user.Email, &user.Role)

	if err != nil {
		registerFailedAuthAttempt(r.Context(), "register", req.Email, clientIP, security)
		if strings.Contains(err.Error(), "duplicate") || strings.Contains(err.Error(), "unique") {
			auditAuthAttempt(r.Context(), authAuditRecord{
				Endpoint:  "register",
				Email:     req.Email,
				IP:        clientIP,
				UserAgent: r.UserAgent(),
				Success:   false,
				Reason:    "duplicate_user_or_email",
			}, security.EnableAudit)
			respondError(w, "El usuario o correo ya está registrado", 409)
			return
		}
		log.Printf("Error al registrar usuario: %v", err)
		auditAuthAttempt(r.Context(), authAuditRecord{
			Endpoint:  "register",
			Email:     req.Email,
			IP:        clientIP,
			UserAgent: r.UserAgent(),
			Success:   false,
			Reason:    "db_error",
		}, security.EnableAudit)
		respondError(w, "Error al crear el usuario", 500)
		return
	}

	clearAuthLock(r.Context(), "register", req.Email, clientIP)
	auditAuthAttempt(r.Context(), authAuditRecord{
		Endpoint:  "register",
		Email:     req.Email,
		IP:        clientIP,
		UserAgent: r.UserAgent(),
		Success:   true,
		Reason:    "ok",
	}, security.EnableAudit)

	// Generar JWT
	token, err := generateJWT(user)
	if err != nil {
		respondError(w, "Error al generar token", 500)
		return
	}

	w.WriteHeader(201)
	respondJSON(w, AuthResponse{Token: token, User: user})
}

func handleLogin(w http.ResponseWriter, r *http.Request) {
	var req LoginRequest
	if err := decodeJSONBody(w, r, &req, 16*1024); err != nil {
		respondError(w, err.Error(), 400)
		return
	}

	emailNorm := normalizeEmail(req.Email)
	clientIP := getClientIP(r)
	security := getEffectiveSecuritySettings(r.Context())

	if err := enforceRateLimit(r.Context(), "login", clientIP, security.RateLimitLoginPer10m, 10*time.Minute); err != nil {
		auditAuthAttempt(r.Context(), authAuditRecord{
			Endpoint:  "login",
			Email:     emailNorm,
			IP:        clientIP,
			UserAgent: r.UserAgent(),
			Success:   false,
			Reason:    "rate_limited",
		}, security.EnableAudit)
		respondError(w, "Demasiados intentos. Intenta nuevamente en unos minutos.", 429)
		return
	}

	if emailNorm == "" || req.Password == "" {
		registerFailedAuthAttempt(r.Context(), "login", emailNorm, clientIP, security)
		auditAuthAttempt(r.Context(), authAuditRecord{
			Endpoint:  "login",
			Email:     emailNorm,
			IP:        clientIP,
			UserAgent: r.UserAgent(),
			Success:   false,
			Reason:    "missing_fields",
		}, security.EnableAudit)
		respondError(w, "Email y contraseña son requeridos", 400)
		return
	}

	if lock := getActiveAuthLock(r.Context(), "login", emailNorm, clientIP); lock.Active {
		auditAuthAttempt(r.Context(), authAuditRecord{
			Endpoint:  "login",
			Email:     emailNorm,
			IP:        clientIP,
			UserAgent: r.UserAgent(),
			Success:   false,
			Reason:    "temporarily_blocked",
		}, security.EnableAudit)
		respondError(w, "Inicio de sesión bloqueado temporalmente. Intenta más tarde.", 429)
		return
	}

	var user User
	var passwordHash string
	err := db.QueryRow(r.Context(),
		`SELECT id, username, email, role, password_hash FROM users WHERE LOWER(TRIM(email)) = $1`,
		emailNorm).Scan(&user.ID, &user.Username, &user.Email, &user.Role, &passwordHash)

	if err != nil {
		// Mitiga enumeración por timing al hacer siempre un compare de bcrypt.
		if len(dummyPasswordHash) > 0 {
			_ = bcrypt.CompareHashAndPassword(dummyPasswordHash, []byte(req.Password))
		}
		registerFailedAuthAttempt(r.Context(), "login", emailNorm, clientIP, security)
		auditAuthAttempt(r.Context(), authAuditRecord{
			Endpoint:  "login",
			Email:     emailNorm,
			IP:        clientIP,
			UserAgent: r.UserAgent(),
			Success:   false,
			Reason:    "invalid_credentials",
		}, security.EnableAudit)
		respondError(w, "Credenciales inválidas", 401)
		return
	}

	// Verificar contraseña con bcrypt
	if err := bcrypt.CompareHashAndPassword([]byte(passwordHash), []byte(req.Password)); err != nil {
		registerFailedAuthAttempt(r.Context(), "login", emailNorm, clientIP, security)
		auditAuthAttempt(r.Context(), authAuditRecord{
			Endpoint:  "login",
			Email:     emailNorm,
			IP:        clientIP,
			UserAgent: r.UserAgent(),
			Success:   false,
			Reason:    "invalid_credentials",
		}, security.EnableAudit)
		respondError(w, "Credenciales inválidas", 401)
		return
	}

	clearAuthLock(r.Context(), "login", emailNorm, clientIP)
	auditAuthAttempt(r.Context(), authAuditRecord{
		Endpoint:  "login",
		Email:     emailNorm,
		IP:        clientIP,
		UserAgent: r.UserAgent(),
		Success:   true,
		Reason:    "ok",
	}, security.EnableAudit)

	token, err := generateJWT(user)
	if err != nil {
		respondError(w, "Error al generar token", 500)
		return
	}

	respondJSON(w, AuthResponse{Token: token, User: user})
}

func handleMe(w http.ResponseWriter, r *http.Request) {
	userID := r.Context().Value("userID").(string)

	var user User
	err := db.QueryRow(r.Context(),
		`SELECT id, username, email, role FROM users WHERE id = $1`,
		userID).Scan(&user.ID, &user.Username, &user.Email, &user.Role)

	if err != nil {
		respondError(w, "Usuario no encontrado", 404)
		return
	}

	respondJSON(w, user)
}

// ─── JWT ───────────────────────────────────────────────────

func generateJWT(user User) (string, error) {
	claims := jwt.MapClaims{
		"sub":      user.ID,
		"username": user.Username,
		"email":    user.Email,
		"exp":      time.Now().Add(72 * time.Hour).Unix(), // 3 días
		"iat":      time.Now().Unix(),
	}
	token := jwt.NewWithClaims(jwt.SigningMethodHS256, claims)
	return token.SignedString(jwtSecret)
}

func authMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		header := r.Header.Get("Authorization")
		if header == "" {
			respondError(w, "Token de autorización requerido", 401)
			return
		}

		tokenStr := strings.TrimPrefix(header, "Bearer ")
		if tokenStr == header {
			respondError(w, "Formato de token inválido (Bearer <token>)", 401)
			return
		}

		token, err := jwt.Parse(tokenStr, func(token *jwt.Token) (interface{}, error) {
			if token.Method.Alg() != jwt.SigningMethodHS256.Alg() {
				return nil, fmt.Errorf("algoritmo de firma inválido")
			}
			return jwtSecret, nil
		})

		if err != nil || !token.Valid {
			respondError(w, "Token inválido o expirado", 401)
			return
		}

		claims, ok := token.Claims.(jwt.MapClaims)
		if !ok {
			respondError(w, "Token mal formado", 401)
			return
		}

		userID, ok := claims["sub"].(string)
		if !ok {
			respondError(w, "Token sin identificador de usuario", 401)
			return
		}

		ctx := context.WithValue(r.Context(), "userID", userID)
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

// ─── Seed de Usuarios de Prueba ────────────────────────────

func seedTestUsers() {
	users := []struct {
		Username string
		Email    string
		Password string
	}{
		{"david", "david@dvguzman.com", "biblia123"},
	}

	for _, u := range users {
		var exists bool
		db.QueryRow(context.Background(),
			`SELECT EXISTS(SELECT 1 FROM users WHERE email = $1)`, u.Email).Scan(&exists)

		if !exists {
			hash, err := bcrypt.GenerateFromPassword([]byte(u.Password), 10)
			if err != nil {
				log.Printf("Error al generar hash para %s: %v", u.Username, err)
				continue
			}
			_, err = db.Exec(context.Background(),
				`INSERT INTO users (username, email, password_hash) VALUES ($1, $2, $3)`,
				u.Username, u.Email, string(hash))
			if err != nil {
				log.Printf("Error al crear usuario %s: %v", u.Username, err)
			} else {
				log.Printf("Usuario de prueba creado: %s (%s)", u.Username, u.Email)
			}
		} else {
			log.Printf("Usuario de prueba ya existe: %s", u.Email)
		}
	}

	_, _ = db.Exec(context.Background(), `
		UPDATE users
		SET role = CASE
			WHEN email = 'david@dvguzman.com' THEN 'admin'
			ELSE 'member'
		END
		WHERE role IS NULL OR role = '' OR role NOT IN ('admin', 'member')`)
}

// ─── Bible Handlers ────────────────────────────────────────

func getBooks(w http.ResponseWriter, r *http.Request) {
	rows, err := db.Query(r.Context(),
		`SELECT "idBook", name, testament FROM bible_books ORDER BY "idBook"`)
	if err != nil {
		http.Error(w, err.Error(), 500)
		return
	}
	defer rows.Close()

	books := []Book{}
	for rows.Next() {
		var b Book
		if err := rows.Scan(&b.ID, &b.Name, &b.Testament); err != nil {
			http.Error(w, err.Error(), 500)
			return
		}
		books = append(books, b)
	}
	respondJSON(w, books)
}

func getVerses(w http.ResponseWriter, r *http.Request) {
	bookId, _ := strconv.Atoi(chi.URLParam(r, "bookId"))
	chapter, _ := strconv.Atoi(chi.URLParam(r, "chapter"))

	rows, err := db.Query(r.Context(),
		`SELECT "idVerse", "idBook", chapter, verse, text
		 FROM bible_verses
		 WHERE "idBook" = $1 AND chapter = $2
		 ORDER BY verse`, bookId, chapter)
	if err != nil {
		http.Error(w, err.Error(), 500)
		return
	}
	defer rows.Close()

	verses := []Verse{}
	for rows.Next() {
		var v Verse
		if err := rows.Scan(&v.ID, &v.Book, &v.Chapter, &v.Verse, &v.Text); err != nil {
			http.Error(w, err.Error(), 500)
			return
		}
		verses = append(verses, v)
	}
	respondJSON(w, verses)
}

func getChapterCount(w http.ResponseWriter, r *http.Request) {
	bookId, _ := strconv.Atoi(chi.URLParam(r, "bookId"))

	var count int
	err := db.QueryRow(r.Context(),
		`SELECT COALESCE(MAX(chapter), 0) FROM bible_verses WHERE "idBook" = $1`, bookId).Scan(&count)
	if err != nil {
		http.Error(w, err.Error(), 500)
		return
	}
	respondJSON(w, map[string]int{"chapters": count})
}

func searchVerses(w http.ResponseWriter, r *http.Request) {
	query := r.URL.Query().Get("q")
	if query == "" {
		http.Error(w, "El parámetro 'q' es requerido", 400)
		return
	}

	rows, err := db.Query(r.Context(),
		`SELECT b.name, b."idBook", v.chapter, v.verse, v.text
		 FROM bible_verses v
		 JOIN bible_books b ON b."idBook" = v."idBook"
		 WHERE v.text ILIKE '%' || $1 || '%'
		 ORDER BY v."idVerse"
		 LIMIT 30`, query)
	if err != nil {
		http.Error(w, err.Error(), 500)
		return
	}
	defer rows.Close()

	results := []SearchResult{}
	for rows.Next() {
		var sr SearchResult
		if err := rows.Scan(&sr.BookName, &sr.BookID, &sr.Chapter, &sr.Verse, &sr.Text); err != nil {
			http.Error(w, err.Error(), 500)
			return
		}
		results = append(results, sr)
	}
	respondJSON(w, results)
}

// ─── Utilidades ────────────────────────────────────────────

func isValidEmail(email string) bool {
	addr, err := mail.ParseAddress(email)
	if err != nil {
		return false
	}
	return strings.EqualFold(strings.TrimSpace(addr.Address), strings.TrimSpace(email))
}

func isValidUsername(username string) bool {
	return usernamePattern.MatchString(username)
}

func decodeJSONBody(w http.ResponseWriter, r *http.Request, dst interface{}, maxBytes int64) error {
	r.Body = http.MaxBytesReader(w, r.Body, maxBytes)
	dec := json.NewDecoder(r.Body)
	dec.DisallowUnknownFields()

	if err := dec.Decode(dst); err != nil {
		if strings.Contains(err.Error(), "http: request body too large") {
			return errors.New("la solicitud es demasiado grande")
		}
		return errors.New("datos inválidos")
	}
	// Evita payloads con múltiples objetos JSON concatenados.
	if err := dec.Decode(&struct{}{}); !errors.Is(err, io.EOF) {
		return errors.New("cuerpo JSON inválido")
	}
	return nil
}

func respondJSON(w http.ResponseWriter, data interface{}) {
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(data)
}

func respondError(w http.ResponseWriter, msg string, code int) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	json.NewEncoder(w).Encode(map[string]string{"error": msg})
}
