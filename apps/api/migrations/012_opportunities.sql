ALTER TABLE enquiries ADD CONSTRAINT enquiries_account_id_id_key UNIQUE (account_id, id);
ALTER TABLE enquiries ADD COLUMN opportunity_id UUID;

CREATE SEQUENCE opportunity_no_seq AS INTEGER START WITH 1 INCREMENT BY 1;

CREATE TABLE opportunities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  opportunity_no VARCHAR(20) NOT NULL UNIQUE,
  enquiry_id UUID UNIQUE REFERENCES enquiries(id) ON DELETE RESTRICT,
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
  contact_id UUID,
  project_id UUID,
  title VARCHAR(200) NOT NULL,
  title_key TEXT NOT NULL,
  description TEXT,
  product_interest TEXT,
  expected_value NUMERIC(14,2),
  currency_code VARCHAR(3),
  probability INTEGER NOT NULL CHECK (probability BETWEEN 0 AND 100),
  expected_close_date DATE,
  stage_id UUID NOT NULL REFERENCES opportunity_stages(id) ON DELETE RESTRICT,
  status VARCHAR(20) NOT NULL DEFAULT 'OPEN',
  loss_reason_id UUID REFERENCES opportunity_loss_reasons(id) ON DELETE RESTRICT,
  won_exception_reason VARCHAR(300),
  owner_user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  team_id UUID REFERENCES teams(id) ON DELETE RESTRICT,
  next_follow_up_at TIMESTAMPTZ,
  next_action_waived_reason VARCHAR(300),
  created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  updated_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT opportunities_contact_same_account_fk FOREIGN KEY (account_id, contact_id) REFERENCES contacts (account_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT opportunities_project_same_account_fk FOREIGN KEY (account_id, project_id) REFERENCES projects (account_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT opportunities_enquiry_same_account_fk FOREIGN KEY (account_id, enquiry_id) REFERENCES enquiries (account_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT opportunities_status CHECK (status IN ('OPEN', 'WON', 'LOST')),
  CONSTRAINT opportunities_value CHECK (
    (expected_value IS NULL AND currency_code IS NULL) OR (expected_value IS NOT NULL AND expected_value >= 0 AND currency_code ~ '^[A-Z]{3}$')
  ),
  CONSTRAINT opportunities_next_action CHECK (
    status <> 'OPEN' OR next_follow_up_at IS NOT NULL OR next_action_waived_reason IS NOT NULL
  ),
  CONSTRAINT opportunities_loss CHECK (
    (status = 'LOST' AND loss_reason_id IS NOT NULL) OR (status <> 'LOST' AND loss_reason_id IS NULL)
  ),
  CONSTRAINT opportunities_won_exception CHECK (status = 'WON' OR won_exception_reason IS NULL)
);

ALTER TABLE enquiries
  ADD CONSTRAINT enquiries_opportunity_id_fkey FOREIGN KEY (opportunity_id) REFERENCES opportunities(id) ON DELETE RESTRICT;
CREATE UNIQUE INDEX enquiries_opportunity_id_key ON enquiries (opportunity_id) WHERE opportunity_id IS NOT NULL;
ALTER TABLE opportunities ADD CONSTRAINT opportunities_account_id_id_key UNIQUE (account_id, id);

CREATE TABLE opportunity_stage_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  opportunity_id UUID NOT NULL REFERENCES opportunities(id) ON DELETE RESTRICT,
  from_stage_id UUID REFERENCES opportunity_stages(id) ON DELETE RESTRICT,
  to_stage_id UUID NOT NULL REFERENCES opportunity_stages(id) ON DELETE RESTRICT,
  actor_user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX opportunities_account_id_idx ON opportunities (account_id);
CREATE INDEX opportunities_owner_user_id_idx ON opportunities (owner_user_id);
CREATE INDEX opportunities_team_id_idx ON opportunities (team_id);
CREATE INDEX opportunities_stage_id_idx ON opportunities (stage_id);
CREATE INDEX opportunities_status_idx ON opportunities (status);
CREATE INDEX opportunity_stage_events_opportunity_id_idx ON opportunity_stage_events (opportunity_id);

INSERT INTO permissions (code, module, action, description) VALUES
  ('opportunities.read', 'opportunities', 'read', 'View opportunities in the granted scope'),
  ('opportunities.write', 'opportunities', 'write', 'Create and edit opportunities in the granted scope');

INSERT INTO role_permissions (role_id, permission_id, scope)
SELECT r.id, p.id, matrix.scope
FROM (VALUES
  ('ADMIN', 'opportunities.read', 'ALL'), ('ADMIN', 'opportunities.write', 'ALL'),
  ('SALES_MANAGER', 'opportunities.read', 'TEAM'), ('SALES_MANAGER', 'opportunities.write', 'TEAM'),
  ('SALES_EXECUTIVE', 'opportunities.read', 'OWN'), ('SALES_EXECUTIVE', 'opportunities.write', 'OWN'),
  ('SERVICE_EXECUTIVE', 'opportunities.read', 'NONE'), ('SERVICE_EXECUTIVE', 'opportunities.write', 'NONE')
) AS matrix(role_code, permission_code, scope)
JOIN roles r ON r.code = matrix.role_code
JOIN permissions p ON p.code = matrix.permission_code;
