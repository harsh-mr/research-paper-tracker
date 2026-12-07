CREATE TABLE IF NOT EXISTS paper_engagement (
  arxiv_id TEXT PRIMARY KEY,
  upvotes INTEGER NOT NULL DEFAULT 0,
  saves INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS paper_actions (
  arxiv_id TEXT NOT NULL,
  client_hash TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('upvote', 'save')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (arxiv_id, client_hash, action)
);

CREATE INDEX IF NOT EXISTS idx_paper_actions_arxiv_action
  ON paper_actions (arxiv_id, action);
