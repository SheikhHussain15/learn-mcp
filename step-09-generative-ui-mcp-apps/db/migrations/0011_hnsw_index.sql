-- Stage 8, migration 0011: an approximate nearest-neighbour index.
-- A sequential scan of a small passage table is fast and exact. HNSW trades a
-- little accuracy for speed once the table is large enough that a scan is slow.
-- Check with scripts/explain-search.mjs before assuming the planner will use it:
-- on a small table a sequential scan is the correct plan, not a bug.
CREATE INDEX IF NOT EXISTS policy_passages_embedding_hnsw
  ON policy_passages USING hnsw (embedding vector_cosine_ops);
