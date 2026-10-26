-- SPDX-License-Identifier: AGPL-3.0-or-later
USE xiaoshiliu;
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
