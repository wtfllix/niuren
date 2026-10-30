-- V1-B: no bot users are seeded. Every new bot starts disabled.
ALTER TABLE categories ADD COLUMN is_enabled TINYINT NOT NULL DEFAULT 1;
CREATE TABLE niuren_bot_accounts (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT NOT NULL UNIQUE,
  default_category_id INT NULL,
  enabled TINYINT NOT NULL DEFAULT 0,
  retired_at DATETIME NULL,
  created_by BIGINT NOT NULL,
  created_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT,
  FOREIGN KEY (default_category_id) REFERENCES categories(id) ON DELETE SET NULL
) ENGINE=InnoDB;
CREATE TABLE niuren_bot_settings (
  id TINYINT PRIMARY KEY,
  pause_all TINYINT NOT NULL DEFAULT 1,
  pause_auto_publish TINYINT NOT NULL DEFAULT 1,
  default_review_required TINYINT NOT NULL DEFAULT 1,
  daily_publish_limit INT UNSIGNED NOT NULL DEFAULT 20,
  max_posts_per_bot_per_day INT UNSIGNED NOT NULL DEFAULT 5,
  version BIGINT UNSIGNED NOT NULL DEFAULT 1,
  updated_by BIGINT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;
INSERT INTO niuren_bot_settings (id) VALUES (1);
CREATE TABLE niuren_bot_drafts (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  bot_id BIGINT UNSIGNED NOT NULL,
  revision_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  status ENUM('draft','awaiting_review','approved','publishing','published','rejected','failed','paused','superseded') NOT NULL DEFAULT 'draft',
  created_by BIGINT NOT NULL,
  reviewed_by BIGINT NULL,
  last_error VARCHAR(200) NULL,
  created_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (bot_id) REFERENCES niuren_bot_accounts(id) ON DELETE RESTRICT,
  INDEX(bot_id,status)
) ENGINE=InnoDB;
CREATE TABLE niuren_bot_draft_revisions (
  revision_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  draft_id BIGINT UNSIGNED NOT NULL,
  title VARCHAR(200) NOT NULL,
  content MEDIUMTEXT NOT NULL,
  category_id INT NULL,
  body JSON NOT NULL,
  content_hash CHAR(64) CHARACTER SET ascii NOT NULL,
  status ENUM('draft','awaiting_review','approved','publishing','published','rejected','failed','paused','superseded') NOT NULL DEFAULT 'draft',
  superseded_at DATETIME NULL,
  safety_result JSON NULL,
  safety_hash CHAR(64) CHARACTER SET ascii NULL,
  policy_hash CHAR(64) CHARACTER SET ascii NULL,
  safety_checked_at DATETIME NULL,
  created_by BIGINT NOT NULL,
  created_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  FOREIGN KEY (draft_id) REFERENCES niuren_bot_drafts(id) ON DELETE RESTRICT,
  INDEX(draft_id,created_at)
) ENGINE=InnoDB;
CREATE TABLE niuren_bot_reviews (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  draft_id BIGINT UNSIGNED NOT NULL,
  revision_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  decision ENUM('approved','rejected') NOT NULL,
  reviewed_by BIGINT NOT NULL,
  remark VARCHAR(500) NULL,
  created_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  UNIQUE(revision_id),
  FOREIGN KEY (revision_id) REFERENCES niuren_bot_draft_revisions(revision_id) ON DELETE RESTRICT
) ENGINE=InnoDB;
CREATE TABLE niuren_bot_publications (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  bot_id BIGINT UNSIGNED NOT NULL,
  draft_id BIGINT UNSIGNED NOT NULL UNIQUE,
  revision_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
  post_id BIGINT NOT NULL UNIQUE,
  idempotency_key VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
  quota_day DATE NOT NULL,
  published_by BIGINT NOT NULL,
  published_at DATETIME NOT NULL,
  INDEX(quota_day,bot_id),
  FOREIGN KEY (revision_id) REFERENCES niuren_bot_draft_revisions(revision_id) ON DELETE RESTRICT
) ENGINE=InnoDB;
CREATE TABLE niuren_bot_media (
  bot_id BIGINT UNSIGNED NOT NULL,
  media_key VARCHAR(200) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  registered_by BIGINT NOT NULL,
  created_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY(bot_id,media_key),
  FOREIGN KEY(bot_id) REFERENCES niuren_bot_accounts(id) ON DELETE RESTRICT,
  FOREIGN KEY(media_key) REFERENCES niuren_media(media_key) ON DELETE RESTRICT
) ENGINE=InnoDB;
CREATE TABLE niuren_admin_audit_log (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  admin_id BIGINT NOT NULL,
  action VARCHAR(60) NOT NULL,
  bot_id BIGINT UNSIGNED NULL,
  draft_id BIGINT UNSIGNED NULL,
  revision_id CHAR(36) CHARACTER SET ascii NULL,
  detail JSON NULL,
  created_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  INDEX(bot_id,created_at),
  INDEX(draft_id,created_at)
) ENGINE=InnoDB;
