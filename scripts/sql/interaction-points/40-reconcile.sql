\set ON_ERROR_STOP on
-- Required: run_id. READ ONLY; compare the batch's locked before/after snapshots,
-- not today's wallet minus an old preview (which includes other earns/spends).
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '120s';

SELECT * FROM companion_reward_ops.backfill_runs WHERE run_id = :'run_id'::uuid;

WITH ledger AS (
  SELECT count(*) AS rows, coalesce(sum(amount), 0) AS points
  FROM public.companion_points_ledger WHERE metadata->>'backfill_run_id' = (:'run_id'::uuid)::text
), wallet AS (
  SELECT coalesce(sum(inserted_rewards), 0) AS rows, coalesce(sum(inserted_points), 0) AS points,
         coalesce(sum(available_after - available_before), 0) AS available_delta,
         coalesce(sum(lifetime_after - lifetime_before), 0) AS lifetime_delta
  FROM companion_reward_ops.wallet_audit WHERE run_id = :'run_id'::uuid
)
SELECT r.run_id, r.completed_at,
       l.rows AS ledger_rows, r.inserted_rewards AS run_rows, w.rows AS audited_rows,
       l.points AS ledger_points, r.inserted_points AS run_points, w.points AS audited_points,
       w.available_delta, w.lifetime_delta,
       r.completed_at IS NOT NULL AND l.rows = r.inserted_rewards AND l.rows = w.rows
         AND l.points = r.inserted_points AND l.points = w.points
         AND l.points = w.available_delta AND l.points = w.lifetime_delta AS batch_matches
FROM companion_reward_ops.backfill_runs r CROSS JOIN ledger l CROSS JOIN wallet w
WHERE r.run_id = :'run_id'::uuid;

-- Must return ZERO rows. FULL JOIN also catches orphan/missing wallet audits.
WITH ledger AS (
  SELECT user_id, count(*) AS rows, sum(amount) AS points, array_agg(id ORDER BY id) AS ids
  FROM public.companion_points_ledger WHERE metadata->>'backfill_run_id' = (:'run_id'::uuid)::text GROUP BY user_id
), audit AS (
  SELECT * FROM companion_reward_ops.wallet_audit WHERE run_id = :'run_id'::uuid
)
SELECT coalesce(a.user_id, l.user_id) AS user_id, l.rows AS ledger_rows, l.points AS ledger_points,
       a.inserted_rewards, a.inserted_points,
       a.available_after - a.available_before AS available_delta,
       a.lifetime_after - a.lifetime_before AS lifetime_delta
FROM audit a FULL JOIN ledger l USING (user_id)
WHERE coalesce(l.rows, 0) IS DISTINCT FROM a.inserted_rewards
   OR coalesce(l.points, 0) IS DISTINCT FROM a.inserted_points
   OR coalesce(l.points, 0) IS DISTINCT FROM a.available_after - a.available_before
   OR coalesce(l.points, 0) IS DISTINCT FROM a.lifetime_after - a.lifetime_before
   OR coalesce(l.ids, ARRAY[]::bigint[]) IS DISTINCT FROM a.ledger_ids;

-- Must return ZERO rows: contract and running balance_after for every new entry.
WITH entries AS (
  SELECT l.*, a.available_before,
         a.available_before + sum(l.amount) OVER (PARTITION BY l.user_id ORDER BY l.id) AS expected_balance_after
  FROM public.companion_points_ledger l
  LEFT JOIN companion_reward_ops.wallet_audit a ON a.run_id = :'run_id'::uuid AND a.user_id = l.user_id
  WHERE l.metadata->>'backfill_run_id' = (:'run_id'::uuid)::text
)
SELECT id, user_id, source, reference_id, amount, type, balance_after, expected_balance_after
FROM entries
WHERE type <> 'earn' OR source NOT IN ('event_rating', 'event_comment', 'niuren_note') OR amount <> 20
   OR reference_id IS DISTINCT FROM CASE WHEN source='niuren_note' THEN 'first' ELSE 'event:' || (metadata->>'activity_id') END
   OR (source='niuren_note' AND metadata->>'target_id' IS DISTINCT FROM 'first')
   OR metadata->>'issuance_mode' IS DISTINCT FROM 'backfill'
   OR balance_after IS DISTINCT FROM expected_balance_after;

-- Informational only. Later heartbeats/purchases legitimately change current values.
SELECT a.user_id, a.available_after AS batch_available_after, s.available_points AS current_available,
       a.lifetime_after AS batch_lifetime_after, s.lifetime_earned_points AS current_lifetime,
       s.user_id IS NULL AS wallet_or_account_removed
FROM companion_reward_ops.wallet_audit a LEFT JOIN public.user_companion_stats s ON s.user_id = a.user_id
WHERE a.run_id = :'run_id'::uuid ORDER BY a.user_id;
COMMIT;
