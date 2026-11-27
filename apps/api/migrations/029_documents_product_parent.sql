ALTER TABLE documents DROP CONSTRAINT documents_parent_type;

ALTER TABLE documents ADD CONSTRAINT documents_parent_type CHECK (
  parent_type IN ('ACCOUNT', 'CONTACT', 'PROJECT', 'OPPORTUNITY', 'QUOTATION', 'COMPLAINT', 'PRODUCT')
);

COMMENT ON CONSTRAINT documents_parent_type ON documents IS 'Parent records that may hold document metadata, including product catalogue attachments.';
