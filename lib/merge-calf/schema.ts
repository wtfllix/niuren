// Keep in sync with deploy/check-merge-calf-schema.sql (verified by tests).
export const MERGE_CALF_SCHEMA_QUERY = `SELECT (
  EXISTS (SELECT 1 FROM site_data_migrations WHERE id = '043-merge-calf-score-integrity')
  AND (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = 'public'
    AND table_name = 'merge_calf_scores' AND is_nullable = 'NO'
    AND (column_name, data_type) IN (
      ('user_id','text'), ('profile','text'), ('rule_version','text'), ('score','integer'),
      ('highest_level','smallint'), ('frames','integer'), ('merges','ARRAY'), ('clear_gain','integer'),
      ('spent','integer'), ('seed','text'), ('plays','integer'),
      ('created_at','timestamp with time zone'), ('updated_at','timestamp with time zone')
    )) = 13
  AND EXISTS (SELECT 1 FROM pg_constraint c JOIN pg_class t ON t.oid = c.conrelid JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public' AND t.relname = 'merge_calf_scores' AND c.contype = 'p'
    AND pg_get_constraintdef(c.oid) = 'PRIMARY KEY (user_id, profile, rule_version)')
  AND EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'merge_calf_scores'
    AND indexname = 'merge_calf_scores_board_idx'
    AND indexdef LIKE '%(profile, rule_version, score DESC, updated_at, user_id)')
  AND EXISTS (SELECT 1 FROM pg_constraint c JOIN pg_class t ON t.oid = c.conrelid JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public' AND t.relname = 'merge_calf_scores' AND c.contype = 'c' AND c.convalidated
    AND pg_get_constraintdef(c.oid) LIKE '%score > 0%' AND pg_get_constraintdef(c.oid) LIKE '%score <= 1000000%')
  AND EXISTS (SELECT 1 FROM pg_constraint c JOIN pg_class t ON t.oid = c.conrelid JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public' AND t.relname = 'merge_calf_scores' AND c.contype = 'c' AND c.convalidated
    AND pg_get_constraintdef(c.oid) LIKE '%frames >= 0%' AND pg_get_constraintdef(c.oid) LIKE '%frames <= 1296000%')
  AND (SELECT COUNT(*) FROM pg_constraint c JOIN pg_class t ON t.oid = c.conrelid JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public' AND t.relname IN ('merge_calf_scores', 'merge_calf_score_submissions')
    AND c.contype = 'f' AND c.convalidated AND c.confdeltype = 'c'
    AND pg_get_constraintdef(c.oid) LIKE 'FOREIGN KEY (user_id) REFERENCES auth_users(id)%') = 2
  AND EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'merge_calf_score_submissions'
    AND indexname = 'merge_calf_submissions_account_time_idx' AND indexdef LIKE '%(user_id, created_at DESC)')
  AND (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = 'public'
    AND table_name = 'merge_calf_score_submissions' AND is_nullable = 'NO'
    AND (column_name, data_type) IN (('user_id','text'), ('run_id','uuid'), ('profile','text'),
      ('rule_version','text'), ('fingerprint','text'), ('result','jsonb'), ('created_at','timestamp with time zone'))) = 7
  AND EXISTS (SELECT 1 FROM pg_constraint c JOIN pg_class t ON t.oid = c.conrelid JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public' AND t.relname = 'merge_calf_score_submissions' AND c.contype = 'p'
    AND pg_get_constraintdef(c.oid) = 'PRIMARY KEY (user_id, run_id)')
)::text AS ready;
`;
