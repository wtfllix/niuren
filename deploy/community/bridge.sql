-- SPDX-License-Identifier: AGPL-3.0-or-later
SET NAMES utf8mb4;
USE xiaoshiliu;
-- Repair only the initial labels previously decoded through the MySQL client's latin1 default.
UPDATE categories SET name = '日常' WHERE category_title = 'daily' AND name = CONVERT(CAST(_utf8mb4'日常' AS BINARY) USING latin1);
UPDATE categories SET name = '游戏' WHERE category_title = 'gaming' AND name = CONVERT(CAST(_utf8mb4'游戏' AS BINARY) USING latin1);
UPDATE categories SET name = '直播' WHERE category_title = 'live' AND name = CONVERT(CAST(_utf8mb4'直播' AS BINARY) USING latin1);
INSERT INTO categories (name, category_title) VALUES ('日常', 'daily'), ('游戏', 'gaming'), ('直播', 'live')
ON DUPLICATE KEY UPDATE category_title=category_title;
CREATE TABLE IF NOT EXISTS niuren_accounts (
  main_id VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  user_id BIGINT UNIQUE NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS niuren_tickets (
  jti VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  expires_at TIMESTAMP NOT NULL,
  INDEX (expires_at)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS niuren_sessions (
  token_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  main_id VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  session_id VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  FOREIGN KEY (main_id) REFERENCES niuren_accounts(main_id) ON DELETE RESTRICT
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS niuren_profile_setup (
  user_id BIGINT PRIMARY KEY,
  completed_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS niuren_civility_ack (
  user_id BIGINT PRIMARY KEY,
  version INT UNSIGNED NOT NULL,
  acknowledged_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;
