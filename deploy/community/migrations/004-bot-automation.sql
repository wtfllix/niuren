-- V1-C simplified: one fixed-template schedule and one result row per bot run.
-- No queue, worker lease, attempt history or heartbeat tables.
ALTER TABLE niuren_bot_accounts
  ADD COLUMN automation_enabled TINYINT NOT NULL DEFAULT 0,
  ADD COLUMN run_order INT NOT NULL DEFAULT 0,
  ADD COLUMN interval_minutes INT UNSIGNED NOT NULL DEFAULT 1440,
  ADD COLUMN next_run_at DATETIME(3) NULL,
  ADD COLUMN automation_template JSON NULL,
  ADD COLUMN last_run_at DATETIME(3) NULL,
  ADD COLUMN last_error VARCHAR(500) NULL,
  ADD INDEX idx_bot_automation_due (automation_enabled,next_run_at,run_order,id);
CREATE TABLE niuren_bot_runs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  bot_id BIGINT UNSIGNED NOT NULL,
  scheduled_for DATETIME(3) NOT NULL,
  state ENUM('succeeded','failed') NOT NULL,
  draft_id BIGINT UNSIGNED NULL,
  error_code VARCHAR(60) NULL,
  error_message VARCHAR(500) NULL,
  started_at DATETIME(3) NOT NULL,
  finished_at DATETIME(3) NOT NULL,
  UNIQUE(bot_id,scheduled_for),
  INDEX(bot_id,id),
  FOREIGN KEY(bot_id) REFERENCES niuren_bot_accounts(id) ON DELETE RESTRICT,
  FOREIGN KEY(draft_id) REFERENCES niuren_bot_drafts(id) ON DELETE RESTRICT
) ENGINE=InnoDB;
