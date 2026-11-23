ALTER TABLE complaints
  ADD COLUMN first_response_at TIMESTAMPTZ,
  ADD COLUMN first_resolved_at TIMESTAMPTZ,
  ADD COLUMN pause_seconds_at_resolution INTEGER;

UPDATE complaints c
SET first_response_at = (
  SELECT MIN(e.created_at) FROM complaint_events e
  WHERE e.complaint_id = c.id AND e.to_status = 'IN_PROGRESS'
)
WHERE c.first_response_at IS NULL;

UPDATE complaints c
SET first_resolved_at = (
  SELECT MIN(e.created_at) FROM complaint_events e
  WHERE e.complaint_id = c.id AND e.to_status = 'RESOLVED'
)
WHERE c.first_resolved_at IS NULL;

UPDATE complaints
SET pause_seconds_at_resolution = sla_paused_seconds
WHERE first_resolved_at IS NOT NULL AND pause_seconds_at_resolution IS NULL;

ALTER TABLE complaints
  ADD CONSTRAINT complaints_pause_at_resolution CHECK (
    pause_seconds_at_resolution IS NULL OR pause_seconds_at_resolution >= 0
  ),
  ADD CONSTRAINT complaints_resolution_pause CHECK (
    (first_resolved_at IS NULL AND pause_seconds_at_resolution IS NULL)
    OR (first_resolved_at IS NOT NULL AND pause_seconds_at_resolution IS NOT NULL)
  );

CREATE TABLE complaint_sla_notices (
  complaint_id UUID NOT NULL REFERENCES complaints(id) ON DELETE RESTRICT,
  kind VARCHAR(40) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (complaint_id, kind),
  CONSTRAINT complaint_sla_notices_kind CHECK (
    kind IN ('response_warning', 'response_breach', 'resolution_warning', 'resolution_breach')
  )
);

INSERT INTO notification_templates (kind, title, body) VALUES
  ('complaint.sla.response_warning', 'Response SLA due soon', '{{body}}'),
  ('complaint.sla.response_breach', 'Response SLA breached', '{{body}}'),
  ('complaint.sla.resolution_warning', 'Resolution SLA due soon', '{{body}}'),
  ('complaint.sla.resolution_breach', 'Resolution SLA breached', '{{body}}');
