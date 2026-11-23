ALTER TABLE contacts
  ADD CONSTRAINT contacts_account_id_id_key UNIQUE (account_id, id);

CREATE SEQUENCE project_code_seq AS INTEGER START WITH 1 INCREMENT BY 1;

CREATE TABLE projects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_code VARCHAR(20) NOT NULL UNIQUE,
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
  name VARCHAR(200) NOT NULL,
  name_key TEXT NOT NULL,
  description TEXT,
  project_type VARCHAR(80),
  status VARCHAR(20) NOT NULL DEFAULT 'PLANNED',
  site_address VARCHAR(200),
  city VARCHAR(100),
  state VARCHAR(100),
  postal_code VARCHAR(20),
  country_code VARCHAR(2),
  start_date DATE,
  expected_end_date DATE,
  actual_end_date DATE,
  primary_contact_id UUID,
  owner_user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  team_id UUID REFERENCES teams(id) ON DELETE RESTRICT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  updated_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  deactivated_at TIMESTAMPTZ,
  CONSTRAINT projects_status CHECK (status IN ('PLANNED', 'ACTIVE', 'ON_HOLD', 'COMPLETED', 'CANCELLED')),
  CONSTRAINT projects_country CHECK (country_code IS NULL OR country_code ~ '^[A-Z]{2}$'),
  CONSTRAINT projects_expected_end CHECK (start_date IS NULL OR expected_end_date IS NULL OR expected_end_date >= start_date),
  CONSTRAINT projects_actual_end CHECK (start_date IS NULL OR actual_end_date IS NULL OR actual_end_date >= start_date),
  CONSTRAINT projects_active_stamp CHECK (
    (is_active = FALSE AND deactivated_at IS NOT NULL)
    OR (is_active = TRUE AND deactivated_at IS NULL)
  ),
  CONSTRAINT projects_contact_same_account_fk
    FOREIGN KEY (account_id, primary_contact_id)
    REFERENCES contacts (account_id, id)
    ON DELETE RESTRICT
    ON UPDATE RESTRICT
);

CREATE INDEX projects_account_id_idx ON projects (account_id);
CREATE INDEX projects_owner_user_id_idx ON projects (owner_user_id);
CREATE INDEX projects_team_id_idx ON projects (team_id);
CREATE INDEX projects_status_idx ON projects (status);
CREATE INDEX projects_is_active_idx ON projects (is_active);
CREATE INDEX projects_created_at_idx ON projects (created_at);
CREATE INDEX projects_name_key_idx ON projects (name_key);
CREATE INDEX projects_primary_contact_id_idx ON projects (primary_contact_id);

INSERT INTO permissions (code, module, action, description) VALUES
  ('projects.read', 'projects', 'read', 'View projects in the granted scope'),
  ('projects.write', 'projects', 'write', 'Create and edit projects in the granted scope'),
  ('projects.deactivate', 'projects', 'deactivate', 'Deactivate projects in the granted scope');

INSERT INTO role_permissions (role_id, permission_id, scope)
SELECT r.id, p.id, matrix.scope
FROM (
  VALUES
    ('ADMIN', 'projects.read', 'ALL'),
    ('ADMIN', 'projects.write', 'ALL'),
    ('ADMIN', 'projects.deactivate', 'ALL'),
    ('SALES_MANAGER', 'projects.read', 'TEAM'),
    ('SALES_MANAGER', 'projects.write', 'TEAM'),
    ('SALES_MANAGER', 'projects.deactivate', 'TEAM'),
    ('SALES_EXECUTIVE', 'projects.read', 'OWN'),
    ('SALES_EXECUTIVE', 'projects.write', 'OWN'),
    ('SALES_EXECUTIVE', 'projects.deactivate', 'NONE'),
    ('SERVICE_EXECUTIVE', 'projects.read', 'LINKED'),
    ('SERVICE_EXECUTIVE', 'projects.write', 'NONE'),
    ('SERVICE_EXECUTIVE', 'projects.deactivate', 'NONE')
) AS matrix(role_code, permission_code, scope)
JOIN roles r ON r.code = matrix.role_code
JOIN permissions p ON p.code = matrix.permission_code;
