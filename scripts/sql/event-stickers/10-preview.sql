-- Read-only preview for event sticker backfill.
-- Rule: same event, logged-in account, rating exists, and at least one approved comment.
-- Event sticker IDs must stay in sync with ACCOUNT_EVENT_STICKER_IDS in lib/account-honors.ts.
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
)
SELECT
  event_id,
  COUNT(*) AS eligible_accounts,
  COUNT(*) FILTER (
    WHERE EXISTS (
      SELECT 1 FROM user_honors honor
      WHERE honor.user_id = eligible.user_id AND honor.honor_id = eligible.event_id
    )
  ) AS already_owned,
  COUNT(*) FILTER (
    WHERE NOT EXISTS (
      SELECT 1 FROM user_honors honor
      WHERE honor.user_id = eligible.user_id AND honor.honor_id = eligible.event_id
    )
  ) AS new_grants
FROM eligible
GROUP BY event_id
ORDER BY event_id;
