import { sql } from "kysely";
import type { Logger } from "pino";

import type {
  GetDatabase,
  GetUsageReportInDatabase,
  UsageReportRow,
} from "../../database/schema.js";

/**
 * Every author's usage of the edit and preview story pages, one row per
 * *session*, derived from the raw `page_activity` segments.
 *
 * - **Sessions** are runs of an author's activity, across every tab and
 *   story, with no gap of `sessionGapMinutes` or more between the end of
 *   everything so far and the start of the next segment. The gap is measured
 *   from the running maximum end, not the previous row's end, because
 *   segments from two open tabs overlap. Sessions are numbered 1, 2, 3… per
 *   author in time order. They're worked out when the report runs, so the
 *   latest session may still grow.
 * - **Start and end** are the earliest segment start and the latest segment
 *   end in the session.
 * - **Seconds** are the sum of segment durations per page, rounded once at
 *   the end (not per segment).
 * - **Switches** are counted by putting the session's segments in start order
 *   and counting each segment whose page differs from the one before.
 *   Consecutive same-page segments (the client splits long stretches every
 *   30 s) are never a switch, and neither is a change of page across a
 *   session boundary.
 *
 * Authors with no activity have no sessions and so no rows. Activity whose
 * author no longer exists is left out: there is nobody to name.
 */
export default function getUsageReportInDatabase(
  log: Logger,
  db: GetDatabase,
): GetUsageReportInDatabase {
  return async ({ sessionGapMinutes }) => {
    log.debug({ sessionGapMinutes }, "Getting usage report");

    // Quoted camelCase aliases pass through the CamelCasePlugin untouched.
    const { rows } = await sql<UsageReportRow>`
      with gaps as (
        select
          id,
          author_id,
          page,
          started_at,
          ended_at,
          max(ended_at) over (
            partition by author_id order by started_at, id
            rows between unbounded preceding and 1 preceding
          ) as previous_end
        from page_activity
      ),
      sessions as (
        select
          *,
          sum(
            case
              when previous_end is null
                or started_at - previous_end
                  >= make_interval(mins => ${sessionGapMinutes}::int)
              then 1
              else 0
            end
          ) over (
            partition by author_id order by started_at, id
          ) as session
        from gaps
      ),
      ordered as (
        select
          author_id,
          session,
          page,
          started_at,
          ended_at,
          extract(epoch from ended_at - started_at) as seconds,
          lag(page) over (
            partition by author_id, session order by started_at, id
          ) as previous_page
        from sessions
      ),
      totals as (
        select
          author_id,
          session,
          min(started_at) as session_started_at,
          max(ended_at) as session_ended_at,
          sum(seconds) filter (where page = 'edit') as edit_seconds,
          sum(seconds) filter (where page = 'preview') as preview_seconds,
          count(*) filter (
            where previous_page is not null and page <> previous_page
          ) as switches
        from ordered
        group by author_id, session
      )
      select
        a.id as "authorId",
        a.email as "email",
        t.session::int as "session",
        t.session_started_at as "sessionStartedAt",
        t.session_ended_at as "sessionEndedAt",
        round(coalesce(t.edit_seconds, 0))::int as "editSeconds",
        round(coalesce(t.preview_seconds, 0))::int as "previewSeconds",
        t.switches::int as "switches"
      from totals t
      join author a on a.id = t.author_id
      order by a.id, t.session
    `.execute(db());

    return rows;
  };
}
