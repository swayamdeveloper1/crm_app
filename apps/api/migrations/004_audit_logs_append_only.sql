-- The application connects as the table owner, so revoking UPDATE and DELETE
-- does not stop it. These triggers reject the statement for every role,
-- including the owner, unless a superuser explicitly disables triggers.
CREATE OR REPLACE FUNCTION reject_audit_log_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs cannot be updated or deleted'
    USING ERRCODE = '42501';
END;
$$;

DROP TRIGGER IF EXISTS audit_logs_reject_update_delete ON audit_logs;
CREATE TRIGGER audit_logs_reject_update_delete
  BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION reject_audit_log_mutation();

DROP TRIGGER IF EXISTS audit_logs_reject_truncate ON audit_logs;
CREATE TRIGGER audit_logs_reject_truncate
  BEFORE TRUNCATE ON audit_logs
  FOR EACH STATEMENT
  EXECUTE FUNCTION reject_audit_log_mutation();

REVOKE UPDATE, DELETE, TRUNCATE ON TABLE audit_logs FROM PUBLIC;
