CREATE TABLE visits (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
  contact_id UUID,
  project_id UUID,
  enquiry_id UUID,
  opportunity_id UUID,
  complaint_id UUID,
  visit_type VARCHAR(20) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'PLANNED',
  assignee_user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  owner_user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  team_id UUID REFERENCES teams(id) ON DELETE RESTRICT,
  planned_at TIMESTAMPTZ,
  checked_in_at TIMESTAMPTZ,
  checked_out_at TIMESTAMPTZ,
  latitude NUMERIC(9,6),
  longitude NUMERIC(9,6),
  location_label VARCHAR(200),
  notes TEXT,
  discussion_summary TEXT,
  outcome TEXT,
  next_action VARCHAR(300),
  created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  updated_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT visits_type CHECK (visit_type IN ('SITE', 'OFFICE', 'FOLLOW_UP', 'TECHNICAL', 'COMPLAINT')),
  CONSTRAINT visits_status CHECK (status IN ('PLANNED', 'CHECKED_IN', 'COMPLETED', 'CANCELLED')),
  CONSTRAINT visits_planned CHECK (status <> 'PLANNED' OR planned_at IS NOT NULL),
  CONSTRAINT visits_times CHECK (checked_out_at IS NULL OR (checked_in_at IS NOT NULL AND checked_out_at >= checked_in_at)),
  CONSTRAINT visits_coordinates CHECK (
    (latitude IS NULL AND longitude IS NULL)
    OR (latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180)
  ),
  CONSTRAINT visits_contact_same_account_fk FOREIGN KEY (account_id, contact_id) REFERENCES contacts (account_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT visits_project_same_account_fk FOREIGN KEY (account_id, project_id) REFERENCES projects (account_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT visits_enquiry_same_account_fk FOREIGN KEY (account_id, enquiry_id) REFERENCES enquiries (account_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT visits_opportunity_same_account_fk FOREIGN KEY (account_id, opportunity_id) REFERENCES opportunities (account_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT visits_complaint_same_account_fk FOREIGN KEY (account_id, complaint_id) REFERENCES complaints (account_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE INDEX visits_account_id_idx ON visits (account_id);
CREATE INDEX visits_owner_user_id_idx ON visits (owner_user_id);
CREATE INDEX visits_assignee_user_id_idx ON visits (assignee_user_id);
CREATE INDEX visits_team_id_idx ON visits (team_id);
CREATE INDEX visits_status_idx ON visits (status);
CREATE INDEX visits_planned_at_idx ON visits (planned_at);
CREATE INDEX visits_type_idx ON visits (visit_type);
ALTER TABLE visits ADD CONSTRAINT visits_account_id_id_key UNIQUE (account_id, id);

CREATE TABLE interest_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(40) NOT NULL UNIQUE,
  label VARCHAR(80) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE interest_subcategories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category_id UUID NOT NULL REFERENCES interest_categories(id) ON DELETE RESTRICT,
  label VARCHAR(80) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (category_id, label)
);

INSERT INTO interest_categories (code, label) VALUES
  ('PIPING', 'Piping'),
  ('FITTINGS', 'Fittings'),
  ('VALVES', 'Valves'),
  ('SAFETY', 'Safety'),
  ('PLUMBING_FIXTURES', 'Plumbing Fixtures');

INSERT INTO interest_subcategories (category_id, label)
SELECT c.id, sub.label
FROM interest_categories c
JOIN (VALUES
  ('PIPING', 'CPVC'), ('PIPING', 'UPVC'), ('PIPING', 'HDPE'), ('PIPING', 'GI Pipes'), ('PIPING', 'MS Pipes'), ('PIPING', 'SS Pipes'),
  ('FITTINGS', 'Elbows'), ('FITTINGS', 'Tees'), ('FITTINGS', 'Reducers'), ('FITTINGS', 'Couplers'), ('FITTINGS', 'Flanges'),
  ('VALVES', 'Butterfly'), ('VALVES', 'Gate'), ('VALVES', 'Ball'), ('VALVES', 'Globe'),
  ('SAFETY', 'Helmets'), ('SAFETY', 'Safety Vests'), ('SAFETY', 'Gloves'), ('SAFETY', 'Goggles'), ('SAFETY', 'Shoes'),
  ('PLUMBING_FIXTURES', 'Water Closets'), ('PLUMBING_FIXTURES', 'Wash Basins'), ('PLUMBING_FIXTURES', 'Faucets'), ('PLUMBING_FIXTURES', 'Showers'), ('PLUMBING_FIXTURES', 'Flush Systems')
) AS sub(code, label) ON sub.code = c.code;

CREATE TABLE product_interests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
  project_id UUID,
  opportunity_id UUID,
  category_id UUID NOT NULL REFERENCES interest_categories(id) ON DELETE RESTRICT,
  subcategory_id UUID REFERENCES interest_subcategories(id) ON DELETE RESTRICT,
  subcategory_key TEXT NOT NULL DEFAULT '',
  interest_level VARCHAR(10) NOT NULL,
  activity_id UUID REFERENCES activities(id) ON DELETE RESTRICT,
  visit_id UUID REFERENCES visits(id) ON DELETE RESTRICT,
  owner_user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  team_id UUID REFERENCES teams(id) ON DELETE RESTRICT,
  created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  updated_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT product_interests_level CHECK (interest_level IN ('HIGH', 'MEDIUM', 'LOW', 'NONE')),
  CONSTRAINT product_interests_project_same_account_fk FOREIGN KEY (account_id, project_id) REFERENCES projects (account_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT product_interests_opportunity_same_account_fk FOREIGN KEY (account_id, opportunity_id) REFERENCES opportunities (account_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT product_interests_visit_same_account_fk FOREIGN KEY (account_id, visit_id) REFERENCES visits (account_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  UNIQUE NULLS NOT DISTINCT (account_id, category_id, subcategory_key, project_id, opportunity_id)
);

CREATE INDEX product_interests_account_id_idx ON product_interests (account_id);
CREATE INDEX product_interests_owner_user_id_idx ON product_interests (owner_user_id);
CREATE INDEX product_interests_category_id_idx ON product_interests (category_id);

CREATE TABLE competitor_observations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  competitor_name VARCHAR(150) NOT NULL,
  competitor_key TEXT NOT NULL,
  brand_range VARCHAR(200),
  pricing_position VARCHAR(20) NOT NULL DEFAULT 'UNKNOWN',
  pricing_note VARCHAR(200),
  lead_time VARCHAR(80),
  strengths TEXT,
  weaknesses TEXT,
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
  project_id UUID,
  visit_id UUID,
  observed_on DATE NOT NULL,
  notes TEXT,
  owner_user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  team_id UUID REFERENCES teams(id) ON DELETE RESTRICT,
  created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  updated_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT competitor_observations_position CHECK (pricing_position IN ('BELOW', 'AT_PAR', 'ABOVE', 'UNKNOWN')),
  CONSTRAINT competitor_observations_project_same_account_fk FOREIGN KEY (account_id, project_id) REFERENCES projects (account_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT competitor_observations_visit_same_account_fk FOREIGN KEY (account_id, visit_id) REFERENCES visits (account_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE INDEX competitor_observations_account_id_idx ON competitor_observations (account_id);
CREATE INDEX competitor_observations_owner_user_id_idx ON competitor_observations (owner_user_id);
CREATE INDEX competitor_observations_key_idx ON competitor_observations (competitor_key);
CREATE INDEX competitor_observations_observed_on_idx ON competitor_observations (observed_on);
CREATE INDEX competitor_observations_project_id_idx ON competitor_observations (project_id);

INSERT INTO permissions (code, module, action, description) VALUES
  ('visits.read', 'visits', 'read', 'View visits in the granted scope'),
  ('visits.write', 'visits', 'write', 'Plan and update visits in the granted scope'),
  ('product_interest.read', 'product_interest', 'read', 'View product interest in the granted scope'),
  ('product_interest.write', 'product_interest', 'write', 'Record product interest in the granted scope'),
  ('competitor_intel.read', 'competitor_intel', 'read', 'View competitor observations in the granted scope'),
  ('competitor_intel.write', 'competitor_intel', 'write', 'Record competitor observations in the granted scope');

INSERT INTO role_permissions (role_id, permission_id, scope)
SELECT r.id, p.id, matrix.scope
FROM (
  VALUES
    ('ADMIN', 'visits.read', 'ALL'),
    ('ADMIN', 'visits.write', 'ALL'),
    ('SALES_MANAGER', 'visits.read', 'TEAM'),
    ('SALES_MANAGER', 'visits.write', 'TEAM'),
    ('SALES_EXECUTIVE', 'visits.read', 'OWN'),
    ('SALES_EXECUTIVE', 'visits.write', 'OWN'),
    ('SERVICE_EXECUTIVE', 'visits.read', 'ASSIGNED'),
    ('SERVICE_EXECUTIVE', 'visits.write', 'ASSIGNED'),
    ('ADMIN', 'product_interest.read', 'ALL'),
    ('ADMIN', 'product_interest.write', 'ALL'),
    ('SALES_MANAGER', 'product_interest.read', 'TEAM'),
    ('SALES_MANAGER', 'product_interest.write', 'TEAM'),
    ('SALES_EXECUTIVE', 'product_interest.read', 'OWN'),
    ('SALES_EXECUTIVE', 'product_interest.write', 'OWN'),
    ('SERVICE_EXECUTIVE', 'product_interest.read', 'NONE'),
    ('SERVICE_EXECUTIVE', 'product_interest.write', 'NONE'),
    ('ADMIN', 'competitor_intel.read', 'ALL'),
    ('ADMIN', 'competitor_intel.write', 'ALL'),
    ('SALES_MANAGER', 'competitor_intel.read', 'TEAM'),
    ('SALES_MANAGER', 'competitor_intel.write', 'TEAM'),
    ('SALES_EXECUTIVE', 'competitor_intel.read', 'OWN'),
    ('SALES_EXECUTIVE', 'competitor_intel.write', 'OWN'),
    ('SERVICE_EXECUTIVE', 'competitor_intel.read', 'NONE'),
    ('SERVICE_EXECUTIVE', 'competitor_intel.write', 'NONE')
) AS matrix(role_code, permission_code, scope)
JOIN roles r ON r.code = matrix.role_code
JOIN permissions p ON p.code = matrix.permission_code;
