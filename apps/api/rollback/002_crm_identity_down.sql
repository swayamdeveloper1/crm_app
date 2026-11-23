-- Manual local rollback for 002_crm_identity.sql.
-- Keeps both the starter rows and any UUID rows. Does not delete data.
-- Run only against the local development database, and only while no later migration exists.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'starter_users'
  ) THEN
    RAISE EXCEPTION 'starter_users is missing. There is nothing to restore';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'id' AND udt_name = 'uuid'
  ) THEN
    RAISE EXCEPTION 'users is not the UUID identity table. Refusing to roll back';
  END IF;

  IF EXISTS (
    SELECT 1 FROM schema_migrations WHERE id > '002_crm_identity.sql'
  ) THEN
    RAISE EXCEPTION 'A later migration is applied. Refusing to roll back 002';
  END IF;
END $$;

ALTER TABLE users RENAME CONSTRAINT users_pkey TO crm_identity_users_pkey;
ALTER TABLE users RENAME CONSTRAINT users_email_key TO crm_identity_users_email_key;
ALTER TABLE users RENAME CONSTRAINT users_login_name_key TO crm_identity_users_login_name_key;
ALTER TABLE users RENAME CONSTRAINT users_team_id_fkey TO crm_identity_users_team_id_fkey;
ALTER TABLE users RENAME CONSTRAINT users_manager_user_id_fkey TO crm_identity_users_manager_user_id_fkey;
ALTER TABLE roles RENAME CONSTRAINT roles_pkey TO crm_identity_roles_pkey;
ALTER TABLE roles RENAME CONSTRAINT roles_code_key TO crm_identity_roles_code_key;
ALTER TABLE roles RENAME CONSTRAINT roles_code_allowed TO crm_identity_roles_code_allowed;
ALTER TABLE permissions RENAME CONSTRAINT permissions_pkey TO crm_identity_permissions_pkey;
ALTER TABLE permissions RENAME CONSTRAINT permissions_code_key TO crm_identity_permissions_code_key;
ALTER TABLE teams RENAME CONSTRAINT teams_pkey TO crm_identity_teams_pkey;
ALTER TABLE teams RENAME CONSTRAINT teams_name_key TO crm_identity_teams_name_key;
ALTER TABLE teams RENAME CONSTRAINT teams_manager_user_id_fkey TO crm_identity_teams_manager_user_id_fkey;
ALTER TABLE user_roles RENAME CONSTRAINT user_roles_pkey TO crm_identity_user_roles_pkey;
ALTER TABLE user_roles RENAME CONSTRAINT user_roles_user_id_fkey TO crm_identity_user_roles_user_id_fkey;
ALTER TABLE user_roles RENAME CONSTRAINT user_roles_role_id_fkey TO crm_identity_user_roles_role_id_fkey;
ALTER TABLE role_permissions RENAME CONSTRAINT role_permissions_pkey TO crm_identity_role_permissions_pkey;
ALTER TABLE role_permissions RENAME CONSTRAINT role_permissions_role_id_permission_id_scope_key TO crm_identity_role_permissions_scope_key;
ALTER TABLE role_permissions RENAME CONSTRAINT role_permissions_role_id_fkey TO crm_identity_role_permissions_role_id_fkey;
ALTER TABLE role_permissions RENAME CONSTRAINT role_permissions_permission_id_fkey TO crm_identity_role_permissions_permission_id_fkey;
ALTER TABLE role_permissions RENAME CONSTRAINT role_permissions_scope_allowed TO crm_identity_role_permissions_scope_allowed;
ALTER TABLE team_members RENAME CONSTRAINT team_members_pkey TO crm_identity_team_members_pkey;
ALTER TABLE team_members RENAME CONSTRAINT team_members_user_id_key TO crm_identity_team_members_user_id_key;
ALTER TABLE team_members RENAME CONSTRAINT team_members_team_id_fkey TO crm_identity_team_members_team_id_fkey;
ALTER TABLE team_members RENAME CONSTRAINT team_members_user_id_fkey TO crm_identity_team_members_user_id_fkey;
ALTER TABLE audit_logs RENAME CONSTRAINT audit_logs_pkey TO crm_identity_audit_logs_pkey;
ALTER TABLE audit_logs RENAME CONSTRAINT audit_logs_actor_user_id_fkey TO crm_identity_audit_logs_actor_user_id_fkey;

ALTER INDEX users_team_id_idx RENAME TO crm_identity_users_team_id_idx;
ALTER INDEX users_manager_user_id_idx RENAME TO crm_identity_users_manager_user_id_idx;
ALTER INDEX users_is_active_idx RENAME TO crm_identity_users_is_active_idx;
ALTER INDEX teams_manager_user_id_idx RENAME TO crm_identity_teams_manager_user_id_idx;
ALTER INDEX role_permissions_role_id_idx RENAME TO crm_identity_role_permissions_role_id_idx;
ALTER INDEX audit_logs_actor_user_id_idx RENAME TO crm_identity_audit_logs_actor_user_id_idx;
ALTER INDEX audit_logs_created_at_idx RENAME TO crm_identity_audit_logs_created_at_idx;
ALTER INDEX audit_logs_entity_idx RENAME TO crm_identity_audit_logs_entity_idx;

ALTER TABLE audit_logs RENAME TO crm_identity_audit_logs;
ALTER TABLE team_members RENAME TO crm_identity_team_members;
ALTER TABLE role_permissions RENAME TO crm_identity_role_permissions;
ALTER TABLE user_roles RENAME TO crm_identity_user_roles;
ALTER TABLE teams RENAME TO crm_identity_teams;
ALTER TABLE users RENAME TO crm_identity_users;
ALTER TABLE permissions RENAME TO crm_identity_permissions;
ALTER TABLE roles RENAME TO crm_identity_roles;

ALTER TABLE starter_user_roles RENAME CONSTRAINT starter_user_roles_pkey TO user_roles_pkey;
ALTER TABLE starter_user_roles RENAME CONSTRAINT starter_user_roles_user_id_fkey TO user_roles_user_id_fkey;
ALTER TABLE starter_user_roles RENAME CONSTRAINT starter_user_roles_role_id_fkey TO user_roles_role_id_fkey;
ALTER TABLE starter_role_permissions RENAME CONSTRAINT starter_role_permissions_pkey TO role_permissions_pkey;
ALTER TABLE starter_role_permissions RENAME CONSTRAINT starter_role_permissions_role_id_fkey TO role_permissions_role_id_fkey;
ALTER TABLE starter_role_permissions RENAME CONSTRAINT starter_role_permissions_permission_id_fkey TO role_permissions_permission_id_fkey;
ALTER TABLE starter_users RENAME CONSTRAINT starter_users_pkey TO users_pkey;
ALTER TABLE starter_users RENAME CONSTRAINT starter_users_email_key TO users_email_key;
ALTER TABLE starter_roles RENAME CONSTRAINT starter_roles_pkey TO roles_pkey;
ALTER TABLE starter_roles RENAME CONSTRAINT starter_roles_name_key TO roles_name_key;
ALTER TABLE starter_permissions RENAME CONSTRAINT starter_permissions_pkey TO permissions_pkey;
ALTER TABLE starter_permissions RENAME CONSTRAINT starter_permissions_slug_key TO permissions_slug_key;

ALTER TABLE starter_user_roles RENAME TO user_roles;
ALTER TABLE starter_role_permissions RENAME TO role_permissions;
ALTER TABLE starter_users RENAME TO users;
ALTER TABLE starter_roles RENAME TO roles;
ALTER TABLE starter_permissions RENAME TO permissions;

ALTER SEQUENCE starter_users_id_seq RENAME TO users_id_seq;
ALTER SEQUENCE starter_roles_id_seq RENAME TO roles_id_seq;
ALTER SEQUENCE starter_permissions_id_seq RENAME TO permissions_id_seq;

DELETE FROM schema_migrations WHERE id = '002_crm_identity.sql';
