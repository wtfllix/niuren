BEGIN;
-- Extend submission provenance only. Historical ownership is not backfilled.
ALTER TABLE interaction_reward_submissions
  DROP CONSTRAINT IF EXISTS interaction_reward_submissions_source_check;
ALTER TABLE interaction_reward_submissions
  ADD CONSTRAINT interaction_reward_submissions_source_check
  CHECK (source IN ('event_rating','event_comment','niuren_note'));
ALTER TABLE interaction_reward_submissions ALTER COLUMN event_id DROP NOT NULL;
ALTER TABLE interaction_reward_submissions
  DROP CONSTRAINT IF EXISTS interaction_reward_submissions_target_check;
ALTER TABLE interaction_reward_submissions
  ADD CONSTRAINT interaction_reward_submissions_target_check CHECK (
    (source='niuren_note' AND event_id IS NULL)
    OR (source IN ('event_rating','event_comment') AND event_id IS NOT NULL)
  );
-- No points, historical review evidence, or notifications are issued here.
COMMIT;
