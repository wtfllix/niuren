\set ON_ERROR_STOP on
-- Standalone operator migration, NOT part of automatic application migrations.
-- PostgreSQL 15+. Creates auxiliary objects only; does not issue any points.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

DO $preflight$
BEGIN
  IF to_regclass('public.event_ratings') IS NULL
     OR to_regclass('public.event_comments') IS NULL
     OR to_regclass('public.niuren_notes') IS NULL
     OR to_regclass('public.auth_users') IS NULL
     OR to_regclass('public.interaction_identities') IS NULL
     OR to_regclass('public.auth_audit_events') IS NULL
     OR to_regclass('public.user_companion_stats') IS NULL
     OR to_regclass('public.companion_points_ledger') IS NULL THEN
    RAISE EXCEPTION 'Required repository tables missing; review migrations 004/007/008/011/035/037 first';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'companion_points_ledger' AND column_name = 'metadata'
  ) THEN
    RAISE EXCEPTION 'companion_points_ledger.metadata missing; review migration 037';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint c
    WHERE c.conrelid = 'public.companion_points_ledger'::regclass AND c.contype = 'u'
      AND c.conkey = ARRAY[
        (SELECT attnum FROM pg_attribute WHERE attrelid = c.conrelid AND attname = 'user_id'),
        (SELECT attnum FROM pg_attribute WHERE attrelid = c.conrelid AND attname = 'source'),
        (SELECT attnum FROM pg_attribute WHERE attrelid = c.conrelid AND attname = 'reference_id')
      ]::smallint[]
  ) THEN
    RAISE EXCEPTION 'Expected UNIQUE(user_id,source,reference_id) is missing';
  END IF;
END;
$preflight$;

CREATE SCHEMA IF NOT EXISTS companion_reward_ops;
REVOKE ALL ON SCHEMA companion_reward_ops FROM PUBLIC;

-- Evidence is supplied ONLY after verifying historical submission provenance.
-- Never seed verified rows by joining current ownership to auth_users.
CREATE TABLE IF NOT EXISTS companion_reward_ops.submission_evidence (
  id BIGSERIAL PRIMARY KEY,
  source_table TEXT NOT NULL,
  record_key TEXT NOT NULL CHECK (length(record_key) > 0),
  row_fingerprint TEXT NOT NULL CHECK (row_fingerprint ~ '^[a-f0-9]{32}$'),
  decision TEXT NOT NULL CHECK (decision IN ('verified', 'excluded', 'unresolved')),
  submission_origin TEXT NOT NULL,
  confirmed_user_id TEXT,
  proven_event_id TEXT,
  proven_target_id TEXT,
  submitted_at TIMESTAMPTZ,
  valid_submission BOOLEAN,
  evidence_ref TEXT NOT NULL CHECK (length(btrim(evidence_ref)) > 0),
  review_note TEXT NOT NULL CHECK (length(btrim(review_note)) > 0),
  reviewed_by TEXT NOT NULL CHECK (length(btrim(reviewed_by)) > 0),
  reviewed_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (source_table, record_key)
);
-- Upgrade previously installed helper tables in the same atomic transaction.
-- Existing event evidence remains valid; no review decisions are manufactured.
ALTER TABLE companion_reward_ops.submission_evidence ADD COLUMN IF NOT EXISTS proven_target_id TEXT;
ALTER TABLE companion_reward_ops.submission_evidence DROP CONSTRAINT IF EXISTS submission_evidence_source_table_check;
ALTER TABLE companion_reward_ops.submission_evidence ADD CONSTRAINT submission_evidence_source_table_check
  CHECK (source_table IN ('event_ratings','event_comments','niuren_notes'));
ALTER TABLE companion_reward_ops.submission_evidence DROP CONSTRAINT IF EXISTS submission_evidence_submission_origin_check;
ALTER TABLE companion_reward_ops.submission_evidence ADD CONSTRAINT submission_evidence_submission_origin_check
  CHECK (submission_origin IN ('account_event_submission','account_note_submission','anonymous_submission','retired_submission','person_rating_copy','unknown'));
ALTER TABLE companion_reward_ops.submission_evidence DROP CONSTRAINT IF EXISTS submission_evidence_check;
ALTER TABLE companion_reward_ops.submission_evidence DROP CONSTRAINT IF EXISTS submission_evidence_verified_check;
ALTER TABLE companion_reward_ops.submission_evidence ADD CONSTRAINT submission_evidence_verified_check
  CHECK (decision <> 'verified' OR (
    confirmed_user_id IS NOT NULL AND length(btrim(confirmed_user_id)) > 0
    AND submitted_at IS NOT NULL AND valid_submission IS TRUE
    AND ((source_table IN ('event_ratings','event_comments') AND submission_origin='account_event_submission'
          AND proven_event_id IS NOT NULL AND length(btrim(proven_event_id)) > 0)
      OR (source_table='niuren_notes' AND submission_origin='account_note_submission'
          AND proven_event_id IS NULL AND proven_target_id IS NOT NULL AND proven_target_id='first'))
  ));
-- No FK to live content or users: deletion must not erase the review/run audit.
CREATE TABLE IF NOT EXISTS companion_reward_ops.backfill_runs (
  run_id UUID PRIMARY KEY,
  cutoff TIMESTAMPTZ NOT NULL,
  rule_version INTEGER NOT NULL CHECK (rule_version > 0),
  approved_by TEXT NOT NULL CHECK (length(btrim(approved_by)) > 0),
  started_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  completed_at TIMESTAMPTZ,
  inserted_rewards BIGINT NOT NULL DEFAULT 0 CHECK (inserted_rewards >= 0),
  inserted_points BIGINT NOT NULL DEFAULT 0 CHECK (inserted_points >= 0)
);
CREATE TABLE IF NOT EXISTS companion_reward_ops.wallet_audit (
  run_id UUID NOT NULL REFERENCES companion_reward_ops.backfill_runs(run_id),
  user_id TEXT NOT NULL,
  available_before BIGINT NOT NULL CHECK (available_before >= 0),
  lifetime_before BIGINT NOT NULL CHECK (lifetime_before >= 0),
  available_after BIGINT NOT NULL CHECK (available_after >= 0),
  lifetime_after BIGINT NOT NULL CHECK (lifetime_after >= 0),
  inserted_rewards BIGINT NOT NULL CHECK (inserted_rewards >= 0),
  inserted_points BIGINT NOT NULL CHECK (inserted_points >= 0),
  ledger_ids BIGINT[] NOT NULL,
  PRIMARY KEY (run_id, user_id),
  CHECK (available_after - available_before = inserted_points),
  CHECK (lifetime_after - lifetime_before = inserted_points),
  CHECK (cardinality(ledger_ids) = inserted_rewards)
);

-- Shared contract for subsequent realtime integration; no realtime hook is installed here.
CREATE OR REPLACE FUNCTION companion_reward_ops.reward_reference_id(p_source TEXT, p_target TEXT)
RETURNS TEXT LANGUAGE plpgsql IMMUTABLE STRICT AS $function$
BEGIN
  IF p_target = '' OR p_target <> btrim(p_target) THEN
    RAISE EXCEPTION 'Invalid reward target';
  END IF;
  IF p_source IN ('event_rating', 'event_comment') THEN
    RETURN 'event:' || p_target;
  ELSIF p_source = 'niuren_note' AND p_target = 'first' THEN
    RETURN 'first';
  ELSIF p_source = 'daily_checkin' AND p_target ~ '^\d{4}-\d{2}-\d{2}$'
      AND to_char(p_target::date, 'YYYY-MM-DD') = p_target THEN
    RETURN 'day:' || p_target;
  END IF;
  RAISE EXCEPTION 'Unsupported reward source/target';
END;
$function$;
CREATE OR REPLACE FUNCTION companion_reward_ops.reward_amount(p_source TEXT)
RETURNS INTEGER LANGUAGE plpgsql IMMUTABLE STRICT AS $function$
BEGIN
  IF p_source IN ('event_rating', 'event_comment', 'niuren_note') THEN RETURN 20;
  ELSIF p_source = 'daily_checkin' THEN RETURN 10;
  END IF;
  RAISE EXCEPTION 'Unsupported reward source';
END;
$function$;

-- Fingerprints bind reviews to exact observed rows. They are change detectors,
-- NOT proof of authentication. Epoch timestamps avoid session-timezone changes.
CREATE OR REPLACE VIEW companion_reward_ops.raw_candidates AS
SELECT 'event_ratings'::text AS source_table,
       jsonb_build_array(r.event_id, r.device_id_hash)::text AS record_key,
       'event_rating'::text AS source, r.event_id, r.device_id_hash AS identity_hash,
       r.created_at,
       md5(jsonb_build_array(r.event_id, r.device_id_hash, r.score,
         extract(epoch FROM r.created_at), extract(epoch FROM r.updated_at))::text) AS row_fingerprint,
       FALSE AS is_deleted
FROM public.event_ratings r
UNION ALL
SELECT 'event_comments', c.id::text, 'event_comment', c.event_id, c.device_id_hash, c.created_at,
       md5(jsonb_build_array(c.id, c.event_id, c.device_id_hash, c.content,
         extract(epoch FROM c.created_at))::text), FALSE
FROM public.event_comments c
UNION ALL
SELECT 'niuren_notes', n.id::text, 'niuren_note', NULL::text, n.device_id_hash, n.created_at,
       md5(jsonb_build_array(n.id,n.device_id_hash,n.nickname,n.content,
         extract(epoch FROM n.created_at))::text), FALSE
FROM public.niuren_notes n
UNION ALL
-- Known deleted comment/note IDs are review leads only: their target/actor cannot
-- be reconstructed from the repository's delete-content audit schema.
SELECT d.source_table, d.record_key, d.source, NULL::text, NULL::text, NULL::timestamptz,
       md5(jsonb_build_array(d.source_table, 'deleted', d.record_key)::text), TRUE
FROM (
  SELECT DISTINCT a.details->>'id' AS record_key,
    CASE WHEN a.details->>'section'='notes' THEN 'niuren_notes' ELSE 'event_comments' END AS source_table,
    CASE WHEN a.details->>'section'='notes' THEN 'niuren_note' ELSE 'event_comment' END AS source
  FROM public.auth_audit_events a
  WHERE a.action = 'delete-content' AND a.details->>'section' IN ('eventComments','notes')
    AND a.details->>'id' ~ '^[1-9][0-9]*$'
    AND ((a.details->>'section'='eventComments' AND NOT EXISTS (SELECT 1 FROM public.event_comments c WHERE c.id::text=a.details->>'id'))
      OR (a.details->>'section'='notes' AND NOT EXISTS (SELECT 1 FROM public.niuren_notes n WHERE n.id::text=a.details->>'id')))
) d;

-- One qualification definition, consumed by BOTH preview and apply.
CREATE OR REPLACE FUNCTION companion_reward_ops.assess_candidates(p_cutoff TIMESTAMPTZ)
RETURNS TABLE (
  source_table TEXT, record_key TEXT, source TEXT, event_id TEXT,
  identity_hash TEXT, row_fingerprint TEXT, observed_user_id TEXT,
  user_id TEXT, evidence_id BIGINT, submitted_at TIMESTAMPTZ,
  reference_id TEXT, amount INTEGER, qualification TEXT
) LANGUAGE sql STABLE STRICT AS $function$
SELECT c.source_table, c.record_key, c.source, c.event_id, c.identity_hash, c.row_fingerprint,
       owner_identity.user_id, e.confirmed_user_id, e.id, e.submitted_at,
       companion_reward_ops.reward_reference_id(c.source, COALESCE(c.event_id, CASE WHEN c.source='niuren_note' THEN 'first' END)),
       companion_reward_ops.reward_amount(c.source),
       CASE
         WHEN c.is_deleted THEN 'needs_review_deleted_record'
         WHEN c.created_at >= p_cutoff THEN 'outside_cutoff'
         WHEN c.source='niuren_note' AND c.identity_hash IN (
           SELECT md5('initial-'||n)||md5('initial-'||n||':device') FROM generate_series(1,10) n
         ) THEN 'excluded_system_fixture'
         WHEN owner_identity.kind = 'retired' THEN 'excluded_retired_identity'
         WHEN owner_identity.kind = 'anonymous' THEN 'excluded_current_anonymous_identity'
         WHEN observed_account.banned IS TRUE THEN 'excluded_banned_account'
         WHEN e.id IS NULL THEN 'needs_review_submission_identity'
         WHEN e.row_fingerprint <> c.row_fingerprint THEN 'needs_review_stale_evidence'
         WHEN e.decision = 'excluded' THEN 'excluded_by_evidence'
         WHEN e.decision <> 'verified' THEN 'needs_review_unresolved_evidence'
         WHEN e.proven_event_id IS DISTINCT FROM c.event_id THEN 'needs_review_target_mismatch'
         WHEN c.source='niuren_note' AND e.proven_target_id IS DISTINCT FROM 'first' THEN 'needs_review_target_mismatch'
         WHEN e.submitted_at >= p_cutoff THEN 'outside_cutoff'
         WHEN recipient.id IS NULL THEN 'excluded_missing_account'
         WHEN recipient.banned THEN 'excluded_banned_account'
         WHEN recipient_identity.kind IS DISTINCT FROM 'account'
           OR recipient_identity.user_id IS DISTINCT FROM recipient.id THEN 'excluded_inactive_account_identity'
         WHEN c.identity_hash IS DISTINCT FROM recipient."interactionHash" THEN 'needs_review_identity_mismatch'
         ELSE 'eligible'
       END
FROM companion_reward_ops.raw_candidates c
LEFT JOIN public.interaction_identities owner_identity ON owner_identity.id = c.identity_hash
LEFT JOIN public.auth_users observed_account ON observed_account.id = owner_identity.user_id
LEFT JOIN companion_reward_ops.submission_evidence e ON e.source_table = c.source_table AND e.record_key = c.record_key
LEFT JOIN public.auth_users recipient ON recipient.id = e.confirmed_user_id
LEFT JOIN public.interaction_identities recipient_identity ON recipient_identity.id = recipient."interactionHash";
$function$;

CREATE OR REPLACE FUNCTION companion_reward_ops.eligible_rewards(p_cutoff TIMESTAMPTZ)
RETURNS TABLE (
  user_id TEXT, source TEXT, reference_id TEXT, event_id TEXT, amount INTEGER,
  source_table TEXT, record_key TEXT, identity_hash TEXT, row_fingerprint TEXT,
  evidence_id BIGINT, submitted_at TIMESTAMPTZ, already_rewarded BOOLEAN,
  existing_amount BIGINT, existing_type TEXT
) LANGUAGE sql STABLE STRICT AS $function$
WITH deduplicated AS (
  SELECT DISTINCT ON (a.user_id, a.source, a.reference_id) a.*
  FROM companion_reward_ops.assess_candidates(p_cutoff) a
  WHERE a.qualification = 'eligible'
  ORDER BY a.user_id, a.source, a.reference_id, a.submitted_at, a.record_key
)
SELECT d.user_id, d.source, d.reference_id, d.event_id, d.amount,
       d.source_table, d.record_key, d.identity_hash, d.row_fingerprint,
       d.evidence_id, d.submitted_at, l.id IS NOT NULL, l.amount, l.type
FROM deduplicated d
LEFT JOIN public.companion_points_ledger l
  ON l.user_id = d.user_id AND l.source = d.source AND l.reference_id = d.reference_id;
$function$;

REVOKE ALL ON ALL TABLES IN SCHEMA companion_reward_ops FROM PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA companion_reward_ops FROM PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA companion_reward_ops FROM PUBLIC;
COMMIT;
