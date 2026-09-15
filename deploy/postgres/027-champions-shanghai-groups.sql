-- Persist the announced Champions Shanghai groups once. The opening matches in
-- migration 025 imply these groups, but the prediction UI reads memberships
-- from tournament_group_teams.
CREATE TABLE IF NOT EXISTS site_data_migrations (
  id TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DO $$
DECLARE
  membership_count INTEGER;
  expected_membership_count INTEGER;
BEGIN
  PERFORM 1 FROM tournaments WHERE id = 'champions-shanghai-2026' FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Champions Shanghai 2026 tournament is missing';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM site_data_migrations WHERE id = '027-champions-shanghai-groups'
  ) THEN
    SELECT COUNT(*)::integer INTO membership_count
    FROM tournament_group_teams
    WHERE tournament_id = 'champions-shanghai-2026';

    SELECT COUNT(*)::integer INTO expected_membership_count
    FROM (VALUES
      ('champions-shanghai-2026-a', '100t', 1),
      ('champions-shanghai-2026-a', 't1', 2),
      ('champions-shanghai-2026-a', 'jdg', 3),
      ('champions-shanghai-2026-a', 'fut', 4),
      ('champions-shanghai-2026-b', 'ge', 1),
      ('champions-shanghai-2026-b', 'vit', 2),
      ('champions-shanghai-2026-b', 'loud', 3),
      ('champions-shanghai-2026-b', 'edg', 4),
      ('champions-shanghai-2026-c', 'tl', 1),
      ('champions-shanghai-2026-c', 'prx', 2),
      ('champions-shanghai-2026-c', 'tyl', 3),
      ('champions-shanghai-2026-c', 'g2', 4),
      ('champions-shanghai-2026-d', 'ns', 1),
      ('champions-shanghai-2026-d', 'nrg', 2),
      ('champions-shanghai-2026-d', 'kc', 3),
      ('champions-shanghai-2026-d', 'xlg', 4)
    ) AS expected(group_id, team_id, display_order)
    JOIN tournament_group_teams actual
      ON actual.tournament_id = 'champions-shanghai-2026'
      AND actual.group_id = expected.group_id
      AND actual.team_id = expected.team_id
      AND actual.display_order = expected.display_order;

    IF membership_count = 0 THEN
      INSERT INTO tournament_group_teams (tournament_id, group_id, team_id, display_order) VALUES
        ('champions-shanghai-2026', 'champions-shanghai-2026-a', '100t', 1),
        ('champions-shanghai-2026', 'champions-shanghai-2026-a', 't1', 2),
        ('champions-shanghai-2026', 'champions-shanghai-2026-a', 'jdg', 3),
        ('champions-shanghai-2026', 'champions-shanghai-2026-a', 'fut', 4),
        ('champions-shanghai-2026', 'champions-shanghai-2026-b', 'ge', 1),
        ('champions-shanghai-2026', 'champions-shanghai-2026-b', 'vit', 2),
        ('champions-shanghai-2026', 'champions-shanghai-2026-b', 'loud', 3),
        ('champions-shanghai-2026', 'champions-shanghai-2026-b', 'edg', 4),
        ('champions-shanghai-2026', 'champions-shanghai-2026-c', 'tl', 1),
        ('champions-shanghai-2026', 'champions-shanghai-2026-c', 'prx', 2),
        ('champions-shanghai-2026', 'champions-shanghai-2026-c', 'tyl', 3),
        ('champions-shanghai-2026', 'champions-shanghai-2026-c', 'g2', 4),
        ('champions-shanghai-2026', 'champions-shanghai-2026-d', 'ns', 1),
        ('champions-shanghai-2026', 'champions-shanghai-2026-d', 'nrg', 2),
        ('champions-shanghai-2026', 'champions-shanghai-2026-d', 'kc', 3),
        ('champions-shanghai-2026', 'champions-shanghai-2026-d', 'xlg', 4);
    ELSIF membership_count <> 16 OR expected_membership_count <> 16 THEN
      RAISE EXCEPTION 'Champions Shanghai 2026 groups already contain unexpected memberships';
    END IF;

    INSERT INTO site_data_migrations (id) VALUES ('027-champions-shanghai-groups');
  END IF;
END
$$;
