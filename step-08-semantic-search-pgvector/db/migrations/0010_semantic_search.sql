-- Stage 8, migration 0010: search by meaning inside the system of record.
-- pgvector lives in the same Neon database as the sales tables, so passages and
-- embeddings are protected by the same row-level security as every business row.
-- No separate vector database, and no new way for one company to read another's
-- documents.

CREATE EXTENSION IF NOT EXISTS vector;

-- One row per document a company owns. org_id is part of the key so a document
-- id from one company can never collide with another company's document.
CREATE TABLE IF NOT EXISTS policy_documents (
  org_id TEXT NOT NULL,
  document_id TEXT NOT NULL,
  PRIMARY KEY (org_id, document_id)
);

-- One short rule per passage. line is the rule's line in its document, so an
-- answer can cite exactly where it came from. The vector must be 1024 numbers
-- to match bge-m3; a wrong length makes inserts fail, which is what we want.
CREATE TABLE IF NOT EXISTS policy_passages (
  org_id TEXT NOT NULL,
  document_id TEXT NOT NULL,
  line INTEGER NOT NULL CHECK (line > 0),
  content TEXT NOT NULL CHECK (length(content) > 0),
  embedding vector(1024) NOT NULL,
  PRIMARY KEY (org_id, document_id, line),
  FOREIGN KEY (org_id, document_id)
    REFERENCES policy_documents (org_id, document_id)
);

-- Add product descriptions for semantic product search. The Worker only reads
-- these; the local embed script writes description_embedding with the owner
-- connection string, never through an MCP tool.
ALTER TABLE products ADD COLUMN IF NOT EXISTS description TEXT;
ALTER TABLE products ADD COLUMN IF NOT EXISTS description_embedding vector(1024);

-- One plain sentence per sample product. This runs as the owner role (BYPASSRLS),
-- so forced RLS on products does not hide the rows from the migration itself.
UPDATE products
SET description = CASE product_name
  WHEN 'A4 Paper' THEN 'Smooth white A4 printer paper for everyday office documents and reports.'
  WHEN 'Clipboard' THEN 'A sturdy clipboard for holding papers while writing on the move.'
  WHEN 'Desk Lamp' THEN 'An adjustable desk lamp that gives focused light for reading and paperwork.'
  WHEN 'Label Printer' THEN 'A compact printer for making sticky labels for files, shelves and parcels.'
  WHEN 'Notebook' THEN 'A ruled notebook for taking notes in meetings and jotting down ideas.'
  WHEN 'Pen' THEN 'A reliable ballpoint pen for everyday writing and signing documents.'
  WHEN 'Stapler' THEN 'A desktop stapler for binding small stacks of paper together.'
  WHEN 'Storage Box' THEN 'A lidded storage box for organising and protecting supplies on shelves.'
  ELSE description
END
WHERE description IS NULL;

-- The new tables get the same guard as migration 0008. ENABLE handles ordinary
-- users; FORCE also covers the owner. The Worker connects as stockroom_connector
-- (NOBYPASSRLS), so a query with no company set sees no rows at all.
ALTER TABLE policy_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE policy_documents FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON policy_documents;
CREATE POLICY tenant_isolation ON policy_documents FOR ALL
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));

ALTER TABLE policy_passages ENABLE ROW LEVEL SECURITY;
ALTER TABLE policy_passages FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON policy_passages;
CREATE POLICY tenant_isolation ON policy_passages FOR ALL
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));

-- Least privilege: the running Worker can read and maintain documents, but it
-- cannot grant access or change the schema.
GRANT SELECT, INSERT, UPDATE, DELETE ON policy_documents, policy_passages TO stockroom_connector;
