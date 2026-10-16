\set ON_ERROR_STOP on
-- Required psql variable: cutoff (explicit ISO timestamp with timezone).
-- No INSERT/UPDATE/DDL/temp tables, including no wallet/ownership initialization.
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '120s';

SELECT current_database() AS database_name, transaction_timestamp() AS snapshot_at,
       :'cutoff'::timestamptz AS cutoff, 'event_rating/event_comment:20 per event; niuren_note:20 per account; shared-key-v1' AS reward_contract;

WITH rewards AS (SELECT * FROM companion_reward_ops.eligible_rewards(:'cutoff'::timestamptz)),
per_user AS (
  SELECT user_id, sum(amount)::bigint AS points FROM rewards WHERE NOT already_rewarded GROUP BY user_id
)
SELECT (SELECT count(DISTINCT user_id) FROM rewards) AS eligible_users,
       (SELECT count(*) FROM per_user) AS users_to_credit,
       (SELECT count(*) FROM rewards WHERE source = 'event_rating' AND NOT already_rewarded) AS rating_rewards,
       (SELECT count(*) FROM rewards WHERE source = 'event_comment' AND NOT already_rewarded) AS comment_rewards,
       (SELECT count(*) FROM rewards WHERE source = 'niuren_note' AND NOT already_rewarded) AS note_rewards,
       (SELECT coalesce(sum(points), 0) FROM per_user) AS total_points,
       (SELECT coalesce(max(points), 0) FROM per_user) AS max_points_per_user,
       (SELECT count(*) FROM companion_reward_ops.assess_candidates(:'cutoff'::timestamptz)
         WHERE qualification LIKE 'needs_review_%') AS unresolved_records,
       (SELECT count(*) FROM rewards WHERE already_rewarded) AS already_rewarded_keys,
       (SELECT count(*) FROM rewards WHERE already_rewarded
         AND (existing_amount <> amount OR existing_type <> 'earn')) AS conflicting_existing_rewards;

SELECT qualification, source, count(*) AS raw_records
FROM companion_reward_ops.assess_candidates(:'cutoff'::timestamptz)
GROUP BY qualification, source ORDER BY qualification, source;

-- Full review leads, including deleted IDs whose activity/authentication is unknown.
SELECT source_table, record_key, event_id, observed_user_id, user_id AS evidence_user_id,
       row_fingerprint, evidence_id, submitted_at, qualification
FROM companion_reward_ops.assess_candidates(:'cutoff'::timestamptz)
WHERE qualification LIKE 'needs_review_%'
ORDER BY source_table, record_key;

-- Per-user amounts and exact keys to review before ANY apply.
SELECT user_id, source, reference_id, event_id, amount, evidence_id,
       source_table, record_key, row_fingerprint, already_rewarded, existing_amount, existing_type
FROM companion_reward_ops.eligible_rewards(:'cutoff'::timestamptz)
ORDER BY user_id, source, reference_id;
COMMIT;
