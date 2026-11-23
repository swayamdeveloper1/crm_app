CREATE SEQUENCE document_no_seq AS INTEGER START WITH 1 INCREMENT BY 1;

CREATE TABLE documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  document_no VARCHAR(20) NOT NULL UNIQUE,
  parent_type VARCHAR(20) NOT NULL,
  parent_id UUID NOT NULL,
  original_filename VARCHAR(200) NOT NULL,
  normalized_filename VARCHAR(200) NOT NULL,
  file_extension VARCHAR(8) NOT NULL,
  mime_type VARCHAR(120) NOT NULL,
  file_size INTEGER NOT NULL,
  storage_provider VARCHAR(20) NOT NULL,
  storage_status VARCHAR(40) NOT NULL,
  storage_key TEXT,
  uploaded_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  deleted_at TIMESTAMPTZ,
  CONSTRAINT documents_parent_type CHECK (parent_type IN ('ACCOUNT', 'CONTACT', 'PROJECT', 'OPPORTUNITY', 'QUOTATION', 'COMPLAINT')),
  CONSTRAINT documents_extension CHECK (file_extension IN ('pdf', 'jpg', 'jpeg', 'png', 'docx', 'xlsx')),
  CONSTRAINT documents_size CHECK (file_size > 0 AND file_size <= 20971520),
  CONSTRAINT documents_mock_only CHECK (
    storage_provider = 'MOCK'
    AND storage_status = 'MOCK_NOT_PERSISTED'
    AND storage_key IS NULL
  ),
  CONSTRAINT documents_filename CHECK (
    original_filename = btrim(original_filename)
    AND length(original_filename) BETWEEN 1 AND 200
    AND normalized_filename = btrim(normalized_filename)
    AND length(normalized_filename) BETWEEN 1 AND 200
  ),
  CONSTRAINT documents_deleted CHECK (deleted_at IS NULL OR deleted_at >= created_at)
);

CREATE INDEX documents_parent_idx ON documents (parent_type, parent_id) WHERE deleted_at IS NULL;
CREATE INDEX documents_uploaded_by_idx ON documents (uploaded_by);

COMMENT ON TABLE documents IS 'Document metadata only. File bytes are not stored. Mock rows are not persisted files.';
COMMENT ON CONSTRAINT documents_mock_only ON documents IS 'Current phase accepts MOCK_NOT_PERSISTED only. A later migration can allow a private R2 provider.';
