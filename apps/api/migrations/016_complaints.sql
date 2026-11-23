CREATE SEQUENCE complaint_no_seq AS INTEGER START WITH 1 INCREMENT BY 1;

CREATE TABLE complaints (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  complaint_no VARCHAR(20) NOT NULL UNIQUE,
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
  contact_id UUID,
  project_id UUID,
  category_id UUID NOT NULL REFERENCES complaint_categories(id) ON DELETE RESTRICT,
  priority_id UUID NOT NULL REFERENCES complaint_priorities(id) ON DELETE RESTRICT,
  subject VARCHAR(200) NOT NULL,
  description TEXT NOT NULL,
  impact TEXT,
  received_date DATE NOT NULL,
  assignee_user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  owner_user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  team_id UUID REFERENCES teams(id) ON DELETE RESTRICT,
  status VARCHAR(30) NOT NULL DEFAULT 'NEW',
  waiting_reason VARCHAR(300),
  next_review_date DATE,
  resolution_code_id UUID REFERENCES complaint_resolution_codes(id) ON DELETE RESTRICT,
  resolution_summary TEXT,
  waiting_started_at TIMESTAMPTZ,
  sla_paused_seconds INTEGER NOT NULL DEFAULT 0 CHECK (sla_paused_seconds >= 0),
  closure_requested_at TIMESTAMPTZ,
  closed_at TIMESTAMPTZ,
  closed_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  updated_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT complaints_status CHECK (status IN ('NEW', 'ASSIGNED', 'IN_PROGRESS', 'WAITING', 'RESOLVED', 'CLOSURE_REQUESTED', 'CLOSED', 'REOPENED')),
  CONSTRAINT complaints_contact_same_account_fk FOREIGN KEY (account_id, contact_id) REFERENCES contacts (account_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT complaints_project_same_account_fk FOREIGN KEY (account_id, project_id) REFERENCES projects (account_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT complaints_waiting CHECK (
    (status = 'WAITING' AND waiting_reason IS NOT NULL AND next_review_date IS NOT NULL)
    OR (status <> 'WAITING')
  ),
  CONSTRAINT complaints_closed CHECK (
    (status = 'CLOSED' AND closed_at IS NOT NULL AND closed_by IS NOT NULL)
    OR (status <> 'CLOSED' AND closed_at IS NULL)
  )
);

ALTER TABLE complaints ADD CONSTRAINT complaints_account_id_id_key UNIQUE (account_id, id);
ALTER TABLE activities ADD COLUMN complaint_id UUID;
ALTER TABLE tasks ADD COLUMN complaint_id UUID;
ALTER TABLE activities ADD CONSTRAINT activities_complaint_same_account_fk FOREIGN KEY (account_id, complaint_id) REFERENCES complaints (account_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE tasks ADD CONSTRAINT tasks_complaint_same_account_fk FOREIGN KEY (account_id, complaint_id) REFERENCES complaints (account_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT;

CREATE TABLE complaint_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  complaint_id UUID NOT NULL REFERENCES complaints(id) ON DELETE RESTRICT,
  from_status VARCHAR(30),
  to_status VARCHAR(30) NOT NULL,
  actor_user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  note VARCHAR(500),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX complaints_account_id_idx ON complaints (account_id);
CREATE INDEX complaints_assignee_user_id_idx ON complaints (assignee_user_id);
CREATE INDEX complaints_status_idx ON complaints (status);
CREATE INDEX complaints_team_id_idx ON complaints (team_id);

INSERT INTO permissions (code, module, action, description) VALUES
  ('complaints.read', 'complaints', 'read', 'View complaints in the granted scope'),
  ('complaints.write', 'complaints', 'write', 'Register and update complaints in the granted scope'),
  ('complaints.close', 'complaints', 'close', 'Confirm complaint closure'),
  ('reports.read', 'reports', 'read', 'View reports for records in the granted scope');

INSERT INTO role_permissions (role_id, permission_id, scope)
SELECT r.id, p.id, matrix.scope
FROM (VALUES
  ('ADMIN', 'complaints.read', 'ALL'), ('ADMIN', 'complaints.write', 'ALL'), ('ADMIN', 'complaints.close', 'ALL'), ('ADMIN', 'reports.read', 'ALL'),
  ('SALES_MANAGER', 'complaints.read', 'TEAM'), ('SALES_MANAGER', 'complaints.write', 'NONE'), ('SALES_MANAGER', 'complaints.close', 'NONE'), ('SALES_MANAGER', 'reports.read', 'TEAM'),
  ('SALES_EXECUTIVE', 'complaints.read', 'LINKED'), ('SALES_EXECUTIVE', 'complaints.write', 'NONE'), ('SALES_EXECUTIVE', 'complaints.close', 'NONE'), ('SALES_EXECUTIVE', 'reports.read', 'OWN'),
  ('SERVICE_EXECUTIVE', 'complaints.read', 'ASSIGNED'), ('SERVICE_EXECUTIVE', 'complaints.write', 'ASSIGNED'), ('SERVICE_EXECUTIVE', 'complaints.close', 'NONE'), ('SERVICE_EXECUTIVE', 'reports.read', 'ASSIGNED')
) AS matrix(role_code, permission_code, scope)
JOIN roles r ON r.code = matrix.role_code
JOIN permissions p ON p.code = matrix.permission_code;
