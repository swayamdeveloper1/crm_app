-- Preserve the integer starter identity tables by renaming them.
-- This migration does not drop, truncate, or update those rows.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'users'
  ) THEN
    RAISE EXCEPTION 'users is missing. Apply 001_starter_identity.sql first';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'starter_users'
  ) THEN
    RAISE EXCEPTION 'starter_users already exists. Refusing to rename identity tables again';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'users'
      AND column_name = 'id'
      AND udt_name = 'uuid'
  ) THEN
    RAISE EXCEPTION 'users.id is already uuid. Refusing to overwrite the identity schema';
  END IF;
END $$;

ALTER TABLE users RENAME CONSTRAINT users_pkey TO starter_users_pkey;
ALTER TABLE users RENAME CONSTRAINT users_email_key TO starter_users_email_key;
ALTER TABLE roles RENAME CONSTRAINT roles_pkey TO starter_roles_pkey;
ALTER TABLE roles RENAME CONSTRAINT roles_name_key TO starter_roles_name_key;
ALTER TABLE permissions RENAME CONSTRAINT permissions_pkey TO starter_permissions_pkey;
ALTER TABLE permissions RENAME CONSTRAINT permissions_slug_key TO starter_permissions_slug_key;
ALTER TABLE user_roles RENAME CONSTRAINT user_roles_pkey TO starter_user_roles_pkey;
ALTER TABLE user_roles RENAME CONSTRAINT user_roles_user_id_fkey TO starter_user_roles_user_id_fkey;
ALTER TABLE user_roles RENAME CONSTRAINT user_roles_role_id_fkey TO starter_user_roles_role_id_fkey;
ALTER TABLE role_permissions RENAME CONSTRAINT role_permissions_pkey TO starter_role_permissions_pkey;
ALTER TABLE role_permissions RENAME CONSTRAINT role_permissions_role_id_fkey TO starter_role_permissions_role_id_fkey;
ALTER TABLE role_permissions RENAME CONSTRAINT role_permissions_permission_id_fkey TO starter_role_permissions_permission_id_fkey;

ALTER TABLE user_roles RENAME TO starter_user_roles;
ALTER TABLE role_permissions RENAME TO starter_role_permissions;
ALTER TABLE users RENAME TO starter_users;
ALTER TABLE roles RENAME TO starter_roles;
ALTER TABLE permissions RENAME TO starter_permissions;

ALTER SEQUENCE users_id_seq RENAME TO starter_users_id_seq;
ALTER SEQUENCE roles_id_seq RENAME TO starter_roles_id_seq;
ALTER SEQUENCE permissions_id_seq RENAME TO starter_permissions_id_seq;

CREATE TABLE roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(50) NOT NULL UNIQUE,
  name VARCHAR(100) NOT NULL,
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT roles_code_allowed CHECK (
    code IN ('ADMIN', 'SALES_MANAGER', 'SALES_EXECUTIVE', 'SERVICE_EXECUTIVE')
  )
);

CREATE TABLE permissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(100) NOT NULL UNIQUE,
  module VARCHAR(50) NOT NULL,
  action VARCHAR(50) NOT NULL,
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name VARCHAR(150) NOT NULL,
  email VARCHAR(255) NOT NULL UNIQUE,
  login_name VARCHAR(150) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  manager_user_id UUID,
  token_version INTEGER NOT NULL DEFAULT 0,
  password_changed_at TIMESTAMPTZ,
  reset_token_hash VARCHAR(64),
  reset_token_expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE teams (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(150) NOT NULL UNIQUE,
  manager_user_id UUID,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE users
  ADD COLUMN team_id UUID,
  ADD CONSTRAINT users_team_id_fkey FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE RESTRICT,
  ADD CONSTRAINT users_manager_user_id_fkey FOREIGN KEY (manager_user_id) REFERENCES users(id) ON DELETE RESTRICT;

ALTER TABLE teams
  ADD CONSTRAINT teams_manager_user_id_fkey FOREIGN KEY (manager_user_id) REFERENCES users(id) ON DELETE RESTRICT;

CREATE TABLE user_roles (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  role_id UUID NOT NULL REFERENCES roles(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, role_id)
);

CREATE TABLE role_permissions (
  role_id UUID NOT NULL REFERENCES roles(id) ON DELETE RESTRICT,
  permission_id UUID NOT NULL REFERENCES permissions(id) ON DELETE RESTRICT,
  scope VARCHAR(20) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT role_permissions_scope_allowed CHECK (
    scope IN ('ALL', 'TEAM', 'OWN', 'ASSIGNED', 'LINKED', 'NONE')
  ),
  UNIQUE (role_id, permission_id, scope)
);

CREATE TABLE team_members (
  team_id UUID NOT NULL REFERENCES teams(id) ON DELETE RESTRICT,
  user_id UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (team_id, user_id)
);

CREATE TABLE audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id UUID REFERENCES users(id) ON DELETE RESTRICT,
  action VARCHAR(100) NOT NULL,
  entity_type VARCHAR(50) NOT NULL,
  entity_id UUID,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  ip VARCHAR(64),
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX users_team_id_idx ON users (team_id);
CREATE INDEX users_manager_user_id_idx ON users (manager_user_id);
CREATE INDEX users_is_active_idx ON users (is_active);
CREATE INDEX teams_manager_user_id_idx ON teams (manager_user_id);
CREATE INDEX role_permissions_role_id_idx ON role_permissions (role_id);
CREATE INDEX audit_logs_actor_user_id_idx ON audit_logs (actor_user_id);
CREATE INDEX audit_logs_created_at_idx ON audit_logs (created_at);
CREATE INDEX audit_logs_entity_idx ON audit_logs (entity_type, entity_id);

INSERT INTO permissions (code, module, action, description) VALUES
  ('users.read', 'users', 'read', 'View user accounts'),
  ('users.write', 'users', 'write', 'Create and edit user accounts'),
  ('users.activate', 'users', 'activate', 'Activate or deactivate user accounts'),
  ('roles.assign', 'roles', 'assign', 'Assign the four approved roles'),
  ('teams.view', 'teams', 'view', 'View teams'),
  ('teams.manage', 'teams', 'manage', 'Create and edit teams and membership'),
  ('audit.read', 'audit', 'read', 'View audit history'),
  ('profile.read', 'profile', 'read', 'View own profile'),
  ('profile.update', 'profile', 'update', 'Update own profile'),
  ('password.change', 'password', 'change', 'Change own password');

INSERT INTO roles (code, name, description) VALUES
  ('ADMIN', 'Admin', 'System setup, users, roles, and audit'),
  ('SALES_MANAGER', 'Sales Manager', 'Sales team operations'),
  ('SALES_EXECUTIVE', 'Sales Executive', 'Own and assigned sales work'),
  ('SERVICE_EXECUTIVE', 'Service Executive', 'Assigned service work');

INSERT INTO role_permissions (role_id, permission_id, scope)
SELECT r.id, p.id, matrix.scope
FROM (
  VALUES
    ('ADMIN', 'users.read', 'ALL'),
    ('ADMIN', 'users.write', 'ALL'),
    ('ADMIN', 'users.activate', 'ALL'),
    ('ADMIN', 'roles.assign', 'ALL'),
    ('ADMIN', 'teams.view', 'ALL'),
    ('ADMIN', 'teams.manage', 'ALL'),
    ('ADMIN', 'audit.read', 'ALL'),
    ('ADMIN', 'profile.read', 'OWN'),
    ('ADMIN', 'profile.update', 'OWN'),
    ('ADMIN', 'password.change', 'OWN'),
    ('SALES_MANAGER', 'users.read', 'NONE'),
    ('SALES_MANAGER', 'users.write', 'NONE'),
    ('SALES_MANAGER', 'users.activate', 'NONE'),
    ('SALES_MANAGER', 'roles.assign', 'NONE'),
    ('SALES_MANAGER', 'teams.view', 'TEAM'),
    ('SALES_MANAGER', 'teams.manage', 'NONE'),
    ('SALES_MANAGER', 'audit.read', 'NONE'),
    ('SALES_MANAGER', 'profile.read', 'OWN'),
    ('SALES_MANAGER', 'profile.update', 'OWN'),
    ('SALES_MANAGER', 'password.change', 'OWN'),
    ('SALES_EXECUTIVE', 'users.read', 'NONE'),
    ('SALES_EXECUTIVE', 'users.write', 'NONE'),
    ('SALES_EXECUTIVE', 'users.activate', 'NONE'),
    ('SALES_EXECUTIVE', 'roles.assign', 'NONE'),
    ('SALES_EXECUTIVE', 'teams.view', 'ALL'),
    ('SALES_EXECUTIVE', 'teams.manage', 'NONE'),
    ('SALES_EXECUTIVE', 'audit.read', 'NONE'),
    ('SALES_EXECUTIVE', 'profile.read', 'OWN'),
    ('SALES_EXECUTIVE', 'profile.update', 'OWN'),
    ('SALES_EXECUTIVE', 'password.change', 'OWN'),
    ('SERVICE_EXECUTIVE', 'users.read', 'NONE'),
    ('SERVICE_EXECUTIVE', 'users.write', 'NONE'),
    ('SERVICE_EXECUTIVE', 'users.activate', 'NONE'),
    ('SERVICE_EXECUTIVE', 'roles.assign', 'NONE'),
    ('SERVICE_EXECUTIVE', 'teams.view', 'ALL'),
    ('SERVICE_EXECUTIVE', 'teams.manage', 'NONE'),
    ('SERVICE_EXECUTIVE', 'audit.read', 'NONE'),
    ('SERVICE_EXECUTIVE', 'profile.read', 'OWN'),
    ('SERVICE_EXECUTIVE', 'profile.update', 'OWN'),
    ('SERVICE_EXECUTIVE', 'password.change', 'OWN')
) AS matrix(role_code, permission_code, scope)
JOIN roles r ON r.code = matrix.role_code
JOIN permissions p ON p.code = matrix.permission_code;
