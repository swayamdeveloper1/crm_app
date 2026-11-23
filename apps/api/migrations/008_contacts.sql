CREATE TABLE contacts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
  full_name VARCHAR(200) NOT NULL,
  designation VARCHAR(80),
  department VARCHAR(80),
  email VARCHAR(255),
  mobile VARCHAR(30),
  whatsapp_number VARCHAR(30),
  buying_role VARCHAR(20),
  is_primary BOOLEAN NOT NULL DEFAULT FALSE,
  notes TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  email_key TEXT,
  mobile_key TEXT,
  whatsapp_key TEXT,
  created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  updated_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  deactivated_at TIMESTAMPTZ,
  CONSTRAINT contacts_buying_role CHECK (
    buying_role IS NULL OR buying_role IN ('DECISION_MAKER', 'APPROVER', 'INFLUENCER', 'END_USER')
  ),
  CONSTRAINT contacts_active_stamp CHECK (
    (is_active = FALSE AND deactivated_at IS NOT NULL)
    OR (is_active = TRUE AND deactivated_at IS NULL)
  ),
  CONSTRAINT contacts_primary_active CHECK (is_primary = FALSE OR is_active = TRUE)
);

CREATE INDEX contacts_account_id_idx ON contacts (account_id);
CREATE INDEX contacts_email_key_idx ON contacts (email_key);
CREATE INDEX contacts_mobile_key_idx ON contacts (mobile_key);
CREATE INDEX contacts_whatsapp_key_idx ON contacts (whatsapp_key);
CREATE INDEX contacts_buying_role_idx ON contacts (buying_role);
CREATE INDEX contacts_is_active_idx ON contacts (is_active);
CREATE INDEX contacts_created_at_idx ON contacts (created_at);
CREATE UNIQUE INDEX contacts_one_active_primary_idx
  ON contacts (account_id)
  WHERE is_primary = TRUE AND is_active = TRUE;

INSERT INTO permissions (code, module, action, description) VALUES
  ('contacts.read', 'contacts', 'read', 'View contacts in the granted scope'),
  ('contacts.write', 'contacts', 'write', 'Create and edit contacts in the granted scope'),
  ('contacts.deactivate', 'contacts', 'deactivate', 'Deactivate contacts in the granted scope');

INSERT INTO role_permissions (role_id, permission_id, scope)
SELECT r.id, p.id, matrix.scope
FROM (
  VALUES
    ('ADMIN', 'contacts.read', 'ALL'),
    ('ADMIN', 'contacts.write', 'ALL'),
    ('ADMIN', 'contacts.deactivate', 'ALL'),
    ('SALES_MANAGER', 'contacts.read', 'TEAM'),
    ('SALES_MANAGER', 'contacts.write', 'TEAM'),
    ('SALES_MANAGER', 'contacts.deactivate', 'TEAM'),
    ('SALES_EXECUTIVE', 'contacts.read', 'OWN'),
    ('SALES_EXECUTIVE', 'contacts.write', 'OWN'),
    ('SALES_EXECUTIVE', 'contacts.deactivate', 'NONE'),
    ('SERVICE_EXECUTIVE', 'contacts.read', 'LINKED'),
    ('SERVICE_EXECUTIVE', 'contacts.write', 'NONE'),
    ('SERVICE_EXECUTIVE', 'contacts.deactivate', 'NONE')
) AS matrix(role_code, permission_code, scope)
JOIN roles r ON r.code = matrix.role_code
JOIN permissions p ON p.code = matrix.permission_code;
