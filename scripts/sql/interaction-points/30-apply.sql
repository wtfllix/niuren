\set ON_ERROR_STOP on
-- Explicit operator execution only. NEVER include this file in deployment.
-- Required: run_id (UUID), cutoff (timestamp with zone), rule_version,
-- approved_by, confirm=APPLY_INTERACTION_POINTS.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '120s';
SELECT set_config('companion_reward_ops.run_id', :'run_id', true),
       set_config('companion_reward_ops.cutoff', :'cutoff', true),
       set_config('companion_reward_ops.rule_version', :'rule_version', true),
       set_config('companion_reward_ops.approved_by', :'approved_by', true),
       set_config('companion_reward_ops.confirm', :'confirm', true);

-- Serialize this tool's runs, then follow the application's lifecycle lock.
-- No catalog lock, no changes to heartbeat accounting.
SELECT pg_advisory_xact_lock(731126, 38);
SELECT pg_advisory_xact_lock_shared(731126, 11);

DO $apply$
DECLARE
  v_run_id UUID := current_setting('companion_reward_ops.run_id')::uuid;
  v_cutoff TIMESTAMPTZ := current_setting('companion_reward_ops.cutoff')::timestamptz;
  v_rule_version INTEGER := current_setting('companion_reward_ops.rule_version')::integer;
  v_approved_by TEXT := current_setting('companion_reward_ops.approved_by');
  v_existing_run companion_reward_ops.backfill_runs%ROWTYPE;
  v_user RECORD;
  v_reward RECORD;
  v_confirmed RECORD;
  v_available_before BIGINT;
  v_lifetime_before BIGINT;
  v_available_after BIGINT;
  v_lifetime_after BIGINT;
  v_balance BIGINT;
  v_inserted_points BIGINT;
  v_ledger_ids BIGINT[];
  v_ledger_id BIGINT;
  v_evidence_snapshot JSONB;
BEGIN
  IF current_setting('companion_reward_ops.confirm') <> 'APPLY_INTERACTION_POINTS' THEN
    RAISE EXCEPTION 'Explicit confirmation is required; run the read-only preview first';
  END IF;
  IF v_rule_version <= 0 OR btrim(v_approved_by) = '' OR v_cutoff > transaction_timestamp() THEN
    RAISE EXCEPTION 'Invalid rule_version, approved_by or future cutoff';
  END IF;

  SELECT * INTO v_existing_run FROM companion_reward_ops.backfill_runs WHERE run_id = v_run_id;
  IF FOUND THEN
    IF v_existing_run.cutoff <> v_cutoff OR v_existing_run.rule_version <> v_rule_version
       OR v_existing_run.approved_by <> v_approved_by OR v_existing_run.completed_at IS NULL THEN
      RAISE EXCEPTION 'run_id already exists with different parameters or incomplete state';
    END IF;
    RAISE NOTICE 'Run % already completed; no rows or balances changed', v_run_id;
    RETURN;
  END IF;

  IF EXISTS (
    SELECT 1 FROM companion_reward_ops.eligible_rewards(v_cutoff)
    WHERE already_rewarded AND (existing_amount <> amount OR existing_type <> 'earn')
  ) THEN
    RAISE EXCEPTION 'Existing reward key has a different amount/type; investigate without deleting the ledger';
  END IF;

  INSERT INTO companion_reward_ops.backfill_runs(run_id, cutoff, rule_version, approved_by)
  VALUES (v_run_id, v_cutoff, v_rule_version, v_approved_by);

  -- All wallet locks are taken in stable user order. A single transaction owns
  -- the full batch; timeout/error rolls back ledger, wallets AND the run audit.
  FOR v_user IN
    SELECT DISTINCT user_id FROM companion_reward_ops.eligible_rewards(v_cutoff)
    WHERE NOT already_rewarded ORDER BY user_id
  LOOP
    INSERT INTO public.user_companion_stats(user_id) VALUES (v_user.user_id)
    ON CONFLICT (user_id) DO NOTHING;
    SELECT available_points, lifetime_earned_points INTO STRICT v_available_before, v_lifetime_before
    FROM public.user_companion_stats WHERE user_id = v_user.user_id FOR UPDATE;
    v_balance := v_available_before;
    v_inserted_points := 0;
    v_ledger_ids := ARRAY[]::bigint[];

    FOR v_reward IN
      SELECT * FROM companion_reward_ops.eligible_rewards(v_cutoff)
      WHERE user_id = v_user.user_id AND NOT already_rewarded ORDER BY source, reference_id
    LOOP
      -- stats -> evidence/content row locks. A concurrent review/edit cannot
      -- change the proof between the fresh eligibility check and ledger insert.
      SELECT jsonb_build_object('submission_origin', e.submission_origin,
        'evidence_ref', e.evidence_ref, 'review_note', e.review_note,
        'reviewed_by', e.reviewed_by, 'reviewed_at', e.reviewed_at)
      INTO v_evidence_snapshot
      FROM companion_reward_ops.submission_evidence e WHERE e.id = v_reward.evidence_id FOR SHARE;
      IF NOT FOUND THEN CONTINUE; END IF;
      IF v_reward.source_table = 'event_ratings' THEN
        PERFORM 1 FROM public.event_ratings
        WHERE event_id = v_reward.event_id AND device_id_hash = v_reward.identity_hash FOR SHARE;
      ELSIF v_reward.source_table = 'event_comments' THEN
        PERFORM 1 FROM public.event_comments WHERE id::text = v_reward.record_key FOR SHARE;
      ELSIF v_reward.source_table = 'niuren_notes' THEN
        PERFORM 1 FROM public.niuren_notes WHERE id::text = v_reward.record_key FOR SHARE;
      ELSE
        RAISE EXCEPTION 'Unsupported reward source table';
      END IF;
      IF NOT FOUND THEN CONTINUE; END IF;

      SELECT * INTO v_confirmed FROM companion_reward_ops.assess_candidates(v_cutoff) a
      WHERE a.source_table = v_reward.source_table AND a.record_key = v_reward.record_key
        AND a.evidence_id = v_reward.evidence_id AND a.user_id = v_user.user_id AND a.qualification = 'eligible';
      IF NOT FOUND THEN CONTINUE; END IF;

      v_ledger_id := NULL;
      INSERT INTO public.companion_points_ledger
        (user_id, amount, type, source, reference_id, rule_version, balance_after, metadata, created_at)
      VALUES
        (v_user.user_id, v_confirmed.amount, 'earn', v_confirmed.source, v_confirmed.reference_id,
         v_rule_version, v_balance + v_confirmed.amount,
         jsonb_build_object('issuance_mode', 'backfill', 'backfill_run_id', v_run_id::text,
           'activity_id', v_confirmed.event_id,
           'target_id', CASE WHEN v_confirmed.source='niuren_note' THEN 'first' ELSE v_confirmed.event_id END,
           'evidence_id', v_confirmed.evidence_id,
           'source_table', v_confirmed.source_table, 'record_key', v_confirmed.record_key,
           'row_fingerprint', v_confirmed.row_fingerprint, 'submitted_at', v_confirmed.submitted_at,
           'evidence_snapshot', v_evidence_snapshot),
         clock_timestamp())
      ON CONFLICT (user_id, source, reference_id) DO NOTHING RETURNING id INTO v_ledger_id;

      -- No RETURNING row means already rewarded: this is an ordinary no-op.
      IF v_ledger_id IS NOT NULL THEN
        UPDATE public.user_companion_stats
        SET available_points = available_points + v_confirmed.amount,
            lifetime_earned_points = lifetime_earned_points + v_confirmed.amount,
            updated_at = clock_timestamp()
        WHERE user_id = v_user.user_id;
        v_balance := v_balance + v_confirmed.amount;
        v_inserted_points := v_inserted_points + v_confirmed.amount;
        v_ledger_ids := array_append(v_ledger_ids, v_ledger_id);
      END IF;
    END LOOP;

    SELECT available_points, lifetime_earned_points INTO STRICT v_available_after, v_lifetime_after
    FROM public.user_companion_stats WHERE user_id = v_user.user_id;
    INSERT INTO companion_reward_ops.wallet_audit
      (run_id, user_id, available_before, lifetime_before, available_after, lifetime_after,
       inserted_rewards, inserted_points, ledger_ids)
    VALUES (v_run_id, v_user.user_id, v_available_before, v_lifetime_before,
      v_available_after, v_lifetime_after, cardinality(v_ledger_ids), v_inserted_points, v_ledger_ids);
  END LOOP;

  UPDATE companion_reward_ops.backfill_runs
  SET completed_at = clock_timestamp(),
      inserted_rewards = (SELECT coalesce(sum(a.inserted_rewards), 0) FROM companion_reward_ops.wallet_audit a WHERE a.run_id = v_run_id),
      inserted_points = (SELECT coalesce(sum(a.inserted_points), 0) FROM companion_reward_ops.wallet_audit a WHERE a.run_id = v_run_id)
  WHERE run_id = v_run_id;

  IF (SELECT coalesce(sum(l.amount), 0) FROM public.companion_points_ledger l
      WHERE l.metadata->>'backfill_run_id' = v_run_id::text)
     <> (SELECT inserted_points FROM companion_reward_ops.backfill_runs WHERE run_id = v_run_id) THEN
    RAISE EXCEPTION 'Ledger/run audit mismatch; rolling back the entire batch';
  END IF;
END;
$apply$;

SELECT * FROM companion_reward_ops.backfill_runs WHERE run_id = :'run_id'::uuid;
SELECT * FROM companion_reward_ops.wallet_audit WHERE run_id = :'run_id'::uuid ORDER BY user_id;
COMMIT;
