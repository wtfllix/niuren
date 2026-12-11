-- Idempotent backfill for event stickers.
-- Run 10-preview.sql first. Re-running this file only inserts missing rows.
-- Rule: same event, logged-in account, rating exists, and at least one approved comment.
BEGIN;

-- Serialize with interaction writes and account merges, bans and deletion.
SELECT pg_advisory_xact_lock(731126, 11);

WITH sticker(event_id) AS (
  VALUES
    ('event_mtenmsde'),
    ('event_mtengzhh'),
    ('event_demo_001'),
    ('event_demo_002'),
    ('event_demo_004'),
    ('event_demo_003'),
    ('event_mteo65jr'),
    ('event_demo_006'),
    ('event_mtenvyxk'),
    ('event_mu9mfysp'),
    ('event_mu9zait8'),
    ('event_muep09ry'),
    ('event_mv6zhzlt'),
    ('event_mviv1syp'),
    ('event_mvfeyu5b'),
    ('event_mviacu7v'),
    ('event_mwbiex45'),
    ('event_mwfa4i7k'),
    ('event_mwfazm03'),
    ('event_mwfbao6c'),
    ('event_mwund6pf'),
    ('event_mxhtwm1l'),
    ('event_mxhu5sca'),
    ('event_mxhtgb92'),
    ('event_mxhtrcl7')
),
approved_comment AS (
  SELECT event_id, device_id_hash, MIN(COALESCE(reviewed_at, created_at)) AS first_approved_at
  FROM event_comments
  WHERE status = 'approved'
  GROUP BY event_id, device_id_hash
),
eligible AS (
  SELECT
    identity.user_id,
    sticker.event_id,
    GREATEST(rating.created_at, approved_comment.first_approved_at) AS unlocked_at
  FROM sticker
  JOIN event_ratings rating
    ON rating.event_id = sticker.event_id
  JOIN approved_comment
    ON approved_comment.event_id = rating.event_id
   AND approved_comment.device_id_hash = rating.device_id_hash
  JOIN interaction_identities identity
    ON identity.id = rating.device_id_hash
   AND identity.kind = 'account'
   AND identity.user_id IS NOT NULL
  JOIN auth_users account
    ON account.id = identity.user_id
   AND NOT account.banned
),
inserted AS (
  INSERT INTO user_honors (user_id, honor_id, unlocked_at, source, metadata)
  SELECT
    user_id,
    event_id,
    unlocked_at,
    'event_interaction_backfill',
    jsonb_build_object('eventId', event_id, 'backfill', true)
  FROM eligible
  ON CONFLICT (user_id, honor_id) DO NOTHING
  RETURNING 1
)
SELECT COUNT(*) AS granted_event_stickers FROM inserted;

COMMIT;
