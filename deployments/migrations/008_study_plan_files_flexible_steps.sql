-- Adjuntos del plan (.md, .txt, .pdf)
CREATE TABLE IF NOT EXISTS group_study_plan_attachments (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    plan_id UUID NOT NULL REFERENCES group_study_plans(id) ON DELETE CASCADE,
    stored_filename VARCHAR(255) NOT NULL,
    original_filename VARCHAR(255) NOT NULL,
    mime_type VARCHAR(120),
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_plan_attachments_plan ON group_study_plan_attachments(plan_id);

-- Pasos: pasaje bíblico o solo texto (sin referencia)
ALTER TABLE group_study_plan_items ADD COLUMN IF NOT EXISTS step_kind VARCHAR(20);
UPDATE group_study_plan_items SET step_kind = 'passage' WHERE step_kind IS NULL OR trim(step_kind) = '';
ALTER TABLE group_study_plan_items ALTER COLUMN step_kind SET DEFAULT 'passage';
ALTER TABLE group_study_plan_items ALTER COLUMN step_kind SET NOT NULL;

ALTER TABLE group_study_plan_items ALTER COLUMN book_id DROP NOT NULL;
ALTER TABLE group_study_plan_items ALTER COLUMN chapter DROP NOT NULL;
ALTER TABLE group_study_plan_items ALTER COLUMN verse_start DROP NOT NULL;
ALTER TABLE group_study_plan_items ALTER COLUMN verse_end DROP NOT NULL;

ALTER TABLE group_study_plan_items DROP CONSTRAINT IF EXISTS chk_study_plan_item_shape;
ALTER TABLE group_study_plan_items ADD CONSTRAINT chk_study_plan_item_shape CHECK (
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
);
