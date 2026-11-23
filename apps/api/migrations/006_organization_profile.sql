CREATE TABLE organization_profile (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  singleton BOOLEAN NOT NULL DEFAULT TRUE,
  legal_name VARCHAR(200) NOT NULL,
  display_name VARCHAR(200) NOT NULL,
  address_line1 VARCHAR(200) NOT NULL,
  address_line2 VARCHAR(200),
  city VARCHAR(100) NOT NULL,
  region VARCHAR(100) NOT NULL,
  postal_code VARCHAR(20) NOT NULL,
  country_code VARCHAR(2) NOT NULL,
  tax_id_label VARCHAR(40),
  tax_id_value VARCHAR(40),
  secondary_tax_id_label VARCHAR(40),
  secondary_tax_id_value VARCHAR(40),
  currency_code VARCHAR(3) NOT NULL,
  timezone VARCHAR(64) NOT NULL,
  contact_email VARCHAR(255) NOT NULL,
  contact_phone VARCHAR(30) NOT NULL,
  website VARCHAR(255),
  created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  updated_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT organization_profile_singleton CHECK (singleton),
  CONSTRAINT organization_profile_one_row UNIQUE (singleton),
  CONSTRAINT organization_profile_country_code CHECK (country_code ~ '^[A-Z]{2}$'),
  CONSTRAINT organization_profile_currency_code CHECK (currency_code ~ '^[A-Z]{3}$'),
  CONSTRAINT organization_profile_timezone CHECK (timezone ~ '^[A-Za-z0-9_+/-]{1,64}$'),
  CONSTRAINT organization_profile_tax_pair CHECK (
    (tax_id_label IS NULL AND tax_id_value IS NULL)
    OR (tax_id_label IS NOT NULL AND tax_id_value IS NOT NULL)
  ),
  CONSTRAINT organization_profile_secondary_tax_pair CHECK (
    (secondary_tax_id_label IS NULL AND secondary_tax_id_value IS NULL)
    OR (secondary_tax_id_label IS NOT NULL AND secondary_tax_id_value IS NOT NULL)
  )
);

CREATE INDEX organization_profile_created_by_idx ON organization_profile (created_by);
CREATE INDEX organization_profile_updated_by_idx ON organization_profile (updated_by);

INSERT INTO permissions (code, module, action, description) VALUES
  ('masters.read', 'masters', 'read', 'View business masters'),
  ('masters.write', 'masters', 'write', 'Create and edit business masters');

INSERT INTO role_permissions (role_id, permission_id, scope)
SELECT r.id, p.id, matrix.scope
FROM (
  VALUES
    ('ADMIN', 'masters.read', 'ALL'),
    ('ADMIN', 'masters.write', 'ALL'),
    ('SALES_MANAGER', 'masters.read', 'ALL'),
    ('SALES_MANAGER', 'masters.write', 'NONE'),
    ('SALES_EXECUTIVE', 'masters.read', 'ALL'),
    ('SALES_EXECUTIVE', 'masters.write', 'NONE'),
    ('SERVICE_EXECUTIVE', 'masters.read', 'ALL'),
    ('SERVICE_EXECUTIVE', 'masters.write', 'NONE')
) AS matrix(role_code, permission_code, scope)
JOIN roles r ON r.code = matrix.role_code
JOIN permissions p ON p.code = matrix.permission_code;
