ALTER TABLE opportunities
  ADD COLUMN closed_at TIMESTAMPTZ,
  ADD COLUMN closure_note VARCHAR(500),
  ADD COLUMN competitor_name VARCHAR(150);

UPDATE opportunities o
SET closed_at = COALESCE(
  (
    SELECT MAX(e.created_at)
    FROM opportunity_stage_events e
    JOIN opportunity_stages s ON s.id = e.to_stage_id
    WHERE e.opportunity_id = o.id AND s.code IN ('WON', 'LOST')
  ),
  o.updated_at
)
WHERE o.status IN ('WON', 'LOST') AND o.closed_at IS NULL;

ALTER TABLE opportunities
  ADD CONSTRAINT opportunities_closed_stamp CHECK (
    (status = 'OPEN' AND closed_at IS NULL AND closure_note IS NULL AND competitor_name IS NULL)
    OR (status IN ('WON', 'LOST') AND closed_at IS NOT NULL AND (competitor_name IS NULL OR status = 'LOST'))
  ),
  ADD CONSTRAINT opportunities_closure_note_length CHECK (
    closure_note IS NULL OR char_length(closure_note) BETWEEN 8 AND 500
  ),
  ADD CONSTRAINT opportunities_competitor_name_length CHECK (
    competitor_name IS NULL OR char_length(competitor_name) BETWEEN 2 AND 150
  );

CREATE INDEX opportunities_closed_at_idx ON opportunities (closed_at) WHERE status IN ('WON', 'LOST');

INSERT INTO notification_templates (kind, title, body) VALUES
  ('opportunity.handoff', 'Opportunity handed to delivery', '{{body}}');
