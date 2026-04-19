-- Chat grupal (texto + imagen opcional)
CREATE TABLE IF NOT EXISTS group_chat_messages (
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

CREATE INDEX IF NOT EXISTS idx_group_chat_group ON group_chat_messages(group_id);
CREATE INDEX IF NOT EXISTS idx_group_chat_created ON group_chat_messages(group_id, created_at DESC);

-- Planes de estudio en grupo
CREATE TABLE IF NOT EXISTS group_study_plans (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    group_id UUID NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
    title VARCHAR(200) NOT NULL,
    description TEXT,
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_study_plans_group ON group_study_plans(group_id);

CREATE TABLE IF NOT EXISTS group_study_plan_items (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    plan_id UUID NOT NULL REFERENCES group_study_plans(id) ON DELETE CASCADE,
    sort_order INT NOT NULL DEFAULT 0,
    label VARCHAR(120) NOT NULL,
    book_id INT NOT NULL REFERENCES bible_books("idBook"),
    chapter INT NOT NULL,
    verse_start INT NOT NULL,
    verse_end INT NOT NULL,
    notes TEXT
);

CREATE INDEX IF NOT EXISTS idx_study_items_plan ON group_study_plan_items(plan_id, sort_order);
