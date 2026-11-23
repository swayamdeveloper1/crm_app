CREATE TABLE activities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  activity_type_id UUID NOT NULL REFERENCES activity_types(id) ON DELETE RESTRICT,
  subject VARCHAR(200) NOT NULL,
  description TEXT,
  outcome TEXT,
  occurred_at TIMESTAMPTZ NOT NULL,
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
  contact_id UUID,
  project_id UUID,
  enquiry_id UUID,
  opportunity_id UUID,
  owner_user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  team_id UUID REFERENCES teams(id) ON DELETE RESTRICT,
  created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT activities_contact_same_account_fk FOREIGN KEY (account_id, contact_id) REFERENCES contacts (account_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT activities_project_same_account_fk FOREIGN KEY (account_id, project_id) REFERENCES projects (account_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT activities_enquiry_same_account_fk FOREIGN KEY (account_id, enquiry_id) REFERENCES enquiries (account_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT activities_opportunity_same_account_fk FOREIGN KEY (account_id, opportunity_id) REFERENCES opportunities (account_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE INDEX activities_account_id_idx ON activities (account_id);
CREATE INDEX activities_occurred_at_idx ON activities (occurred_at);
CREATE INDEX activities_owner_user_id_idx ON activities (owner_user_id);
CREATE INDEX activities_enquiry_id_idx ON activities (enquiry_id);
CREATE INDEX activities_opportunity_id_idx ON activities (opportunity_id);

CREATE TABLE tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title VARCHAR(200) NOT NULL,
  description TEXT,
  priority_id UUID NOT NULL REFERENCES task_priorities(id) ON DELETE RESTRICT,
  assignee_user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  owner_user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  team_id UUID REFERENCES teams(id) ON DELETE RESTRICT,
  due_at TIMESTAMPTZ NOT NULL,
  reminder_at TIMESTAMPTZ,
  status VARCHAR(20) NOT NULL DEFAULT 'OPEN',
  completed_at TIMESTAMPTZ,
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
  contact_id UUID,
  project_id UUID,
  enquiry_id UUID,
  opportunity_id UUID,
  source VARCHAR(30) NOT NULL DEFAULT 'MANUAL',
  created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  updated_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT tasks_status CHECK (status IN ('OPEN', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED')),
  CONSTRAINT tasks_source CHECK (source IN ('MANUAL', 'ENQUIRY_FOLLOW_UP', 'OPPORTUNITY_FOLLOW_UP')),
  CONSTRAINT tasks_completed CHECK (
    (status = 'COMPLETED' AND completed_at IS NOT NULL) OR (status <> 'COMPLETED' AND completed_at IS NULL)
  ),
  CONSTRAINT tasks_contact_same_account_fk FOREIGN KEY (account_id, contact_id) REFERENCES contacts (account_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT tasks_project_same_account_fk FOREIGN KEY (account_id, project_id) REFERENCES projects (account_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT tasks_enquiry_same_account_fk FOREIGN KEY (account_id, enquiry_id) REFERENCES enquiries (account_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT tasks_opportunity_same_account_fk FOREIGN KEY (account_id, opportunity_id) REFERENCES opportunities (account_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE UNIQUE INDEX tasks_one_open_enquiry_follow_up ON tasks (enquiry_id) WHERE source = 'ENQUIRY_FOLLOW_UP' AND status IN ('OPEN', 'IN_PROGRESS');
CREATE UNIQUE INDEX tasks_one_open_opportunity_follow_up ON tasks (opportunity_id) WHERE source = 'OPPORTUNITY_FOLLOW_UP' AND status IN ('OPEN', 'IN_PROGRESS');
CREATE INDEX tasks_assignee_user_id_idx ON tasks (assignee_user_id);
CREATE INDEX tasks_owner_user_id_idx ON tasks (owner_user_id);
CREATE INDEX tasks_due_at_idx ON tasks (due_at);
CREATE INDEX tasks_status_idx ON tasks (status);
CREATE INDEX tasks_account_id_idx ON tasks (account_id);

CREATE TABLE task_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id UUID NOT NULL REFERENCES tasks(id) ON DELETE RESTRICT,
  from_status VARCHAR(20),
  to_status VARCHAR(20) NOT NULL,
  actor_user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO permissions (code, module, action, description) VALUES
  ('activities.read', 'activities', 'read', 'View activities in the granted scope'),
  ('activities.write', 'activities', 'write', 'Log activities in the granted scope'),
  ('tasks.read', 'tasks', 'read', 'View tasks in the granted scope'),
  ('tasks.write', 'tasks', 'write', 'Create and update tasks in the granted scope');

INSERT INTO role_permissions (role_id, permission_id, scope)
SELECT r.id, p.id, matrix.scope
FROM (VALUES
  ('ADMIN', 'activities.read', 'ALL'), ('ADMIN', 'activities.write', 'ALL'),
  ('SALES_MANAGER', 'activities.read', 'TEAM'), ('SALES_MANAGER', 'activities.write', 'TEAM'),
  ('SALES_EXECUTIVE', 'activities.read', 'OWN'), ('SALES_EXECUTIVE', 'activities.write', 'OWN'),
  ('SERVICE_EXECUTIVE', 'activities.read', 'ASSIGNED'), ('SERVICE_EXECUTIVE', 'activities.write', 'ASSIGNED'),
  ('ADMIN', 'tasks.read', 'ALL'), ('ADMIN', 'tasks.write', 'ALL'),
  ('SALES_MANAGER', 'tasks.read', 'TEAM'), ('SALES_MANAGER', 'tasks.write', 'TEAM'),
  ('SALES_EXECUTIVE', 'tasks.read', 'OWN'), ('SALES_EXECUTIVE', 'tasks.write', 'OWN'),
  ('SERVICE_EXECUTIVE', 'tasks.read', 'ASSIGNED'), ('SERVICE_EXECUTIVE', 'tasks.write', 'ASSIGNED')
) AS matrix(role_code, permission_code, scope)
JOIN roles r ON r.code = matrix.role_code
JOIN permissions p ON p.code = matrix.permission_code;
