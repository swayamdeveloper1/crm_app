CREATE SEQUENCE quotation_no_seq AS INTEGER START WITH 1 INCREMENT BY 1;

CREATE TABLE quotations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  quotation_no VARCHAR(20) NOT NULL,
  revision INTEGER NOT NULL CHECK (revision >= 1),
  previous_quotation_id UUID,
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
  contact_id UUID,
  project_id UUID,
  opportunity_id UUID NOT NULL,
  quote_date DATE NOT NULL,
  valid_until DATE,
  currency_code VARCHAR(3) NOT NULL CHECK (currency_code ~ '^[A-Z]{3}$'),
  terms_id UUID REFERENCES quotation_terms(id) ON DELETE RESTRICT,
  status VARCHAR(20) NOT NULL DEFAULT 'DRAFT',
  subtotal NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
  discount_total NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (discount_total >= 0),
  tax_total NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (tax_total >= 0),
  grand_total NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (grand_total >= 0),
  owner_user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  team_id UUID REFERENCES teams(id) ON DELETE RESTRICT,
  submitted_at TIMESTAMPTZ,
  decided_at TIMESTAMPTZ,
  decided_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  decision_remarks VARCHAR(500),
  sent_at TIMESTAMPTZ,
  response_channel VARCHAR(40),
  response_at TIMESTAMPTZ,
  response_remarks VARCHAR(500),
  created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  updated_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT quotations_no_revision UNIQUE (quotation_no, revision),
  CONSTRAINT quotations_status CHECK (status IN ('DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'SENT', 'ACCEPTED', 'DECLINED', 'EXPIRED')),
  CONSTRAINT quotations_validity CHECK (valid_until IS NULL OR valid_until >= quote_date),
  CONSTRAINT quotations_contact_same_account_fk FOREIGN KEY (account_id, contact_id) REFERENCES contacts (account_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT quotations_project_same_account_fk FOREIGN KEY (account_id, project_id) REFERENCES projects (account_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT quotations_opportunity_same_account_fk FOREIGN KEY (account_id, opportunity_id) REFERENCES opportunities (account_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT quotations_previous_fkey FOREIGN KEY (previous_quotation_id) REFERENCES quotations(id) ON DELETE RESTRICT
);

CREATE TABLE quotation_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  quotation_id UUID NOT NULL REFERENCES quotations(id) ON DELETE RESTRICT,
  line_no INTEGER NOT NULL CHECK (line_no > 0),
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  description VARCHAR(400) NOT NULL,
  quantity NUMERIC(12,3) NOT NULL CHECK (quantity > 0),
  unit_id UUID NOT NULL REFERENCES units(id) ON DELETE RESTRICT,
  rate NUMERIC(14,2) NOT NULL CHECK (rate >= 0),
  discount_pct NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (discount_pct >= 0 AND discount_pct <= 100),
  tax_rate NUMERIC(6,3) NOT NULL CHECK (tax_rate >= 0 AND tax_rate <= 100),
  line_subtotal NUMERIC(14,2) NOT NULL CHECK (line_subtotal >= 0),
  discount_amount NUMERIC(14,2) NOT NULL CHECK (discount_amount >= 0),
  tax_amount NUMERIC(14,2) NOT NULL CHECK (tax_amount >= 0),
  line_total NUMERIC(14,2) NOT NULL CHECK (line_total >= 0),
  CONSTRAINT quotation_lines_line UNIQUE (quotation_id, line_no)
);

CREATE TABLE quotation_decisions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  quotation_id UUID NOT NULL REFERENCES quotations(id) ON DELETE RESTRICT,
  action VARCHAR(20) NOT NULL CHECK (action IN ('SUBMITTED', 'APPROVED', 'REJECTED')),
  actor_user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  remarks VARCHAR(500),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX quotations_account_id_idx ON quotations (account_id);
CREATE INDEX quotations_opportunity_id_idx ON quotations (opportunity_id);
CREATE INDEX quotations_owner_user_id_idx ON quotations (owner_user_id);
CREATE INDEX quotations_status_idx ON quotations (status);
CREATE INDEX quotation_lines_quotation_id_idx ON quotation_lines (quotation_id);

INSERT INTO permissions (code, module, action, description) VALUES
  ('quotations.read', 'quotations', 'read', 'View quotations in the granted scope'),
  ('quotations.write', 'quotations', 'write', 'Draft and revise quotations in the granted scope'),
  ('quotations.approve', 'quotations', 'approve', 'Approve or reject submitted quotations');

INSERT INTO role_permissions (role_id, permission_id, scope)
SELECT r.id, p.id, matrix.scope
FROM (VALUES
  ('ADMIN', 'quotations.read', 'ALL'), ('ADMIN', 'quotations.write', 'ALL'), ('ADMIN', 'quotations.approve', 'ALL'),
  ('SALES_MANAGER', 'quotations.read', 'TEAM'), ('SALES_MANAGER', 'quotations.write', 'NONE'), ('SALES_MANAGER', 'quotations.approve', 'TEAM'),
  ('SALES_EXECUTIVE', 'quotations.read', 'OWN'), ('SALES_EXECUTIVE', 'quotations.write', 'OWN'), ('SALES_EXECUTIVE', 'quotations.approve', 'NONE'),
  ('SERVICE_EXECUTIVE', 'quotations.read', 'NONE'), ('SERVICE_EXECUTIVE', 'quotations.write', 'NONE'), ('SERVICE_EXECUTIVE', 'quotations.approve', 'NONE')
) AS matrix(role_code, permission_code, scope)
JOIN roles r ON r.code = matrix.role_code
JOIN permissions p ON p.code = matrix.permission_code;
