-- 弹幕热榜从按自然日归档切换为按直播场次归档。
-- 场次以监听器检测到的开播时间（TIMESTAMPTZ）为标识，跨零点的直播不会再被拆成两天。
-- danmu_hot_daily_counts 保留为历史数据，不再写入；所有聚合改为读取 danmu_hot_session_counts。
-- 过渡提示：若部署时正好有直播进行，该场已按日导入的部分会与新的场次快照重复计一次；
-- 建议在未开播时执行本迁移。
CREATE TABLE IF NOT EXISTS danmu_hot_session_counts (
  variant_id TEXT NOT NULL REFERENCES danmu_hot_variants(id) ON DELETE CASCADE,
  session_started_at TIMESTAMPTZ NOT NULL,
  message_count INTEGER NOT NULL CHECK (message_count >= 0),
  source_rank INTEGER NOT NULL CHECK (source_rank BETWEEN 1 AND 100),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (variant_id, session_started_at)
);

CREATE INDEX IF NOT EXISTS danmu_hot_session_started_count_idx
  ON danmu_hot_session_counts (session_started_at DESC, message_count DESC);

-- 一次性把历史按日计数回填为“伪场次”：每个上海自然日视为一场，键为当日零点。
-- ON CONFLICT DO NOTHING 保证迁移可重复执行，不会覆盖真实场次快照。
INSERT INTO danmu_hot_session_counts (variant_id, session_started_at, message_count, source_rank)
SELECT variant_id, (observed_date::text || ' 00:00:00+08')::timestamptz, message_count, source_rank
FROM danmu_hot_daily_counts
ON CONFLICT (variant_id, session_started_at) DO NOTHING;
