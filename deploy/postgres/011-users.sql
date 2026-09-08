CREATE TABLE IF NOT EXISTS auth_identity_ids (
  id TEXT PRIMARY KEY CHECK (id ~ '^[a-f0-9]{64}$')
);

CREATE TABLE IF NOT EXISTS auth_users (
  id TEXT PRIMARY KEY REFERENCES auth_identity_ids(id),
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE CHECK (email = LOWER(email)),
  "emailVerified" BOOLEAN NOT NULL DEFAULT FALSE,
  image TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "interactionHash" TEXT NOT NULL UNIQUE CHECK ("interactionHash" ~ '^[a-f0-9]{64}$'),
  banned BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS auth_sessions (
  id TEXT PRIMARY KEY,
  "expiresAt" TIMESTAMPTZ NOT NULL,
  token TEXT NOT NULL UNIQUE,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "ipAddress" TEXT,
  "userAgent" TEXT,
  "userId" TEXT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS auth_sessions_user_idx ON auth_sessions ("userId");

CREATE TABLE IF NOT EXISTS auth_accounts (
  id TEXT PRIMARY KEY,
  "accountId" TEXT NOT NULL,
  "providerId" TEXT NOT NULL,
  "userId" TEXT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  "accessToken" TEXT,
  "refreshToken" TEXT,
  "idToken" TEXT,
  "accessTokenExpiresAt" TIMESTAMPTZ,
  "refreshTokenExpiresAt" TIMESTAMPTZ,
  scope TEXT,
  password TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS auth_accounts_user_idx ON auth_accounts ("userId");
CREATE UNIQUE INDEX IF NOT EXISTS auth_accounts_provider_idx ON auth_accounts ("providerId", "accountId");

CREATE TABLE IF NOT EXISTS auth_verifications (
  id TEXT PRIMARY KEY,
  identifier TEXT NOT NULL,
  value TEXT NOT NULL,
  "expiresAt" TIMESTAMPTZ NOT NULL,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS auth_verifications_identifier_idx ON auth_verifications (identifier);

CREATE TABLE IF NOT EXISTS auth_rate_limits (
  id TEXT PRIMARY KEY,
  key TEXT NOT NULL UNIQUE,
  count INTEGER NOT NULL,
  "lastRequest" BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS auth_request_limits (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL
);

-- Existing business tables keep their storage keys. Account keys use a separate
-- namespace so declining an import never silently grants ownership of old rows.
CREATE TABLE IF NOT EXISTS interaction_identities (
  id TEXT PRIMARY KEY CHECK (id ~ '^[a-f0-9]{64}$'),
  kind TEXT NOT NULL CHECK (kind IN ('anonymous', 'account', 'retired')),
  user_id TEXT REFERENCES auth_users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE OR REPLACE FUNCTION register_account_interaction() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO interaction_identities (id, kind, user_id)
  VALUES (NEW."interactionHash", 'account', NEW.id);
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS auth_user_interaction ON auth_users;
CREATE TRIGGER auth_user_interaction AFTER INSERT ON auth_users
FOR EACH ROW EXECUTE FUNCTION register_account_interaction();

CREATE TABLE IF NOT EXISTS auth_audit_events (
  id BIGSERIAL PRIMARY KEY,
  action TEXT NOT NULL CHECK (action IN ('merge', 'ban', 'unban', 'delete-content', 'delete-account')),
  user_id TEXT,
  actor TEXT NOT NULL,
  details JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS auth_pending_imports (
  user_id TEXT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  anonymous_hash TEXT NOT NULL REFERENCES interaction_identities(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, anonymous_hash)
);

CREATE INDEX IF NOT EXISTS ratings_device_idx ON ratings (device_id_hash);
CREATE INDEX IF NOT EXISTS event_ratings_device_idx ON event_ratings (device_id_hash);
CREATE INDEX IF NOT EXISTS niuren_note_likes_device_idx ON niuren_note_likes (device_id_hash);
