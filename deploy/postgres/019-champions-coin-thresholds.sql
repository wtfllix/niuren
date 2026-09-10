UPDATE user_event_scores
SET coin_tier = CASE
  WHEN coin_tier = 'none' AND total_score = 0 THEN 'none'
  WHEN total_score >= 27 THEN 'diamond'
  WHEN total_score >= 18 THEN 'gold'
  WHEN total_score >= 10 THEN 'silver'
  ELSE 'bronze'
END,
last_calculated_at = NOW()
WHERE coin_tier IS DISTINCT FROM CASE
  WHEN coin_tier = 'none' AND total_score = 0 THEN 'none'
  WHEN total_score >= 27 THEN 'diamond'
  WHEN total_score >= 18 THEN 'gold'
  WHEN total_score >= 10 THEN 'silver'
  ELSE 'bronze'
END;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'user_event_scores_coin_threshold_check'
      AND conrelid = 'user_event_scores'::regclass
  ) THEN
    ALTER TABLE user_event_scores
      ADD CONSTRAINT user_event_scores_coin_threshold_check CHECK (
        (coin_tier = 'none' AND total_score = 0)
        OR (coin_tier = 'bronze' AND total_score BETWEEN 0 AND 9)
        OR (coin_tier = 'silver' AND total_score BETWEEN 10 AND 17)
        OR (coin_tier = 'gold' AND total_score BETWEEN 18 AND 26)
        OR (coin_tier = 'diamond' AND total_score BETWEEN 27 AND 30)
      );
  END IF;
END
$$;
