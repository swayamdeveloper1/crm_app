CREATE TABLE notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  kind VARCHAR(40) NOT NULL,
  title VARCHAR(200) NOT NULL,
  body TEXT NOT NULL,
  entity_type VARCHAR(40),
  entity_id UUID,
  dedupe_key TEXT,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT notifications_dedupe UNIQUE (dedupe_key)
);

CREATE INDEX notifications_user_id_idx ON notifications (user_id, created_at DESC);
CREATE INDEX notifications_unread_idx ON notifications (user_id) WHERE read_at IS NULL;

INSERT INTO permissions (code, module, action, description) VALUES
  ('notifications.read', 'notifications', 'read', 'View the signed-in user notifications');

INSERT INTO role_permissions (role_id, permission_id, scope)
SELECT r.id, p.id, 'OWN'
FROM roles r
JOIN permissions p ON p.code = 'notifications.read'
WHERE r.code IN ('ADMIN', 'SALES_MANAGER', 'SALES_EXECUTIVE', 'SERVICE_EXECUTIVE');
