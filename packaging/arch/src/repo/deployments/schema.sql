CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- Usuarios
CREATE TABLE users (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    username VARCHAR(50) UNIQUE NOT NULL,
    email VARCHAR(255) UNIQUE NOT NULL,
    role VARCHAR(20) NOT NULL DEFAULT 'member',
    password_hash VARCHAR(255) NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Grupos
CREATE TABLE groups (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name VARCHAR(100) NOT NULL,
    invite_code VARCHAR(12) NOT NULL UNIQUE,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE group_users (
    group_id UUID REFERENCES groups(id) ON DELETE CASCADE,
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    role VARCHAR(20) DEFAULT 'member', 
    PRIMARY KEY (group_id, user_id)
);

-- Notas de los grupos
CREATE TABLE notes (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    group_id UUID REFERENCES groups(id) ON DELETE CASCADE,
    verse_id INT REFERENCES bible_verses("idVerse") ON DELETE SET NULL,
    author_id UUID REFERENCES users(id) ON DELETE SET NULL,
    content TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    last_edited_at TIMESTAMPTZ DEFAULT NOW(),
    search_vector tsvector GENERATED ALWAYS AS (to_tsvector('spanish', content)) STORED
);

CREATE INDEX idx_notes_search ON notes USING GIN(search_vector);
CREATE INDEX idx_notes_group ON notes(group_id);

-- Chat grupal
CREATE TABLE group_chat_messages (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    group_id UUID NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
    author_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    body TEXT NOT NULL DEFAULT '',
    image_filename VARCHAR(255),
    created_at TIMESTAMPTZ DEFAULT NOW(),
    CONSTRAINT chk_chat_body_or_image CHECK (
        (length(trim(body)) > 0) OR (image_filename IS NOT NULL AND length(trim(image_filename)) > 0)
    )
);

CREATE INDEX idx_group_chat_group ON group_chat_messages(group_id);
CREATE INDEX idx_group_chat_created ON group_chat_messages(group_id, created_at DESC);

-- Planes de estudio
CREATE TABLE group_study_plans (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    group_id UUID NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
    title VARCHAR(200) NOT NULL,
    description TEXT,
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_study_plans_group ON group_study_plans(group_id);

CREATE TABLE group_study_plan_items (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    plan_id UUID NOT NULL REFERENCES group_study_plans(id) ON DELETE CASCADE,
    sort_order INT NOT NULL DEFAULT 0,
    label VARCHAR(120) NOT NULL,
    step_kind VARCHAR(20) NOT NULL DEFAULT 'passage',
    book_id INT REFERENCES bible_books("idBook"),
    chapter INT,
    verse_start INT,
    verse_end INT,
    notes TEXT,
    CONSTRAINT chk_study_plan_item_shape CHECK (
        (step_kind = 'passage'
            AND book_id IS NOT NULL
            AND chapter IS NOT NULL AND chapter >= 1
            AND verse_start IS NOT NULL AND verse_start >= 1
            AND verse_end IS NOT NULL AND verse_end >= 1
            AND verse_start <= verse_end)
        OR
        (step_kind = 'free'
            AND book_id IS NULL
            AND chapter IS NULL
            AND verse_start IS NULL
            AND verse_end IS NULL)
    )
);

CREATE INDEX idx_study_items_plan ON group_study_plan_items(plan_id, sort_order);

CREATE TABLE group_study_plan_attachments (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    plan_id UUID NOT NULL REFERENCES group_study_plans(id) ON DELETE CASCADE,
    stored_filename VARCHAR(255) NOT NULL,
    original_filename VARCHAR(255) NOT NULL,
    mime_type VARCHAR(120),
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_plan_attachments_plan ON group_study_plan_attachments(plan_id);

-- Marcadores (favoritos) por versículo
CREATE TABLE verse_bookmarks (
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    verse_id INT NOT NULL REFERENCES bible_verses("idVerse") ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, verse_id)
);

CREATE INDEX idx_verse_bookmarks_user_created ON verse_bookmarks(user_id, created_at DESC);

-- Cuadernos y notas personales (Markdown)
CREATE TABLE personal_notebooks (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title VARCHAR(200) NOT NULL,
    sort_order INT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_personal_nb_user ON personal_notebooks(user_id);

CREATE TABLE personal_notes (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    notebook_id UUID NOT NULL REFERENCES personal_notebooks(id) ON DELETE CASCADE,
    title VARCHAR(300) NOT NULL DEFAULT 'Sin título',
    body TEXT NOT NULL DEFAULT '',
    sort_order INT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_personal_notes_nb ON personal_notes(notebook_id);

-- Calendario de eventos
CREATE TABLE calendar_events (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    title VARCHAR(220) NOT NULL,
    start_at TIMESTAMPTZ NOT NULL,
    end_at TIMESTAMPTZ NOT NULL,
    attendees TEXT[] NOT NULL DEFAULT '{}',
    color VARCHAR(16) NOT NULL DEFAULT '#6366f1',
    organizer VARCHAR(160) NOT NULL DEFAULT '',
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_calendar_time CHECK (end_at > start_at)
);

CREATE INDEX idx_calendar_events_start ON calendar_events(start_at);
CREATE INDEX idx_calendar_events_window ON calendar_events(start_at, end_at);

-- Quién puede ver un evento además del creador (usuarios invitados por correo al crear)
CREATE TABLE calendar_event_invites (
    event_id UUID NOT NULL REFERENCES calendar_events(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (event_id, user_id)
);

CREATE INDEX idx_calendar_invites_user ON calendar_event_invites(user_id);

-- Seguridad de autenticación
CREATE TABLE security_settings (
    id INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    enable_audit BOOLEAN NOT NULL DEFAULT TRUE,
    rate_limit_login_per_10m INT NOT NULL DEFAULT 20,
    rate_limit_register_per_10m INT NOT NULL DEFAULT 10,
    max_failed_attempts INT NOT NULL DEFAULT 5,
    lock_minutes INT NOT NULL DEFAULT 15,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO security_settings (id, enable_audit, rate_limit_login_per_10m, rate_limit_register_per_10m, max_failed_attempts, lock_minutes)
VALUES (1, TRUE, 20, 10, 5, 15)
ON CONFLICT (id) DO NOTHING;

CREATE TABLE auth_lockouts (
    endpoint VARCHAR(20) NOT NULL,
    email_norm VARCHAR(255) NOT NULL,
    ip VARCHAR(120) NOT NULL,
    failed_count INT NOT NULL DEFAULT 0,
    blocked_until TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_failed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (endpoint, email_norm, ip)
);

CREATE TABLE login_attempt_audit (
    id BIGSERIAL PRIMARY KEY,
    endpoint VARCHAR(20) NOT NULL,
    email VARCHAR(255) NOT NULL DEFAULT '',
    ip VARCHAR(120) NOT NULL DEFAULT '',
    user_agent TEXT NOT NULL DEFAULT '',
    success BOOLEAN NOT NULL,
    reason VARCHAR(120) NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_login_audit_endpoint_ip_time ON login_attempt_audit(endpoint, ip, created_at DESC);
CREATE INDEX idx_login_audit_time ON login_attempt_audit(created_at DESC);

-- Un índice de FTS Full Text Search para el texto de la Biblia que no estaba en MySQL
ALTER TABLE bible_verses 
    ADD COLUMN search_vector tsvector GENERATED ALWAYS AS (to_tsvector('spanish', text)) STORED;
CREATE INDEX idx_verses_search ON bible_verses USING GIN(search_vector);
