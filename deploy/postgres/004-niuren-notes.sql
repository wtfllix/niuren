CREATE TABLE IF NOT EXISTS niuren_notes (
  id BIGSERIAL PRIMARY KEY,
  device_id_hash TEXT NOT NULL CHECK (length(device_id_hash) = 64),
  nickname TEXT NOT NULL DEFAULT '一位小牛崽'
    CONSTRAINT niuren_notes_nickname_valid CHECK (
      nickname = BTRIM(nickname)
      AND char_length(nickname) BETWEEN 1 AND 16
    ),
  content TEXT NOT NULL CHECK (
    content = BTRIM(content)
    AND char_length(content) BETWEEN 2 AND 300
  ),
  status TEXT NOT NULL DEFAULT 'pending'
    CONSTRAINT niuren_notes_status_valid CHECK (status IN ('pending', 'approved', 'rejected')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reviewed_at TIMESTAMPTZ,
  reviewed_by TEXT
);

ALTER TABLE niuren_notes
  ADD COLUMN IF NOT EXISTS nickname TEXT NOT NULL DEFAULT '一位小牛崽';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'niuren_notes_nickname_valid'
      AND conrelid = 'niuren_notes'::regclass
  ) THEN
    ALTER TABLE niuren_notes
      ADD CONSTRAINT niuren_notes_nickname_valid CHECK (
        nickname = BTRIM(nickname)
        AND char_length(nickname) BETWEEN 1 AND 16
      );
  END IF;
END $$;

ALTER TABLE niuren_notes
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'approved';
ALTER TABLE niuren_notes
  ALTER COLUMN status SET DEFAULT 'pending';
ALTER TABLE niuren_notes
  ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;
ALTER TABLE niuren_notes
  ADD COLUMN IF NOT EXISTS reviewed_by TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'niuren_notes_status_valid'
      AND conrelid = 'niuren_notes'::regclass
  ) THEN
    ALTER TABLE niuren_notes
      ADD CONSTRAINT niuren_notes_status_valid
      CHECK (status IN ('pending', 'approved', 'rejected'));
  END IF;
END $$;

UPDATE niuren_notes
SET reviewed_at = COALESCE(reviewed_at, created_at),
    reviewed_by = COALESCE(reviewed_by, 'migration')
WHERE status = 'approved' AND reviewed_at IS NULL;

CREATE INDEX IF NOT EXISTS niuren_notes_created_idx
  ON niuren_notes (created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS niuren_notes_public_idx
  ON niuren_notes (created_at DESC, id DESC)
  WHERE status = 'approved';

CREATE INDEX IF NOT EXISTS niuren_notes_review_idx
  ON niuren_notes (status, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS niuren_notes_device_created_idx
  ON niuren_notes (device_id_hash, created_at DESC);

WITH initial_notes (seed_key, nickname, content, status, created_at) AS (
  VALUES
    ('initial-1', '慢慢来就好', E'慢慢来，一直做自己喜欢的事就好。\n我们都在。', 'approved', '2026-08-15T07:12:00.000Z'::TIMESTAMPTZ),
    ('initial-2', '小牛崽007', '祝直播间越来越热闹，也祝牛人每天都有好心情 🐮', 'approved', '2026-08-16T09:28:00.000Z'),
    ('initial-3', '路过的策划', '建议偶尔做一期小牛崽投稿回顾，感觉会很有节目效果。', 'approved', '2026-08-17T05:50:00.000Z'),
    ('initial-4', '今天也在看', '感谢你带来的快乐，心情不好的时候看看直播，总能笑出来。', 'approved', '2026-08-18T08:06:00.000Z'),
    ('initial-5', '点歌未遂', '昂玻璃波波！下次什么时候再唱歌？', 'approved', '2026-08-19T06:22:00.000Z'),
    ('initial-6', '早点睡觉协会', '节目效果很重要，身体也一样重要。少熬一点夜，多吃一点饭，小牛崽们还等着看你播很久很久。', 'pending', '2026-08-20T08:45:00.000Z'),
    ('initial-7', '玻璃波波', E'牛人出事了！\n（好事）', 'pending', '2026-08-21T01:18:00.000Z'),
    ('initial-8', '老小牛崽', '第一次看你直播是在去年夏天，不知不觉已经追了这么久。', 'pending', '2026-08-22T02:52:00.000Z'),
    ('initial-9', '蹲在直播间门口', '希望以后还能看到更多有意思的节目企划，继续整活！', 'pending', '2026-08-23T03:36:00.000Z'),
    ('initial-10', '直播间后排', '牛人，今天直播也辛苦啦，记得早点休息！', 'pending', '2026-08-23T12:10:00.000Z')
)
INSERT INTO niuren_notes (
  device_id_hash,
  nickname,
  content,
  status,
  created_at,
  reviewed_at,
  reviewed_by
)
SELECT
  MD5(seed_key) || MD5(seed_key || ':device'),
  nickname,
  content,
  status,
  created_at,
  CASE WHEN status = 'approved' THEN created_at ELSE NULL END,
  CASE WHEN status = 'approved' THEN 'system-initial' ELSE NULL END
FROM initial_notes
WHERE NOT EXISTS (SELECT 1 FROM niuren_notes)
ORDER BY created_at ASC;

-- Existing installations may already have all ten initial notes marked as approved.
-- Move only the untouched five fixtures into moderation; once an administrator
-- reviews one, reviewed_by changes and rerunning this migration will not reset it.
WITH review_fixtures (nickname, content) AS (
  VALUES
    ('早点睡觉协会', '节目效果很重要，身体也一样重要。少熬一点夜，多吃一点饭，小牛崽们还等着看你播很久很久。'),
    ('玻璃波波', E'牛人出事了！\n（好事）'),
    ('老小牛崽', '第一次看你直播是在去年夏天，不知不觉已经追了这么久。'),
    ('蹲在直播间门口', '希望以后还能看到更多有意思的节目企划，继续整活！'),
    ('直播间后排', '牛人，今天直播也辛苦啦，记得早点休息！')
)
UPDATE niuren_notes AS note
SET status = 'pending',
    reviewed_at = NULL,
    reviewed_by = NULL
FROM review_fixtures AS fixture
WHERE note.nickname = fixture.nickname
  AND note.content = fixture.content
  AND note.status = 'approved'
  AND note.reviewed_by IN ('system-initial', 'migration');
