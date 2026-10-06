-- Deliberately extend this event's deadline for the late participation notice.
-- The exception is applied once; routine admin operations still cannot reopen
-- a locked window. Predictions and the existing 30-point scoring are preserved.
CREATE TABLE IF NOT EXISTS site_data_migrations (
  id TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DO $$
BEGIN
  PERFORM 1 FROM tournaments WHERE id = 'champions-shanghai-2026' FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Champions Shanghai 2026 tournament is missing';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM site_data_migrations WHERE id = '030-champions-shanghai-playoff-deadline'
  ) THEN
    IF EXISTS (
      SELECT 1 FROM playoff_match_results
      WHERE tournament_id = 'champions-shanghai-2026'
        AND match_key NOT IN ('WB1', 'WB2', 'WB3', 'WB4')
    ) OR EXISTS (
      SELECT 1 FROM knockout_results WHERE tournament_id = 'champions-shanghai-2026'
    ) THEN
      RAISE EXCEPTION 'Cannot extend the deadline after later playoff results or scoring results exist';
    END IF;

    UPDATE prediction_stages
    SET prediction_open_at = COALESCE(prediction_open_at, '2026-10-07 00:00:00+08'::timestamptz),
        prediction_lock_at = '2026-10-08 23:59:00+08'::timestamptz,
        status = 'open',
        updated_at = NOW()
    WHERE tournament_id = 'champions-shanghai-2026' AND stage = 'quarterfinal';
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Champions Shanghai 2026 playoff prediction window is missing';
    END IF;

    INSERT INTO site_data_migrations (id) VALUES ('030-champions-shanghai-playoff-deadline');
  END IF;
END
$$;
