import { sql } from "kysely";
import type { Logger } from "pino";

import type {
  GetDatabase,
  GetUsageReportInDatabase,
  UsageReportRow,
} from "../../database/schema.js";

/**
 * Every author's usage of the edit and preview story pages, across all their
 * sessions, for all time; derived from the raw `page_activity` segments.
 *
 * - **Seconds** are the sum of segment durations per page, rounded once at
 *   the end (not per segment).
 * - **Switches** are counted by putting all of an author's segments, from
 *   every tab and story, in start order and counting each segment whose page
 *   differs from the one before. Consecutive same-page segments (the client
 *   splits long stretches every 30 s) are therefore never a switch.
 *
 * Every author is reported, with zeros if they have no activity. Activity
 * whose author no longer exists is left out: there is nobody to name.
 */
export default function getUsageReportInDatabase(
  log: Logger,
  db: GetDatabase,
): GetUsageReportInDatabase {
  return async () => {
    log.debug("Getting usage report");

    // Quoted camelCase aliases pass through the CamelCasePlugin untouched.
    const { rows } = await sql<UsageReportRow>`
      with ordered as (
        select
          author_id,
          page,
          extract(epoch from ended_at - started_at) as seconds,
          lag(page) over (
            partition by author_id order by started_at, id
          ) as previous_page
        from page_activity
      ),
      totals as (
        select
          author_id,
          sum(seconds) filter (where page = 'edit') as edit_seconds,
          sum(seconds) filter (where page = 'preview') as preview_seconds,
          count(*) filter (
            where previous_page is not null and page <> previous_page
          ) as switches
        from ordered
        group by author_id
      )
      select
        a.id as "authorId",
        a.email as "email",
        round(coalesce(t.edit_seconds, 0))::int as "editSeconds",
        round(coalesce(t.preview_seconds, 0))::int as "previewSeconds",
        coalesce(t.switches, 0)::int as "switches"
      from author a
      left join totals t on t.author_id = a.id
      order by a.id
    `.execute(db());

    return rows;
  };
}
