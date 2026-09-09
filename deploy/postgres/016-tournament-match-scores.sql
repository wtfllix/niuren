ALTER TABLE tournament_matches
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'scheduled',
  ADD COLUMN IF NOT EXISTS team_a_score SMALLINT,
  ADD COLUMN IF NOT EXISTS team_b_score SMALLINT;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tournament_matches_status_check') THEN
    ALTER TABLE tournament_matches ADD CONSTRAINT tournament_matches_status_check
      CHECK (status IN ('scheduled', 'live', 'completed', 'cancelled'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tournament_matches_score_pair_check') THEN
    ALTER TABLE tournament_matches ADD CONSTRAINT tournament_matches_score_pair_check
      CHECK ((team_a_score IS NULL) = (team_b_score IS NULL));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tournament_matches_score_teams_check') THEN
    ALTER TABLE tournament_matches ADD CONSTRAINT tournament_matches_score_teams_check
      CHECK (team_a_score IS NULL OR (team_a_id IS NOT NULL AND team_b_id IS NOT NULL));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tournament_matches_score_range_check') THEN
    ALTER TABLE tournament_matches ADD CONSTRAINT tournament_matches_score_range_check
      CHECK (
        team_a_score IS NULL OR (
          team_a_score BETWEEN 0 AND ((best_of + 1) / 2)
          AND team_b_score BETWEEN 0 AND ((best_of + 1) / 2)
        )
      );
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tournament_matches_inactive_score_check') THEN
    ALTER TABLE tournament_matches ADD CONSTRAINT tournament_matches_inactive_score_check
      CHECK (status NOT IN ('scheduled', 'cancelled') OR team_a_score IS NULL);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tournament_matches_completed_score_check') THEN
    ALTER TABLE tournament_matches ADD CONSTRAINT tournament_matches_completed_score_check
      CHECK (
        status <> 'completed' OR (
          team_a_score IS NOT NULL
          AND team_a_score <> team_b_score
          AND GREATEST(team_a_score, team_b_score) = ((best_of + 1) / 2)
          AND LEAST(team_a_score, team_b_score) < ((best_of + 1) / 2)
        )
      );
  END IF;
END $$;
