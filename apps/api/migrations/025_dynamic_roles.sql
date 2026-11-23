-- Additive role metadata for custom roles. Built-in role rows and their permission grants are not rewritten.

ALTER TABLE roles ADD COLUMN is_system BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE roles ADD COLUMN is_active BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE roles ADD COLUMN name_key TEXT;
ALTER TABLE roles ADD COLUMN updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE roles ADD COLUMN created_by UUID REFERENCES users(id) ON DELETE RESTRICT;
ALTER TABLE roles ADD COLUMN updated_by UUID REFERENCES users(id) ON DELETE RESTRICT;

UPDATE roles
SET is_system = TRUE,
    name_key = lower(regexp_replace(btrim(name), '\s+', ' ', 'g')),
    updated_at = created_at;

ALTER TABLE roles ALTER COLUMN name_key SET NOT NULL;

ALTER TABLE roles DROP CONSTRAINT roles_code_allowed;

ALTER TABLE roles ADD CONSTRAINT roles_system_code_allowed CHECK (
  (is_system = TRUE AND code IN ('ADMIN', 'SALES_MANAGER', 'SALES_EXECUTIVE', 'SERVICE_EXECUTIVE'))
  OR (
    is_system = FALSE
    AND code ~ '^[A-Z][A-Z0-9_]{1,48}$'
    AND code NOT IN ('ADMIN', 'SALES_MANAGER', 'SALES_EXECUTIVE', 'SERVICE_EXECUTIVE')
  )
);

CREATE UNIQUE INDEX roles_active_name_key_idx ON roles (name_key) WHERE is_active = TRUE;

INSERT INTO permissions (code, module, action, description) VALUES
  ('roles.read', 'roles', 'read', 'View roles and their permission grants'),
  ('roles.write', 'roles', 'write', 'Create and edit custom roles');

INSERT INTO role_permissions (role_id, permission_id, scope)
SELECT r.id, p.id, 'ALL'
FROM roles r
JOIN permissions p ON p.code IN ('roles.read', 'roles.write')
WHERE r.code = 'ADMIN';
