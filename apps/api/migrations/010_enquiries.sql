ALTER TABLE projects
  ADD CONSTRAINT projects_account_id_id_key UNIQUE (account_id, id);

CREATE TABLE enquiry_sources (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(40) NOT NULL UNIQUE,
  label VARCHAR(80) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE enquiry_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(40) NOT NULL UNIQUE,
  label VARCHAR(80) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE enquiry_close_reasons (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(40) NOT NULL UNIQUE,
  label VARCHAR(80) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);

INSERT INTO enquiry_sources (code, label) VALUES
  ('WEBSITE', 'Website'),
  ('REFERRAL', 'Referral'),
  ('CALL', 'Call'),
  ('EMAIL', 'Email'),
  ('EXHIBITION', 'Exhibition'),
  ('SOCIAL', 'Social'),
  ('PARTNER', 'Partner'),
  ('OTHER', 'Other');

INSERT INTO enquiry_categories (code, label) VALUES
  ('PRODUCT', 'Product inquiry'),
  ('SERVICE', 'Service inquiry'),
  ('PROJECT', 'Project inquiry'),
  ('PRICING', 'Pricing request'),
  ('OTHER', 'Other');

INSERT INTO enquiry_close_reasons (code, label) VALUES
  ('NO_REQUIREMENT', 'No requirement'),
  ('BUDGET', 'Budget'),
  ('COMPETITOR', 'Competitor'),
  ('NO_RESPONSE', 'No response'),
  ('DUPLICATE', 'Duplicate'),
  ('INVALID', 'Invalid'),
  ('OTHER', 'Other');

CREATE SEQUENCE enquiry_no_seq AS INTEGER START WITH 1 INCREMENT BY 1;

CREATE TABLE enquiries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  enquiry_no VARCHAR(20) NOT NULL UNIQUE,
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
  contact_id UUID,
  project_id UUID,
  source_id UUID NOT NULL REFERENCES enquiry_sources(id) ON DELETE RESTRICT,
  category_id UUID NOT NULL REFERENCES enquiry_categories(id) ON DELETE RESTRICT,
  title VARCHAR(200) NOT NULL,
  title_key TEXT NOT NULL,
  requirement TEXT NOT NULL,
  product_interest TEXT,
  priority VARCHAR(20) NOT NULL DEFAULT 'MEDIUM',
  owner_user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  team_id UUID REFERENCES teams(id) ON DELETE RESTRICT,
  received_date DATE NOT NULL,
  requested_response_date DATE,
  next_follow_up_at TIMESTAMPTZ,
  next_action_waived_reason VARCHAR(300),
  status VARCHAR(20) NOT NULL DEFAULT 'NEW',
  close_reason_id UUID REFERENCES enquiry_close_reasons(id) ON DELETE RESTRICT,
  converted_at TIMESTAMPTZ,
  expected_value NUMERIC(14,2),
  currency_code VARCHAR(3),
  created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  updated_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT enquiries_contact_same_account_fk
    FOREIGN KEY (account_id, contact_id) REFERENCES contacts (account_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT enquiries_project_same_account_fk
    FOREIGN KEY (account_id, project_id) REFERENCES projects (account_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT enquiries_priority CHECK (priority IN ('LOW', 'MEDIUM', 'HIGH')),
  CONSTRAINT enquiries_status CHECK (status IN ('NEW', 'ASSIGNED', 'CONTACTED', 'QUALIFIED', 'NOT_QUALIFIED', 'CONVERTED', 'CLOSED')),
  CONSTRAINT enquiries_response_date CHECK (requested_response_date IS NULL OR requested_response_date >= received_date),
  CONSTRAINT enquiries_expected_value CHECK (expected_value IS NULL OR expected_value >= 0),
  CONSTRAINT enquiries_currency_snapshot CHECK (
    (expected_value IS NULL AND currency_code IS NULL)
    OR (expected_value IS NOT NULL AND currency_code ~ '^[A-Z]{3}$')
  ),
  CONSTRAINT enquiries_next_action CHECK (
    status NOT IN ('NEW', 'ASSIGNED', 'CONTACTED', 'QUALIFIED')
    OR next_follow_up_at IS NOT NULL
    OR next_action_waived_reason IS NOT NULL
  ),
  CONSTRAINT enquiries_close_reason CHECK (
    (status IN ('NOT_QUALIFIED', 'CLOSED') AND close_reason_id IS NOT NULL)
    OR (status NOT IN ('NOT_QUALIFIED', 'CLOSED') AND close_reason_id IS NULL)
  ),
  CONSTRAINT enquiries_converted_stamp CHECK (
    (status = 'CONVERTED' AND converted_at IS NOT NULL)
    OR (status <> 'CONVERTED' AND converted_at IS NULL)
  )
);

CREATE INDEX enquiries_account_id_idx ON enquiries (account_id);
CREATE INDEX enquiries_contact_id_idx ON enquiries (contact_id);
CREATE INDEX enquiries_project_id_idx ON enquiries (project_id);
CREATE INDEX enquiries_owner_user_id_idx ON enquiries (owner_user_id);
CREATE INDEX enquiries_team_id_idx ON enquiries (team_id);
CREATE INDEX enquiries_status_idx ON enquiries (status);
CREATE INDEX enquiries_source_id_idx ON enquiries (source_id);
CREATE INDEX enquiries_category_id_idx ON enquiries (category_id);
CREATE INDEX enquiries_priority_idx ON enquiries (priority);
CREATE INDEX enquiries_received_date_idx ON enquiries (received_date);
CREATE INDEX enquiries_next_follow_up_at_idx ON enquiries (next_follow_up_at);
CREATE INDEX enquiries_title_key_idx ON enquiries (title_key);

CREATE FUNCTION enquiries_conversion_guard() RETURNS trigger AS $$
BEGIN
  IF NEW.status = 'CONVERTED' AND OLD.status IS DISTINCT FROM 'CONVERTED' AND OLD.status <> 'QUALIFIED' THEN
    RAISE EXCEPTION 'Only a qualified enquiry can be converted';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER enquiries_conversion_guard
  BEFORE UPDATE OF status ON enquiries
  FOR EACH ROW EXECUTE FUNCTION enquiries_conversion_guard();

INSERT INTO permissions (code, module, action, description) VALUES
  ('enquiries.read', 'enquiries', 'read', 'View enquiries in the granted scope'),
  ('enquiries.write', 'enquiries', 'write', 'Create and edit enquiries in the granted scope');

INSERT INTO role_permissions (role_id, permission_id, scope)
SELECT r.id, p.id, matrix.scope
FROM (
  VALUES
    ('ADMIN', 'enquiries.read', 'ALL'),
    ('ADMIN', 'enquiries.write', 'ALL'),
    ('SALES_MANAGER', 'enquiries.read', 'TEAM'),
    ('SALES_MANAGER', 'enquiries.write', 'TEAM'),
    ('SALES_EXECUTIVE', 'enquiries.read', 'OWN'),
    ('SALES_EXECUTIVE', 'enquiries.write', 'OWN'),
    ('SERVICE_EXECUTIVE', 'enquiries.read', 'NONE'),
    ('SERVICE_EXECUTIVE', 'enquiries.write', 'NONE')
) AS matrix(role_code, permission_code, scope)
JOIN roles r ON r.code = matrix.role_code
JOIN permissions p ON p.code = matrix.permission_code;
