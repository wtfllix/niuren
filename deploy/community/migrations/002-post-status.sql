ALTER TABLE posts MODIFY COLUMN status TINYINT DEFAULT 2 COMMENT '笔记状态：0-发布（审核通过），1-草稿，2-待审核，3-审核拒绝';
