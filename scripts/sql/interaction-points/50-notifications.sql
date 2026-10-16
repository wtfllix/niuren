\set ON_ERROR_STOP on
-- After reviewed 30-apply.sql and 40-reconcile.sql. Never grants points.
BEGIN;
SELECT set_config('companion_reward_ops.notice_run_id', :'run_id'::uuid::text, true);
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM companion_reward_ops.backfill_runs
    WHERE run_id=current_setting('companion_reward_ops.notice_run_id')::uuid AND completed_at IS NOT NULL) THEN
    RAISE EXCEPTION 'Completed backfill run required';
  END IF;
END $$;

-- The actual ledger, immutable batch snapshot and completed run must agree.
INSERT INTO point_reward_notifications(user_id,backfill_run_id,amount)
SELECT a.user_id,a.run_id,a.inserted_points
FROM companion_reward_ops.wallet_audit a
JOIN companion_reward_ops.backfill_runs r ON r.run_id=a.run_id AND r.completed_at IS NOT NULL
JOIN auth_users u ON u.id=a.user_id
JOIN LATERAL (
  SELECT COALESCE(SUM(l.amount),0) AS points,count(*) AS entries
  FROM companion_points_ledger l WHERE l.id=ANY(a.ledger_ids) AND l.user_id=a.user_id
    AND l.type='earn' AND l.source IN ('event_rating','event_comment','niuren_note')
    AND l.metadata->>'backfill_run_id'=a.run_id::text
) actual ON actual.points=a.inserted_points AND actual.entries=a.inserted_rewards
WHERE a.run_id=current_setting('companion_reward_ops.notice_run_id')::uuid
  AND a.inserted_points>0
ON CONFLICT (user_id,backfill_run_id) DO NOTHING
RETURNING id,user_id,amount;
COMMIT;
