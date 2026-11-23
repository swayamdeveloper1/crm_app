CREATE SEQUENCE account_code_seq AS INTEGER START WITH 1 INCREMENT BY 1;

CREATE TABLE accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_code VARCHAR(20) NOT NULL UNIQUE,
  legal_name VARCHAR(200) NOT NULL,
  display_name VARCHAR(200) NOT NULL,
  account_type VARCHAR(80),
  industry VARCHAR(80),
  lifecycle_status VARCHAR(20) NOT NULL DEFAULT 'PROSPECT',
  website VARCHAR(255),
  primary_email VARCHAR(255),
  primary_phone VARCHAR(30),
  alternate_phone VARCHAR(30),
  gst_number VARCHAR(20),
  billing_line1 VARCHAR(200),
  billing_line2 VARCHAR(200),
  shipping_line1 VARCHAR(200),
  shipping_line2 VARCHAR(200),
  city VARCHAR(100),
  state VARCHAR(100),
  postal_code VARCHAR(20),
  country_code VARCHAR(2),
  owner_user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  team_id UUID REFERENCES teams(id) ON DELETE RESTRICT,
  notes TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  legal_name_key TEXT NOT NULL,
  display_name_key TEXT NOT NULL,
  email_key TEXT,
  phone_key TEXT,
  alt_phone_key TEXT,
  gst_key TEXT,
  created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  updated_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  deactivated_at TIMESTAMPTZ,
  CONSTRAINT accounts_lifecycle CHECK (lifecycle_status IN ('PROSPECT', 'QUALIFIED', 'CUSTOMER', 'INACTIVE')),
  CONSTRAINT accounts_country CHECK (country_code IS NULL OR country_code ~ '^[A-Z]{2}$'),
  CONSTRAINT accounts_inactive_stamp CHECK (
    (lifecycle_status = 'INACTIVE' AND is_active = FALSE AND deactivated_at IS NOT NULL)
    OR (lifecycle_status <> 'INACTIVE' AND is_active = TRUE AND deactivated_at IS NULL)
  )
);

CREATE INDEX accounts_owner_user_id_idx ON accounts (owner_user_id);
CREATE INDEX accounts_team_id_idx ON accounts (team_id);
CREATE INDEX accounts_lifecycle_status_idx ON accounts (lifecycle_status);
CREATE INDEX accounts_is_active_idx ON accounts (is_active);
CREATE INDEX accounts_created_at_idx ON accounts (created_at);
CREATE INDEX accounts_legal_name_key_idx ON accounts (legal_name_key);
CREATE INDEX accounts_display_name_key_idx ON accounts (display_name_key);
CREATE INDEX accounts_email_key_idx ON accounts (email_key);
CREATE INDEX accounts_phone_key_idx ON accounts (phone_key);
CREATE INDEX accounts_alt_phone_key_idx ON accounts (alt_phone_key);
CREATE INDEX accounts_gst_key_idx ON accounts (gst_key);

INSERT INTO permissions (code, module, action, description) VALUES
  ('accounts.read', 'accounts', 'read', 'View accounts in the granted scope'),
  ('accounts.write', 'accounts', 'write', 'Create and edit accounts in the granted scope'),
  ('accounts.deactivate', 'accounts', 'deactivate', 'Deactivate accounts in the granted scope');

INSERT INTO role_permissions (role_id, permission_id, scope)
SELECT r.id, p.id, matrix.scope
FROM (
  VALUES
    ('ADMIN', 'accounts.read', 'ALL'),
    ('ADMIN', 'accounts.write', 'ALL'),
    ('ADMIN', 'accounts.deactivate', 'ALL'),
    ('SALES_MANAGER', 'accounts.read', 'TEAM'),
    ('SALES_MANAGER', 'accounts.write', 'TEAM'),
    ('SALES_MANAGER', 'accounts.deactivate', 'TEAM'),
    ('SALES_EXECUTIVE', 'accounts.read', 'OWN'),
    ('SALES_EXECUTIVE', 'accounts.write', 'OWN'),
    ('SALES_EXECUTIVE', 'accounts.deactivate', 'NONE'),
    ('SERVICE_EXECUTIVE', 'accounts.read', 'LINKED'),
    ('SERVICE_EXECUTIVE', 'accounts.write', 'NONE'),
    ('SERVICE_EXECUTIVE', 'accounts.deactivate', 'NONE')
) AS matrix(role_code, permission_code, scope)
JOIN roles r ON r.code = matrix.role_code
JOIN permissions p ON p.code = matrix.permission_code;
