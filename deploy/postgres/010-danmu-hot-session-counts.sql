-- 弹幕热榜从按自然日归档切换为按直播场次归档。
-- 场次以监听器检测到的开播时间（TIMESTAMPTZ）为标识，跨零点的直播不会再被拆成两天。
-- danmu_hot_daily_counts 保留为历史数据，不再写入；所有聚合改为读取 danmu_hot_session_counts。
-- 旧日榜回填记录带有标记；真实场次首次写入时会删除与该场起止日期重叠的伪场次，
-- 避免迁移时正在进行（包括跨零点）的直播被重复累计。
CREATE TABLE IF NOT EXISTS danmu_hot_session_counts (
  variant_id TEXT NOT NULL REFERENCES danmu_hot_variants(id) ON DELETE CASCADE,
  session_started_at TIMESTAMPTZ NOT NULL,
  message_count INTEGER NOT NULL CHECK (message_count >= 0),
  source_rank INTEGER NOT NULL CHECK (source_rank BETWEEN 1 AND 100),
  is_legacy_daily BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (variant_id, session_started_at)
);

-- 兼容已经执行过早期 010 的环境；发布脚本会通过该列判断是否需要补跑迁移。
ALTER TABLE danmu_hot_session_counts
  ADD COLUMN IF NOT EXISTS is_legacy_daily BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS danmu_hot_session_started_count_idx
  ON danmu_hot_session_counts (session_started_at DESC, message_count DESC);

-- 一次性把历史按日计数回填为“伪场次”：每个上海自然日视为一场，键为当日零点。
-- ON CONFLICT DO NOTHING 保证迁移可重复执行，不会覆盖真实场次快照。
UPDATE danmu_hot_session_counts AS session
SET is_legacy_daily = TRUE
FROM danmu_hot_daily_counts AS daily
WHERE session.variant_id = daily.variant_id
  AND session.session_started_at = (daily.observed_date::text || ' 00:00:00+08')::timestamptz;

INSERT INTO danmu_hot_session_counts (variant_id, session_started_at, message_count, source_rank, is_legacy_daily)
SELECT variant_id, (observed_date::text || ' 00:00:00+08')::timestamptz, message_count, source_rank, TRUE
FROM danmu_hot_daily_counts
ON CONFLICT (variant_id, session_started_at) DO NOTHING;
