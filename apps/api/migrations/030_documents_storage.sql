ALTER TABLE documents DROP CONSTRAINT documents_extension;

ALTER TABLE documents ADD CONSTRAINT documents_extension CHECK (
  file_extension IN ('pdf', 'jpg', 'jpeg', 'png', 'webp', 'docx', 'xlsx')
);

ALTER TABLE documents DROP CONSTRAINT documents_mock_only;

ALTER TABLE documents ADD CONSTRAINT documents_storage_check CHECK (
  (
    storage_provider = 'MOCK'
    AND storage_status = 'MOCK_NOT_PERSISTED'
    AND storage_key IS NULL
  )
  OR (
    storage_provider IN ('R2', 'LOCAL', 'DATABASE')
    AND storage_status = 'STORED'
    AND storage_key IS NOT NULL
    AND length(btrim(storage_key)) > 0
  )
);

CREATE TABLE document_contents (
  document_id UUID PRIMARY KEY REFERENCES documents(id) ON DELETE CASCADE,
  content BYTEA NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

COMMENT ON TABLE document_contents IS 'Binary payload fallback when object or local file storage is unavailable (e.g. serverless runtime without R2).';
