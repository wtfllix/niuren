-- Apply the announced opening schedule once. Later admin edits must not be reset
-- by a repeated deployment or a manual rerun of this migration.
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
    SELECT 1 FROM site_data_migrations WHERE id = '025-champions-shanghai-schedule'
  ) THEN
    DELETE FROM tournament_matches WHERE tournament_id = 'champions-shanghai-2026';

    INSERT INTO tournament_matches (
      id, tournament_id, stage, starts_at, status, team_a_score, team_b_score,
      team_a_id, team_b_id, best_of, display_order, updated_by
    ) VALUES
      ('shanghai-2026-c-opening-2', 'champions-shanghai-2026', '小组赛', '2026-09-24 17:00:00+08', 'scheduled', NULL, NULL, 'tl', 'prx', 3, 1, 'migration-025'),
      ('shanghai-2026-c-opening-1', 'champions-shanghai-2026', '小组赛', '2026-09-24 20:00:00+08', 'scheduled', NULL, NULL, 'tyl', 'g2', 3, 2, 'migration-025'),
      ('shanghai-2026-d-opening-2', 'champions-shanghai-2026', '小组赛', '2026-09-25 17:00:00+08', 'scheduled', NULL, NULL, 'ns', 'nrg', 3, 3, 'migration-025'),
      ('shanghai-2026-d-opening-1', 'champions-shanghai-2026', '小组赛', '2026-09-25 20:00:00+08', 'scheduled', NULL, NULL, 'kc', 'xlg', 3, 4, 'migration-025'),
      ('shanghai-2026-b-opening-1', 'champions-shanghai-2026', '小组赛', '2026-09-26 17:00:00+08', 'scheduled', NULL, NULL, 'ge', 'vit', 3, 5, 'migration-025'),
      ('shanghai-2026-b-opening-2', 'champions-shanghai-2026', '小组赛', '2026-09-26 20:00:00+08', 'scheduled', NULL, NULL, 'loud', 'edg', 3, 6, 'migration-025'),
      ('shanghai-2026-a-opening-1', 'champions-shanghai-2026', '小组赛', '2026-09-27 17:00:00+08', 'scheduled', NULL, NULL, '100t', 't1', 3, 7, 'migration-025'),
      ('shanghai-2026-a-opening-2', 'champions-shanghai-2026', '小组赛', '2026-09-27 20:00:00+08', 'scheduled', NULL, NULL, 'jdg', 'fut', 3, 8, 'migration-025');

    INSERT INTO site_data_migrations (id) VALUES ('025-champions-shanghai-schedule');
  END IF;
END
$$;
