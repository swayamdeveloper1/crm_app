CREATE TABLE units (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(20) NOT NULL UNIQUE,
  label VARCHAR(80) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE tax_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(20) NOT NULL UNIQUE,
  label VARCHAR(80) NOT NULL,
  rate NUMERIC(6,3) NOT NULL CHECK (rate >= 0 AND rate <= 100),
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE product_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(40) NOT NULL UNIQUE,
  label VARCHAR(80) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(40) NOT NULL UNIQUE,
  name VARCHAR(200) NOT NULL,
  description TEXT,
  category_id UUID NOT NULL REFERENCES product_categories(id) ON DELETE RESTRICT,
  unit_id UUID NOT NULL REFERENCES units(id) ON DELETE RESTRICT,
  tax_category_id UUID NOT NULL REFERENCES tax_categories(id) ON DELETE RESTRICT,
  default_price NUMERIC(14,2) NOT NULL CHECK (default_price >= 0),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  updated_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE quotation_terms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(40) NOT NULL UNIQUE,
  label VARCHAR(80) NOT NULL,
  body TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE opportunity_stages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(40) NOT NULL UNIQUE,
  label VARCHAR(80) NOT NULL,
  sequence INTEGER NOT NULL UNIQUE,
  default_probability INTEGER NOT NULL CHECK (default_probability BETWEEN 0 AND 100),
  is_terminal BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE opportunity_loss_reasons (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(40) NOT NULL UNIQUE,
  label VARCHAR(80) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE activity_types (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(40) NOT NULL UNIQUE,
  label VARCHAR(80) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE task_priorities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(20) NOT NULL UNIQUE,
  label VARCHAR(80) NOT NULL,
  sort_order INTEGER NOT NULL UNIQUE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE complaint_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(40) NOT NULL UNIQUE,
  label VARCHAR(80) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE complaint_priorities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(20) NOT NULL UNIQUE,
  label VARCHAR(80) NOT NULL,
  sort_order INTEGER NOT NULL UNIQUE,
  response_hours INTEGER NOT NULL CHECK (response_hours > 0),
  resolution_hours INTEGER NOT NULL CHECK (resolution_hours >= response_hours),
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE complaint_resolution_codes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(40) NOT NULL UNIQUE,
  label VARCHAR(80) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);

INSERT INTO units (code, label) VALUES ('EA', 'Each'), ('SET', 'Set'), ('HR', 'Hour'), ('DAY', 'Day'), ('M', 'Metre');
INSERT INTO tax_categories (code, label, rate) VALUES ('ZERO', 'Zero rate', 0), ('STANDARD', 'Standard rate', 5);
INSERT INTO product_categories (code, label) VALUES ('PRODUCT', 'Product'), ('SERVICE', 'Service');
INSERT INTO quotation_terms (code, label, body) VALUES ('STANDARD', 'Standard terms', 'Prices follow the organization currency. This quotation is valid until the date shown.');
INSERT INTO opportunity_stages (code, label, sequence, default_probability, is_terminal) VALUES
  ('QUALIFICATION', 'Qualification', 1, 10, FALSE),
  ('NEEDS_ANALYSIS', 'Needs analysis', 2, 30, FALSE),
  ('PROPOSAL', 'Proposal / quotation', 3, 50, FALSE),
  ('NEGOTIATION', 'Negotiation', 4, 70, FALSE),
  ('WON', 'Won', 5, 100, TRUE),
  ('LOST', 'Lost', 6, 0, TRUE);
INSERT INTO opportunity_loss_reasons (code, label) VALUES
  ('PRICE', 'Price'), ('COMPETITOR', 'Competitor'), ('TIMING', 'Timing'),
  ('PROJECT_CANCELLED', 'Project cancelled'), ('NO_BUDGET', 'No budget'), ('NO_DECISION', 'No decision'), ('OTHER', 'Other');
INSERT INTO activity_types (code, label) VALUES
  ('CALL', 'Call'), ('EMAIL', 'Email'), ('MEETING', 'Meeting'), ('VISIT', 'Visit'), ('DEMO', 'Demo'), ('NOTE', 'Note'), ('OTHER', 'Other');
INSERT INTO task_priorities (code, label, sort_order) VALUES
  ('LOW', 'Low', 1), ('NORMAL', 'Normal', 2), ('HIGH', 'High', 3), ('URGENT', 'Urgent', 4);
INSERT INTO complaint_categories (code, label) VALUES
  ('PRODUCT', 'Product'), ('INSTALLATION', 'Installation'), ('DELIVERY', 'Delivery'),
  ('QUALITY', 'Quality'), ('BILLING', 'Billing'), ('SUPPORT', 'Support'), ('OTHER', 'Other');
INSERT INTO complaint_priorities (code, label, sort_order, response_hours, resolution_hours) VALUES
  ('LOW', 'Low', 1, 48, 120), ('NORMAL', 'Normal', 2, 24, 72), ('HIGH', 'High', 3, 8, 48), ('URGENT', 'Urgent', 4, 4, 24);
INSERT INTO complaint_resolution_codes (code, label) VALUES
  ('FIXED', 'Fixed'), ('REPLACED', 'Replaced'), ('EXPLAINED', 'Explained'), ('DUPLICATE', 'Duplicate'), ('OTHER', 'Other');

INSERT INTO permissions (code, module, action, description) VALUES
  ('products.read', 'products', 'read', 'View the product and service catalogue'),
  ('products.write', 'products', 'write', 'Maintain the product and service catalogue');

INSERT INTO role_permissions (role_id, permission_id, scope)
SELECT r.id, p.id, matrix.scope
FROM (VALUES
  ('ADMIN', 'products.read', 'ALL'), ('ADMIN', 'products.write', 'ALL'),
  ('SALES_MANAGER', 'products.read', 'ALL'), ('SALES_MANAGER', 'products.write', 'NONE'),
  ('SALES_EXECUTIVE', 'products.read', 'ALL'), ('SALES_EXECUTIVE', 'products.write', 'NONE'),
  ('SERVICE_EXECUTIVE', 'products.read', 'ALL'), ('SERVICE_EXECUTIVE', 'products.write', 'NONE')
) AS matrix(role_code, permission_code, scope)
JOIN roles r ON r.code = matrix.role_code
JOIN permissions p ON p.code = matrix.permission_code;
