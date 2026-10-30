-- API-driven n8n ingress. Additive only; 001-004 remain immutable.
CREATE TABLE niuren_bot_workflows (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  workflow_id VARCHAR(100) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
  bot_id BIGINT UNSIGNED NOT NULL,
  label VARCHAR(100) NOT NULL,
  secret_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
  secret_prefix VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  enabled TINYINT NOT NULL DEFAULT 1,
  revoked_at DATETIME(3) NULL,
  last_used_at DATETIME(3) NULL,
  created_by BIGINT NOT NULL,
  created_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY(bot_id) REFERENCES niuren_bot_accounts(id) ON DELETE RESTRICT,
  INDEX(bot_id,enabled)
) ENGINE=InnoDB;
CREATE TABLE niuren_bot_external_requests (
  workflow_id VARCHAR(100) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  external_id VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  request_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  draft_id BIGINT UNSIGNED NULL,
  request_count INT UNSIGNED NOT NULL DEFAULT 1,
  source_urls JSON NULL,
  source_ip VARCHAR(64) NULL,
  user_agent VARCHAR(255) NULL,
  created_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  last_requested_at DATETIME(3) NOT NULL,
  PRIMARY KEY(workflow_id,external_id),
  FOREIGN KEY(workflow_id) REFERENCES niuren_bot_workflows(workflow_id) ON DELETE RESTRICT,
  FOREIGN KEY(draft_id) REFERENCES niuren_bot_drafts(id) ON DELETE RESTRICT,
  INDEX(draft_id)
) ENGINE=InnoDB;
CREATE TABLE niuren_bot_request_nonces (
  workflow_id VARCHAR(100) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  nonce VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  seen_at DATETIME(3) NOT NULL,
  PRIMARY KEY(workflow_id,nonce),
  FOREIGN KEY(workflow_id) REFERENCES niuren_bot_workflows(workflow_id) ON DELETE CASCADE,
  INDEX(seen_at)
) ENGINE=InnoDB;
