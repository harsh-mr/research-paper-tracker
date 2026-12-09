-- Per-network guard against vote inflation: the client id is browser-supplied
-- and can be rotated freely, so each action also records a salted hash of the
-- caller's IP. /api/votes caps how many distinct client ids from one IP hash
-- can upvote or save the same paper.
ALTER TABLE paper_actions ADD COLUMN ip_hash TEXT;

CREATE INDEX IF NOT EXISTS idx_paper_actions_ip_guard
  ON paper_actions (arxiv_id, action, ip_hash);
