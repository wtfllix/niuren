CREATE SEQUENCE IF NOT EXISTS auth_public_number_seq
  AS INTEGER
  START WITH 2600100
  MINVALUE 2600000
  CACHE 1;

LOCK TABLE auth_users IN ACCESS EXCLUSIVE MODE;

ALTER TABLE auth_users
  ADD COLUMN IF NOT EXISTS public_number INTEGER,
  ADD COLUMN IF NOT EXISTS public_number_revealed_at TIMESTAMPTZ;

-- Preserve any previously assigned numbers and backfill older accounts in signup order.
WITH base AS (
  SELECT GREATEST(2600099, COALESCE(MAX(public_number), 2600099)) AS last_number
  FROM auth_users
), ordered AS (
  SELECT id, ROW_NUMBER() OVER (ORDER BY "createdAt", id)::integer AS position
  FROM auth_users
  WHERE public_number IS NULL
)
UPDATE auth_users account
SET public_number = base.last_number + ordered.position
FROM base, ordered
WHERE account.id = ordered.id;

WITH sequence_state AS (
  SELECT last_value, is_called FROM auth_public_number_seq
), user_state AS (
  SELECT COALESCE(MAX(public_number), 2600100) AS max_number, COUNT(*) > 0 AS has_users
  FROM auth_users
)
SELECT setval(
  'auth_public_number_seq',
  GREATEST(sequence_state.last_value, user_state.max_number),
  sequence_state.is_called OR user_state.has_users
)
FROM sequence_state, user_state;

ALTER SEQUENCE auth_public_number_seq OWNED BY auth_users.public_number;
ALTER TABLE auth_users ALTER COLUMN public_number SET DEFAULT nextval('auth_public_number_seq');
ALTER TABLE auth_users ALTER COLUMN public_number SET NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS auth_users_public_number_idx ON auth_users (public_number);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'auth_users_public_number_range') THEN
    ALTER TABLE auth_users ADD CONSTRAINT auth_users_public_number_range
      CHECK (public_number BETWEEN 2600100 AND 2699999);
  END IF;
END $$;

CREATE OR REPLACE FUNCTION keep_account_public_number() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.public_number IS DISTINCT FROM OLD.public_number THEN
    RAISE EXCEPTION 'account public number cannot be changed';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS auth_user_public_number_immutable ON auth_users;
CREATE TRIGGER auth_user_public_number_immutable
BEFORE UPDATE OF public_number ON auth_users
FOR EACH ROW EXECUTE FUNCTION keep_account_public_number();
