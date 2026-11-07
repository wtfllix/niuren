-- Manual approval is explicit and bound to the exact content/media evidence.
ALTER TABLE niuren_bot_reviews
  ADD COLUMN manual_override TINYINT NOT NULL DEFAULT 0,
  ADD COLUMN evidence_hash CHAR(64) CHARACTER SET ascii NULL,
  ADD COLUMN policy_hash CHAR(64) CHARACTER SET ascii NULL;
