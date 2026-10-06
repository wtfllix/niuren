-- Coarse, voluntarily provided location only; kept with existing account profile.
ALTER TABLE auth_users ADD COLUMN IF NOT EXISTS "locationProvince" TEXT;
ALTER TABLE auth_users ADD COLUMN IF NOT EXISTS "locationCity" TEXT;
ALTER TABLE auth_users ADD COLUMN IF NOT EXISTS "locationUpdatedAt" TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS auth_users_location_idx
  ON auth_users ("locationProvince", "locationCity")
  WHERE "locationProvince" IS NOT NULL AND NOT banned;
