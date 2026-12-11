CREATE TABLE IF NOT EXISTS paper_action_buckets (
  day TEXT NOT NULL,
  net_bucket TEXT NOT NULL,
  arxiv_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('upvote', 'save')),
  voter_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (day, net_bucket, arxiv_id, action, voter_hash)
);

CREATE INDEX IF NOT EXISTS idx_paper_action_buckets_lookup
  ON paper_action_buckets (day, net_bucket, arxiv_id, action);
