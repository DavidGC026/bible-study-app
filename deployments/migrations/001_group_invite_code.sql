-- Ejecutar una vez en bases ya existentes (antes sin invite_code):
--   docker exec -i bible_postgres psql -U bible_admin -d bibledb < deployments/migrations/001_group_invite_code.sql

ALTER TABLE groups ADD COLUMN IF NOT EXISTS invite_code VARCHAR(12);

UPDATE groups SET invite_code = upper(substr(md5(random()::text || id::text), 1, 8))
WHERE invite_code IS NULL OR invite_code = '';

ALTER TABLE groups ALTER COLUMN invite_code SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_groups_invite_code ON groups(invite_code);
