-- Additive V1-A schema. MySQL DDL commits implicitly; runner records dirty before DDL.
CREATE TABLE IF NOT EXISTS niuren_post_versions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  post_id BIGINT NOT NULL,
  revision CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
  actor_kind ENUM('user','admin','bot_service') NOT NULL,
  actor_id VARCHAR(100) NOT NULL,
  content_hash CHAR(64) CHARACTER SET ascii NOT NULL,
  snapshot JSON NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX(post_id,id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS niuren_post_events (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  post_id BIGINT NOT NULL,
  revision CHAR(36) CHARACTER SET ascii NULL,
  actor_kind ENUM('user','admin','bot_service','moderation') NOT NULL,
  actor_id VARCHAR(100) NOT NULL,
  action VARCHAR(32) NOT NULL,
  detail JSON NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX(post_id,id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS niuren_post_requests (
  actor_kind VARCHAR(20) CHARACTER SET ascii NOT NULL,
  actor_id VARCHAR(100) CHARACTER SET ascii NOT NULL,
  request_key VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  request_hash CHAR(64) CHARACTER SET ascii NOT NULL,
  result JSON NULL,
  PRIMARY KEY(actor_kind,actor_id,request_key)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS niuren_media_owners (
  media_key VARCHAR(200) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  actor_kind ENUM('user','admin') NOT NULL,
  actor_id VARCHAR(100) CHARACTER SET ascii NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;
