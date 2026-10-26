-- SPDX-License-Identifier: AGPL-3.0-or-later
USE xiaoshiliu;
CREATE TABLE IF NOT EXISTS niuren_media (
  media_key VARCHAR(200) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  byte_size BIGINT UNSIGNED NOT NULL,
  sha256 CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  content_type VARCHAR(128) NOT NULL,
  storage_provider ENUM('local', 'oss') NOT NULL DEFAULT 'local',
  oss_bucket VARCHAR(128) NULL,
  oss_region VARCHAR(64) NULL,
  oss_key VARCHAR(512) NULL,
  oss_verified_at DATETIME NULL,
  retired_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX(storage_provider)
) ENGINE=InnoDB;
