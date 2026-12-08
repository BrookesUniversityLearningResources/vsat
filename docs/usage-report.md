# Usage report

The usage report tells you, for each author's **session** (see
[What counts as a session](#what-counts-as-a-session)):

- when the session started and ended
- how long they actively spent on the **edit story** page (`/author/story/[id]`)
- how long they actively spent on the **preview story** page (`/author/story/[id]/preview`)
- how many times they **switched** between those two pages

You get it as a CSV file, with one row per session:

```
user,session,session-start,session-end,edit-seconds,preview-seconds,switches
rich@example.com,1,2026-12-03T11:16:56Z,2026-12-03T11:34:29Z,123,456,85
rich@example.com,2,2026-12-04T19:12:33Z,2026-12-04T19:19:27Z,1,3,2
user-17,1,2026-12-04T08:59:11Z,2026-12-04T09:59:10Z,40,12,3
```

This guide covers turning the feature on, giving people access, getting the
report, and reading it.

## Quick start

1. Tell your authors that their editing activity will be recorded (see
   [Before you turn it on](#before-you-turn-it-on)).
2. Turn recording on: `VSAT_USAGE_TRACKING=true`.
3. Choose who may download the report:
   `REPORT_VIEWER_EMAILS=researcher@example.org`.
4. Optionally, keep emails out of downloaded reports: `REPORT_PSEUDONYMOUS=1`.
5. Wait for authors to use the app, then open
   `https://<host>/api/report/usage.csv`.

On Heroku, steps 2 to 4 are a single command, and the app restarts on its own.
No deploy is needed:

```shell
heroku config:set -a <app> \
  VSAT_USAGE_TRACKING=true \
  REPORT_VIEWER_EMAILS=researcher@example.org \
  REPORT_PSEUDONYMOUS=1
```

## Configuration

| Variable | Default | What it does |
|---|---|---|
| `VSAT_USAGE_TRACKING` | `false` | Turns recording on. When it's off, the edit and preview pages don't load the tracker at all. |
| `REPORT_VIEWER_EMAILS` | *(empty)* | Lists the people who may download the report from the app. Comma-separated and case-insensitive. If it's empty, nobody can. |
| `REPORT_PSEUDONYMOUS` | *(off)* | When `1` or `true`, the download URL always uses pseudonyms in place of emails, whatever the request asks for. It doesn't affect the command-line script. |

Things to know:

- **The database table is created automatically.** The migration that adds
  the `page_activity` table runs when the app starts, as all migrations do.
- **The report only covers activity recorded while `VSAT_USAGE_TRACKING` was
  on.** Nothing earlier can be worked out after the fact. Turning the flag
  off stops new recording but keeps what has already been stored.
- **Report viewers are separate from stewards.** Being in `STEWARD_EMAILS`
  doesn't give someone access to the report, and `REPORT_VIEWER_EMAILS` has no
  `*` wildcard. Each viewer has to be listed by email.
- **Local development.** Put the same variables in `.env` and restart
  `npm run dev:hot`.

See also [environment-variables.md](./environment-variables.md).

### Before you turn it on

Recording is behavioural tracking of named people. Let your authors know
before you turn it on, for example in a privacy notice. If the people reading
the report don't need to know who is who, set `REPORT_PSEUDONYMOUS=1`.

## Getting the report

There are two ways to get the report. Both produce exactly the same CSV.

### From the app (for report viewers)

1. Open `https://<host>/api/report/usage.csv` in a browser.
2. If you aren't signed in, you'll go through the normal magic-link login and
   then come back to the download. On a first login, your account is created
   automatically.
3. The browser downloads a file named something like `vsat-usage-2026-11-13.csv`.

To get pseudonyms in place of emails, open
`https://<host>/api/report/usage.csv?pseudonymous=1` instead. The file name
then ends in `-pseudonymous.csv`. If the deployment sets
`REPORT_PSEUDONYMOUS=1`, you get pseudonyms either way.

To split sessions on a different gap than the default 15 minutes, add
`session-gap=<minutes>`, for example
`https://<host>/api/report/usage.csv?session-gap=5`. Combine it with
`pseudonymous=1` using `&`. The gap is a whole number of minutes, from 1 to
10080 (one week). Anything else gets a 400.

The report is built fresh on each request, so it's always up to date. Every
download is logged as "Usage report downloaded", with the downloader's user
id and whether the report was pseudonymous.

To give someone access, add their email to `REPORT_VIEWER_EMAILS` and send
them the link. To take access away, remove their email. Either way, the
change applies as soon as the app restarts.

### From the command line (for developers)

This route needs database access, but it doesn't use `REPORT_VIEWER_EMAILS` at
all.

**On Heroku**, the build is already on the dyno:

```shell
heroku run --no-tty -a <app> -- node ./dist/build/src/database/report/reportUsage.js --pseudonymous > usage.csv
```

**Locally**, the script reads `.env`. Build it first:

```shell
npx tsc --project tsconfig.server.json
npm run --silent report:usage:local -- --pseudonymous > usage.csv
```

Leave out `--pseudonymous` to get emails. Add `--session-gap <minutes>` to
change the session gap from the default 15 minutes. Use `--silent` with `npm run`,
otherwise npm's banner ends up at the top of the CSV. The script writes only
the CSV to standard output. Errors go to standard error, with a non-zero
exit code. The first line of a good file is the header row.

## Reading the report

| Column | Meaning |
|---|---|
| `user` | The author's email. In a pseudonymous report, it's `user-<id>` instead, e.g. `user-17`. |
| `session` | The author's sessions numbered 1, 2, 3… in time order, e.g. 1 for a practice run and 2 for the experiment that followed. |
| `session-start` | When the session's first activity began, in UTC (ISO 8601, e.g. `2026-12-03T11:16:56Z`). |
| `session-end` | When the session's last recorded activity ended, in UTC. |
| `edit-seconds` | Active seconds on edit story pages in the session, rounded. |
| `preview-seconds` | Active seconds on preview story pages in the session, rounded. |
| `switches` | How many times the author moved from one page to the other in the session. |

### What counts as a session

A session is a run of an author's activity, across all their stories and
tabs, with no break of **15 minutes** or more. After a break that long, the
next activity starts a new session. For example, a practice run, a
20-minute break, then the experiment, is two sessions. A practice run and an
experiment with only a 5-minute break between them is one session. To split
them, get the report with a shorter gap, e.g. `session-gap=3`.

Sessions are worked out from the stored activity each time the report runs.
So:

- **Changing the gap applies to all past activity.** You can get the same
  data with different gaps and compare.
- **The latest session may still be going on.** Its end is the last activity
  recorded so far, and it may grow in a later report.
- **A session's length isn't its active time.** `session-end` minus
  `session-start` includes idle moments and time on other websites, so it's
  usually more than `edit-seconds` plus `preview-seconds`.
- **Session numbers can change with the gap.** A smaller gap can split one
  session into two, which renumbers the author's later sessions.

Time is in UTC. Spreadsheet programs may show it in local time, or as text.

### What counts as active time

Time counts only while both of these are true:

- The page's tab is visible: it's the selected tab, and the window isn't
  minimised.
- The author has used the mouse, keyboard, touch or scrolling in the last
  2 minutes.

So a tab left open overnight doesn't add hours. Once it's been idle for
2 minutes, the clock stops. It starts again on the next interaction.

The totals cover every story and every tab, so time spent with two edit tabs
open isn't counted twice in a way that matters. Only the visible tab counts.

### What counts as a switch

Preview opens in a new tab, so a switch is usually a change of tab. Take
everything an author did in the session, across all stories and tabs, put it
in time order, and count each time the page type changes between edit and
preview. For example:

- edit, then preview, then edit is **2** switches.
- Time on the edit page interrupted only by an idle break, or by a visit to
  another website, is **0** switches.
- Ending one session on preview and starting the next on edit isn't a
  switch in either session.

### Pseudonyms

A pseudonym is built from the author's internal id, so it stays the same
across reports. That means you can compare `user-17` this month with
`user-17` last month. It can only be traced back to a person by someone with
database access.

### Things to bear in mind

- **Only authors with activity are listed.** An author who hasn't used the
  edit or preview pages has no sessions, and so no rows. There's no cohort
  filter in the app, so filter the CSV yourself if you only want some people.
- **Stewards are included.** A steward who opens another author's story is
  recorded under the steward's own account.
- **Some time may be lost.** If a tab crashes or is killed, up to about 30
  seconds of activity can be lost. Browsers that lack `navigator.sendBeacon`
  aren't tracked at all, but all current browsers have it.
- **Some values may start with `'`.** In a value that starts with `=`, `+`,
  `-` or `@`, a leading `'` is added so that spreadsheet programs don't treat
  it as a formula.

## Troubleshooting

| Symptom | Likely cause |
|---|---|
| **403 from the download URL** | You're signed in, but your email isn't in `REPORT_VIEWER_EMAILS`, or the list is empty. Check for typos. Spaces and letter case don't matter. |
| **Sent to the login page every time** | The magic-link login isn't completing. This isn't a usage-report problem. |
| **The CSV has only the header row** | `VSAT_USAGE_TRACKING` isn't on, or nobody has used the edit or preview pages since it was turned on. |
| **Two sessions you expected to be separate are one row** | The break between them was shorter than the session gap. Get the report with a smaller `session-gap`. |
| **400 from the download URL** | `session-gap` isn't a whole number of minutes from 1 to 10080. |
| **The CSV starts with a line like `> vsat@… report:usage`** | You ran `npm run` without `--silent`. |
| **The CLI says `usage: reportUsage.js [--pseudonymous] [--session-gap <minutes>]`** | You passed an unrecognised flag, or a bad `--session-gap`. |

To confirm that recording is working, open a story's edit page with
`VSAT_USAGE_TRACKING=true`. In the browser's developer tools, the Network tab
should show `POST /api/story/<id>/activity` requests returning `204`, about
every 30 seconds while you're active and whenever you switch away from the
tab. You can also look in the database directly:

```sql
select author_id, page, started_at, ended_at
from page_activity
order by id desc
limit 20;
```

### Deleting someone's data

If someone asks for their recorded activity to be removed:

```sql
delete from page_activity where author_id = <id>;
```

## How it works (for developers)

1. **Recording in the browser:**
   - [TrackPageActivity.astro](../src/components/usage/TrackPageActivity.astro)
     is on both pages and renders only when the flag is on.
   - It starts
     [trackPageActivity.ts](../src/domain/usage/client/trackPageActivity.ts),
     which watches visibility and input.
   - The timing rules are in
     [createPageActivityTracker.ts](../src/domain/usage/client/createPageActivityTracker.ts).
     It records activity as *segments* of at most 30 seconds, and sends them
     with `sendBeacon`.
2. **Storing it:**
   - [routeRecordPageActivity.ts](../src/domain/usage/route/routeRecordPageActivity.ts)
     handles `POST /api/story/:storyId/activity`. Only the story's author or a
     steward may post to it.
   - The author is always the signed-in user, never something the browser
     claims.
   - Implausible segments are dropped, for example ones over 60 seconds or
     far in the future.
   - The rest are stored in `page_activity`. Each segment is keyed by
     `(tab_id, seq)`, so a segment that's re-sent is only stored once.
3. **Reporting it:**
   - [getUsageReportInDatabase.ts](../src/domain/usage/getUsageReportInDatabase.ts)
     groups the segments into sessions, then adds them up and counts
     switches with SQL `LAG()`. A segment starts a new session when it
     begins at least the session gap after the *latest end of all the
     author's earlier segments*. That's a running `max(ended_at)`, not the
     previous row's end, because two open tabs give overlapping segments.
   - [toUsageCsv.ts](../src/domain/usage/toUsageCsv.ts) turns the result into
     CSV.
   - Two entry points share it:
     [routeGetUsageReport.ts](../src/domain/usage/route/routeGetUsageReport.ts)
     serves the download URL, gated by
     [isReportViewer.ts](../src/authentication/isReportViewer.ts), and
     [reportUsage.ts](../src/database/report/reportUsage.ts) is the
     command-line script.

The raw segments are kept, and the totals are worked out at report time. So
if what a metric means changes later, for example "only count switches
within the same story", that's a change to the report query, not a data
migration, and it applies to all past data. Sessions work this way: there's
no session table.
