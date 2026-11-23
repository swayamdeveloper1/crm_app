CREATE TABLE industries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(40) NOT NULL UNIQUE,
  label VARCHAR(80) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE account_types (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(40) NOT NULL UNIQUE,
  label VARCHAR(80) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO account_types (code, label) VALUES
  ('PROSPECT', 'Prospect'),
  ('CUSTOMER', 'Customer');

ALTER TABLE accounts ADD COLUMN industry_id UUID REFERENCES industries(id) ON DELETE RESTRICT;
ALTER TABLE accounts ADD COLUMN account_type_id UUID REFERENCES account_types(id) ON DELETE RESTRICT;
CREATE INDEX accounts_industry_id_idx ON accounts (industry_id);
CREATE INDEX accounts_account_type_id_idx ON accounts (account_type_id);

CREATE TABLE discount_policies (
  id BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id),
  max_line_discount_pct NUMERIC(5,2) CHECK (max_line_discount_pct IS NULL OR (max_line_discount_pct >= 0 AND max_line_discount_pct <= 100)),
  updated_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO discount_policies (id, max_line_discount_pct) VALUES (TRUE, NULL);

CREATE TABLE notification_templates (
  kind VARCHAR(60) PRIMARY KEY,
  title VARCHAR(120) NOT NULL,
  body VARCHAR(400) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO notification_templates (kind, title, body) VALUES
  ('enquiry.assigned', 'Enquiry assigned', '{{body}}'),
  ('task.assigned', 'Task assigned', '{{body}}'),
  ('task.due', 'Upcoming task', '{{body}}'),
  ('task.overdue', 'Overdue task', '{{body}}'),
  ('quotation.submitted', 'Quotation submitted', '{{body}}'),
  ('quotation.approved', 'Quotation approved', '{{body}}'),
  ('quotation.rejected', 'Quotation rejected', '{{body}}'),
  ('complaint.assigned', 'Complaint assigned', '{{body}}');
