CREATE INDEX opportunities_created_at_idx ON opportunities (created_at);
CREATE INDEX enquiries_converted_at_idx ON enquiries (converted_at) WHERE converted_at IS NOT NULL;
CREATE INDEX tasks_completed_at_idx ON tasks (completed_at) WHERE status = 'COMPLETED';
