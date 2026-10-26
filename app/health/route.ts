import { runtimeConfigurationErrors } from "@/lib/runtime-config";
import { getDatabasePool } from "@/lib/database";

import { MERGE_CALF_SCHEMA_QUERY } from "@/lib/merge-calf/schema";

export const dynamic = "force-dynamic";

export async function GET() {
  const configurationErrors = runtimeConfigurationErrors();
  if (configurationErrors.length) {
    return Response.json(
      { status: "error", service: "niuren-tanhua", configuration: "invalid" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  const pool = getDatabasePool();
  if (pool) {
    try {
      const result = await pool.query<{ schema_ready: boolean }>(
        `SELECT CASE
          WHEN $1::boolean THEN (
            to_regclass('public.niuren_note_likes') IS NOT NULL
            AND to_regclass('public.niuren_notes_approved_likes_idx') IS NOT NULL
            AND EXISTS (
              SELECT 1
              FROM information_schema.columns
              WHERE table_schema = 'public'
                AND table_name = 'niuren_notes'
                AND column_name = 'like_count'
            )
          )
          ELSE TRUE
        END
        AND CASE
          WHEN $2::boolean THEN to_regclass('public.event_comments') IS NOT NULL
          ELSE TRUE
        END
        AND CASE
          WHEN $3::boolean THEN (
            to_regclass('public.event_ratings') IS NOT NULL
            AND to_regclass('public.event_rating_aggregates') IS NOT NULL
            AND to_regclass('public.event_ratings_event_updated_idx') IS NOT NULL
          )
          ELSE TRUE
        END
        AND CASE
          WHEN $4::boolean THEN (
            to_regclass('public.danmu_hot_items') IS NOT NULL
            AND to_regclass('public.danmu_hot_variants') IS NOT NULL
            AND to_regclass('public.danmu_hot_session_counts') IS NOT NULL
            AND to_regclass('public.danmu_hot_daily_counts') IS NOT NULL
            AND to_regclass('public.danmu_hot_window_counts') IS NOT NULL
            AND EXISTS (
              SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'danmu_hot_session_counts' AND column_name = 'is_legacy_daily'
            )
            AND to_regclass('public.danmu_hot_likes') IS NOT NULL
            AND to_regclass('public.danmu_hot_favorites') IS NOT NULL
          )
          ELSE TRUE
        END
        AND CASE
          WHEN $5::boolean THEN (
            to_regclass('public.auth_users') IS NOT NULL
            AND to_regclass('public.auth_sessions') IS NOT NULL
            AND to_regclass('public.auth_accounts') IS NOT NULL
            AND to_regclass('public.auth_verifications') IS NOT NULL
            AND to_regclass('public.auth_rate_limits') IS NOT NULL
            AND to_regclass('public.auth_request_limits') IS NOT NULL
            AND to_regclass('public.auth_identity_ids') IS NOT NULL
            AND to_regclass('public.interaction_identities') IS NOT NULL
            AND to_regclass('public.auth_pending_imports') IS NOT NULL
            AND to_regclass('public.auth_audit_events') IS NOT NULL
            AND to_regclass('public.auth_user_avatars') IS NOT NULL
            AND to_regclass('public.user_honors') IS NOT NULL
            AND to_regclass('public.user_honor_display') IS NOT NULL
            AND to_regclass('public.auth_public_number_seq') IS NOT NULL
            AND to_regclass('public.auth_users_public_number_idx') IS NOT NULL
            AND EXISTS (
              SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'auth_users' AND column_name = 'public_number'
            )
            AND EXISTS (
              SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'auth_users' AND column_name = 'public_number_revealed_at'
            )
            AND EXISTS (
              SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'auth_users' AND column_name = 'selected_resident_status_id'
            )
            AND EXISTS (SELECT 1 FROM pg_trigger WHERE tgname='auth_user_interaction' AND NOT tgisinternal)
            AND EXISTS (SELECT 1 FROM pg_trigger WHERE tgname='auth_user_public_number_immutable' AND NOT tgisinternal)
            AND EXISTS (SELECT 1 FROM pg_trigger WHERE tgname='auth_user_first_resident_honor' AND NOT tgisinternal)
            AND EXISTS (
              SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'auth_user_avatars' AND column_name = 'image_data'
            )
          )
          ELSE TRUE
        END
        AND (
          to_regclass('public.tournaments') IS NOT NULL
          AND to_regclass('public.teams') IS NOT NULL
          AND to_regclass('public.tournament_groups') IS NOT NULL
          AND to_regclass('public.tournament_group_teams') IS NOT NULL
          AND to_regclass('public.tournament_matches') IS NOT NULL
          AND to_regclass('public.group_predictions') IS NOT NULL
          AND to_regclass('public.group_results') IS NOT NULL
          AND to_regclass('public.prediction_stages') IS NOT NULL
          AND to_regclass('public.knockout_predictions') IS NOT NULL
          AND to_regclass('public.knockout_results') IS NOT NULL
          AND to_regclass('public.user_event_scores') IS NOT NULL
          AND to_regclass('public.score_breakdowns') IS NOT NULL
          AND to_regclass('public.playoff_bracket_seeds') IS NOT NULL
          AND to_regclass('public.playoff_match_predictions') IS NOT NULL
          AND to_regclass('public.playoff_match_predictions_tournament_user_idx') IS NOT NULL
          AND to_regclass('public.playoff_match_results') IS NOT NULL
          AND to_regclass('public.announcements') IS NOT NULL
          AND to_regclass('public.announcement_acknowledgements') IS NOT NULL
          AND to_regclass('public.announcements_current_idx') IS NOT NULL
          AND to_regclass('public.announcement_acknowledgements_user_idx') IS NOT NULL
          AND to_regclass('public.tournament_matches_tournament_time_idx') IS NOT NULL
          AND to_regclass('public.group_predictions_tournament_user_idx') IS NOT NULL
          AND EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'tournament_matches'
              AND column_name = 'starts_at' AND is_nullable = 'YES'
          )
          AND (
            SELECT COUNT(*) FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'tournament_matches'
              AND column_name IN ('status', 'team_a_score', 'team_b_score')
          ) = 3
        ) AS schema_ready`,
        [
          process.env.NIUREN_NOTES_ENABLED === "true",
          process.env.COMMENTS_ENABLED === "true",
          process.env.RATINGS_ENABLED === "true",
          process.env.DANMU_HOT_RANKING_ENABLED === "true",
          process.env.AUTH_ENABLED === "true",
        ],
      );
      const calfSchema = process.env.AUTH_ENABLED === "true"
        ? await pool.query<{ ready: string }>(MERGE_CALF_SCHEMA_QUERY)
        : null;
      if (!result.rows[0]?.schema_ready || (calfSchema && calfSchema.rows[0]?.ready !== "true")) {
        return Response.json(
          { status: "error", service: "niuren-tanhua", database: "migration-required" },
          { status: 503, headers: { "Cache-Control": "no-store" } },
        );
      }
    } catch (error) {
      console.error("[health] Database health check failed.", error);
      return Response.json(
        { status: "error", service: "niuren-tanhua", database: "unavailable" },
        { status: 503, headers: { "Cache-Control": "no-store" } },
      );
    }
  }

  return Response.json(
    { status: "ok", service: "niuren-tanhua", timestamp: new Date().toISOString() },
    { headers: { "Cache-Control": "no-store" } },
  );
}
