CREATE TABLE saved_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  organization_id UUID,
  name VARCHAR(120) NOT NULL,
  template_id VARCHAR(64) NOT NULL,
  config JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT saved_reports_name_check CHECK (
    name = btrim(name)
    AND char_length(name) BETWEEN 1 AND 120
  ),
  CONSTRAINT saved_reports_template_check CHECK (
    template_id = btrim(template_id)
    AND char_length(template_id) BETWEEN 1 AND 64
  )
);

CREATE INDEX saved_reports_owner_idx ON saved_reports (owner_user_id, updated_at DESC);

COMMENT ON TABLE saved_reports IS 'Stores report builder configuration only. Data is re-queried when the report is opened.';
