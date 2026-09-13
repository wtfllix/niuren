CREATE TABLE IF NOT EXISTS user_honors (
  user_id TEXT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  honor_id TEXT NOT NULL,
  unlocked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  source TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, honor_id)
);

CREATE TABLE IF NOT EXISTS user_honor_display (
  user_id TEXT NOT NULL,
  honor_id TEXT NOT NULL,
  slot SMALLINT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, honor_id),
  CONSTRAINT user_honor_display_user_slot_key UNIQUE (user_id, slot),
  CONSTRAINT user_honor_display_slot_check CHECK (slot BETWEEN 1 AND 8),
  CONSTRAINT user_honor_display_owned_honor_fk
    FOREIGN KEY (user_id, honor_id)
    REFERENCES user_honors(user_id, honor_id)
    ON DELETE CASCADE
);

-- Preserve existing grants and display slots if the earlier hyphenated ID was used.
INSERT INTO user_honors (user_id, honor_id, unlocked_at, source, metadata, created_at)
SELECT user_id, 'first_resident', unlocked_at, source, metadata, created_at
FROM user_honors WHERE honor_id = 'first-resident'
ON CONFLICT (user_id, honor_id) DO NOTHING;

DELETE FROM user_honor_display old
WHERE old.honor_id = 'first-resident'
  AND EXISTS (
    SELECT 1 FROM user_honor_display current
    WHERE current.user_id = old.user_id AND current.honor_id = 'first_resident'
  );

UPDATE user_honor_display SET honor_id = 'first_resident' WHERE honor_id = 'first-resident';
DELETE FROM user_honors WHERE honor_id = 'first-resident';

-- Every registered account truthfully owns the base residence honor.
INSERT INTO user_honors (user_id, honor_id, unlocked_at, source)
SELECT id, 'first_resident', "createdAt", 'registration_backfill'
FROM auth_users
ON CONFLICT (user_id, honor_id) DO NOTHING;

CREATE OR REPLACE FUNCTION grant_first_resident_honor() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO user_honors (user_id, honor_id, unlocked_at, source)
  VALUES (NEW.id, 'first_resident', NEW."createdAt", 'registration')
  ON CONFLICT (user_id, honor_id) DO NOTHING;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS auth_user_first_resident_honor ON auth_users;
CREATE TRIGGER auth_user_first_resident_honor
AFTER INSERT ON auth_users
FOR EACH ROW EXECUTE FUNCTION grant_first_resident_honor();
