# 📖 Guía de Conexión — Estudio Bíblico Colaborativo

## Arquitectura General

```
┌──────────────┐     HTTPS      ┌────────────────┐     HTTP      ┌───────────────┐     SQL      ┌──────────────┐
│  Frontend    │ ──────────────▶│  Cloudflare    │ ────────────▶│  Backend Go   │ ───────────▶│  PostgreSQL  │
│  React/Vite  │                │  Zero Trust    │   :8080      │  (Chi + pgx)  │   :5432     │  15-alpine   │
│  :5173 (dev) │                │  Tunnel        │              │  bible_backend│             │ bible_postgres│
└──────────────┘                └────────────────┘              └───────────────┘             └──────────────┘
                                bible.dvguzman.com               localhost:8080                 localhost:5432
```

---

## 1. Base de Datos (PostgreSQL)

### Credenciales

| Campo        | Valor                   | Definido en  |
|--------------|-------------------------|--------------|
| **Host**     | `localhost` (en server) | docker-compose.yml |
| **Puerto**   | `5432`                  | docker-compose.yml |
| **Usuario**  | `bible_admin`           | `.env` → `DB_USER` |
| **Contraseña** | `supersecret_dev123`  | `.env` → `DB_PASSWORD` |
| **Base de datos** | `bibledb`          | `.env` → `DB_NAME` |

### Cadena de conexión completa

```
postgres://bible_admin:supersecret_dev123@localhost:5432/bibledb?sslmode=disable
```

### Conectarse desde el servidor (`root@completa`)

**Opción A: Usando `psql` dentro del contenedor de Docker**
```bash
docker exec -it bible_postgres psql -U bible_admin -d bibledb
```

**Opción B: Usando `psql` desde el host (si está instalado)**
```bash
psql "postgres://bible_admin:supersecret_dev123@localhost:5432/bibledb"
```

**Opción C: Desde tu máquina local vía SSH tunnel**
```bash
# En tu máquina local
ssh -L 5432:localhost:5432 root@completa

# En otra terminal, conectar con cualquier cliente (DBeaver, pgAdmin, psql)
psql "postgres://bible_admin:supersecret_dev123@localhost:5432/bibledb"
```

### Esquema de la Base de Datos

#### Tablas del volcado bíblico (RV1960)

| Tabla | Descripción | Registros |
|-------|-------------|-----------|
| `bible_bibles` | Versiones de la Biblia | 1 (RV60) |
| `bible_books` | 66 libros (AT + NT) | 66 |
| `bible_books_references` | Abreviaciones de libros | ~200 |
| `bible_verses` | Todos los versículos | 31,102 |

#### Tablas de la aplicación

| Tabla | Descripción |
|-------|-------------|
| `users` | Usuarios registrados (UUID, username, email, password_hash) |
| `groups` | Grupos de estudio |
| `group_users` | Relación Muchos a Muchos (usuarios ↔ grupos) |
| `notes` | Notas compartidas con FTS (tsvector) |

### Consultas útiles

```sql
-- Ver todos los libros
SELECT "idBook", name, testament FROM bible_books ORDER BY "idBook";

-- Leer un capítulo completo (Ej: Juan 3)
SELECT verse, text FROM bible_verses
WHERE "idBook" = 43 AND chapter = 3
ORDER BY verse;

-- Búsqueda Full-Text Search (Ej: "amor")
SELECT b.name, v.chapter, v.verse, v.text
FROM bible_verses v
JOIN bible_books b ON b."idBook" = v."idBook"
WHERE v.text ILIKE '%amor%'
ORDER BY v."idVerse"
LIMIT 20;

-- Ver usuarios registrados
SELECT id, username, email, created_at FROM users;

-- Contar versículos por libro
SELECT b.name, COUNT(*) as total
FROM bible_verses v
JOIN bible_books b ON b."idBook" = v."idBook"
GROUP BY b.name, b."idBook"
ORDER BY b."idBook";
```

---

## 2. API del Backend (Go)

### URL Base

| Entorno      | URL                              |
|--------------|----------------------------------|
| **Producción** | `https://bible.dvguzman.com`   |
| **Local**      | `http://localhost:8080`        |

### Endpoints Públicos (sin autenticación)

#### `GET /api/books`
Lista todos los libros de la Biblia.

```bash
curl https://bible.dvguzman.com/api/books
```

Respuesta:
```json
[
  { "id": 1, "name": "Génesis", "testament": "O" },
  { "id": 2, "name": "Éxodo", "testament": "O" },
  ...
  { "id": 66, "name": "Apocalipsis", "testament": "N" }
]
```

#### `GET /api/books/{bookId}/chapters/{chapter}`
Obtiene todos los versículos de un capítulo.

```bash
# Juan capítulo 3
curl https://bible.dvguzman.com/api/books/43/chapters/3
```

Respuesta:
```json
[
  { "id": 6073, "book": 43, "chapter": 3, "verse": 1, "text": "Había un hombre de los fariseos..." },
  { "id": 6074, "book": 43, "chapter": 3, "verse": 2, "text": "Este vino a Jesús de noche..." },
  ...
]
```

#### `GET /api/books/{bookId}/chapter-count`
Cantidad de capítulos de un libro.

```bash
curl https://bible.dvguzman.com/api/books/43/chapter-count
```

Respuesta:
```json
{ "chapters": 21 }
```

#### `GET /api/search?q={texto}`
Busca texto en toda la Biblia (máximo 30 resultados).

```bash
curl "https://bible.dvguzman.com/api/search?q=bienaventurados"
```

Respuesta:
```json
[
  { "book_name": "Mateo", "book_id": 40, "chapter": 5, "verse": 3, "text": "Bienaventurados los pobres en espíritu..." },
  ...
]
```

### Endpoints de Autenticación

#### `POST /api/auth/register`
Registra un nuevo usuario.

```bash
curl -X POST https://bible.dvguzman.com/api/auth/register \
  -H "Content-Type: application/json" \
  -d '{"username": "pedro", "email": "pedro@ejemplo.com", "password": "mipass123"}'
```

Respuesta (201):
```json
{
  "token": "eyJhbGciOiJIUzI1NiIs...",
  "user": { "id": "uuid-here", "username": "pedro", "email": "pedro@ejemplo.com" }
}
```

#### `POST /api/auth/login`
Inicia sesión y devuelve un token JWT (válido por 72 horas).

```bash
curl -X POST https://bible.dvguzman.com/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email": "david@dvguzman.com", "password": "biblia123"}'
```

Respuesta:
```json
{
  "token": "eyJhbGciOiJIUzI1NiIs...",
  "user": { "id": "uuid-here", "username": "david", "email": "david@dvguzman.com" }
}
```

### Endpoints Protegidos (requieren JWT)

Para acceder a estos endpoints, incluir el header `Authorization`:

```
Authorization: Bearer eyJhbGciOiJIUzI1NiIs...
```

#### `GET /api/auth/me`
Devuelve la información del usuario autenticado.

```bash
TOKEN="eyJhbGciOiJIUzI1NiIs..."
curl https://bible.dvguzman.com/api/auth/me \
  -H "Authorization: Bearer $TOKEN"
```

---

## 3. Usuarios de Prueba

| Usuario  | Email                  | Contraseña  |
|----------|------------------------|-------------|
| david    | david@dvguzman.com     | biblia123   |
| samuel   | samuel@dvguzman.com    | biblia123   |

Estos usuarios se crean automáticamente al iniciar el backend (función `seedTestUsers()` en `cmd/api/main.go`).

---

## 4. Administración de Docker

### Comandos desde el servidor (`ssh root@completa`)

```bash
cd /home/david/bible-study-app

# Ver estado de los contenedores
docker compose ps

# Ver logs en tiempo real
docker compose logs -f

# Ver solo logs del backend
docker logs -f bible_backend

# Reiniciar todo
docker compose restart

# Reconstruir y redesplegar (después de cambios en el código)
docker compose up -d --build

# Apagar todo
docker compose down

# Apagar y BORRAR los datos de la BD (cuidado: reinicia la biblia desde cero)
docker compose down -v
```

### Estructura de archivos en el servidor

```
/home/david/bible-study-app/
├── .env                          # Variables de entorno (DB + JWT)
├── docker-compose.yml            # Orquestación de servicios
├── go.mod                        # Dependencias de Go
├── cmd/api/main.go               # Código fuente del backend
├── deployments/
│   ├── Dockerfile.backend        # Receta para construir la imagen de Go
│   └── schema.sql                # Tablas de app (users, groups, notes) + FTS
├── externos/
│   └── bible_pg.sql              # Volcado de la Biblia RV60 para PostgreSQL
└── frontend/                     # Código fuente de React (Vite)
    └── src/
```

---

## 5. Flujo de Despliegue (desde tu máquina local)

Cuando hagas cambios en el código local (`~/Documentos/Propios/estudio/bible-study-app/`):

```bash
# 1. Empaquetar (excluyendo node_modules y archivos pesados)
cd ~/Documentos/Propios/estudio
tar -czf deploy.tar.gz \
  --exclude='bible-study-app/frontend/node_modules' \
  --exclude='bible-study-app/externos/bible.sql' \
  --exclude='bible-study-app/externos/bible_pg.sql' \
  -C . bible-study-app

# 2. Subir al servidor
scp deploy.tar.gz root@completa:/tmp/

# 3. Desplegar remotamente
ssh root@completa "
  cd /home/david/bible-study-app && docker compose down &&
  cd /home/david && tar -xzf /tmp/deploy.tar.gz && rm /tmp/deploy.tar.gz &&
  cd /home/david/bible-study-app && docker compose up -d --build
"
```

---

## 6. Cloudflare Tunnel

El túnel está configurado en `/etc/cloudflared/config.yml` del servidor. La regla activa para esta app es:

```yaml
- hostname: bible.dvguzman.com
  service: http://localhost:8080
```

**ID del Túnel:** `093300de-5a67-4ce3-992e-56e3bd220e33`

Si necesitas reiniciar el túnel:
```bash
sudo systemctl restart cloudflared
```

---

## 7. Seguridad

| Medida | Implementación |
|--------|----------------|
| **Contraseñas** | Hash con bcrypt (costo 10) |
| **Tokens** | JWT firmados con HS256, expiración 72h |
| **CORS** | Habilitado para orígenes `http://*` y `https://*` |
| **Red** | PostgreSQL NO está expuesto a Internet, solo a la red interna de Docker |
| **Túnel** | Todo el tráfico externo pasa por Cloudflare Zero Trust (HTTPS) |
| **Secreto JWT** | Definido en `.env` → `JWT_SECRET` |

> ⚠️ **Importante**: Cambia `DB_PASSWORD` y `JWT_SECRET` en `.env` antes de poner esto en producción real. Los valores actuales son para desarrollo.
