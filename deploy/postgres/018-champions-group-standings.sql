CREATE TABLE IF NOT EXISTS group_standings (
  tournament_id TEXT NOT NULL,
  group_id TEXT NOT NULL,
  team_id TEXT NOT NULL,
  position SMALLINT NOT NULL CHECK (position BETWEEN 1 AND 4),
  updated_by TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (group_id, team_id),
  UNIQUE (group_id, position),
  FOREIGN KEY (group_id, tournament_id) REFERENCES tournament_groups(id, tournament_id) ON DELETE CASCADE,
  FOREIGN KEY (group_id, team_id) REFERENCES tournament_group_teams(group_id, team_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS group_standings_tournament_group_idx
  ON group_standings (tournament_id, group_id, position);
