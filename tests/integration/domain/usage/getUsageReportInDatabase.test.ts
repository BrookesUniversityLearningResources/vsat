import assert from "node:assert/strict";
import { before, describe, test } from "node:test";

import createAuthorInDatabase from "@domain/author/createAuthorInDatabase.js";
import getUsageReportInDatabase from "@domain/usage/getUsageReportInDatabase.js";
import recordPageActivityInDatabase from "@domain/usage/recordPageActivityInDatabase.js";
import type { TrackedPage } from "@domain/usage/types.js";
import {
  getEnvironment,
  type IntegrationTestEnvironment,
} from "tests/integration/getEnvironment";
import createPostgreSqlContainer from "tests/integration/support/container";

describe("getUsageReportInDatabase", () => {
  let environment: IntegrationTestEnvironment;

  before(async () => {
    const container = await createPostgreSqlContainer().start();

    environment = await getEnvironment(container.getConnectionUri());
  });

  const T0 = Date.parse("2026-11-13T10:00:00.000Z");
  const MINUTE = 60;

  const at = (seconds: number) => new Date(T0 + seconds * 1000);

  /** A segment from `from` to `to` seconds after T0. */
  const segment = (seq: number, from: number, to: number) => ({
    seq,
    startedAt: at(from),
    endedAt: at(to),
  });

  type Segment = ReturnType<typeof segment>;

  let nextTab = 0;
  const newTab = () =>
    `00000000-0000-4000-8000-${String(++nextTab).padStart(12, "0")}`;

  const setUp = () => {
    const { log, getDB } = environment;

    const createAuthor = createAuthorInDatabase(log, getDB);
    const record = recordPageActivityInDatabase(log, getDB);
    const getUsageReport = getUsageReportInDatabase(log, getDB);

    const recordTab = (
      authorId: number,
      storyId: number,
      page: TrackedPage,
      segments: Segment[],
    ) =>
      record({
        authorId,
        storyId,
        page,
        tabId: newTab(),
        segments: segments as [Segment, ...Segment[]],
      });

    return { createAuthor, recordTab, getUsageReport };
  };

  test("within one session: totals seconds per page and counts edit<->preview switches", async () => {
    const { createAuthor, recordTab, getUsageReport } = setUp();

    const alizon = await createAuthor({
      name: "Alizon",
      email: "alizon@pendle.gb",
    });
    const james = await createAuthor({
      name: "James",
      email: "james@pendle.gb",
    });
    const idle = await createAuthor({ name: "Idle", email: "idle@pendle.gb" });

    // Alizon: edit 0–60 (split into two 30 s segments: NOT a switch), then
    // preview 60–70.4, edit 70.4–80, preview (another story, another tab)
    // 100–110.3. Edit tab and preview tab interleave in time.
    await recordTab(alizon.id, 1, "edit", [
      segment(0, 0, 30),
      segment(1, 30, 60),
      segment(2, 70.4, 80),
    ]);
    await recordTab(alizon.id, 1, "preview", [segment(0, 60, 70.4)]);
    await recordTab(alizon.id, 2, "preview", [segment(0, 100, 110.3)]);

    // James only ever previews: no switches
    await recordTab(james.id, 1, "preview", [
      segment(0, 0, 20),
      segment(1, 40, 45),
    ]);

    // activity of an author who no longer exists is left out
    await recordTab(999_999, 1, "edit", [segment(0, 0, 10)]);

    const report = await getUsageReport({ sessionGapMinutes: 15 });

    assert.deepEqual(
      report.filter(({ authorId }) =>
        [alizon.id, james.id, idle.id].includes(authorId),
      ),
      [
        {
          authorId: alizon.id,
          email: "alizon@pendle.gb",
          session: 1,
          sessionStartedAt: at(0),
          sessionEndedAt: at(110.3),
          editSeconds: 70, // 30 + 30 + 9.6 = 69.6, rounded once
          previewSeconds: 21, // 10.4 + 10.3 = 20.7
          switches: 3, // edit → preview → edit → preview
        },
        {
          authorId: james.id,
          email: "james@pendle.gb",
          session: 1,
          sessionStartedAt: at(0),
          sessionEndedAt: at(45),
          editSeconds: 0,
          previewSeconds: 25,
          switches: 0,
        },
        // Idle has no sessions, so no row
      ],
    );

    assert.ok(!report.some(({ authorId }) => authorId === 999_999));

    // ordered by author id, then session
    const keys = report.map(({ authorId, session }) => ({ authorId, session }));
    assert.deepEqual(
      keys,
      [...keys].sort(
        (a, b) => a.authorId - b.authorId || a.session - b.session,
      ),
    );
  });

  test("a gap of at least the session gap starts a new session; a shorter one doesn't", async () => {
    const { createAuthor, recordTab, getUsageReport } = setUp();

    const author = await createAuthor({
      name: "Practice then experiment",
      email: "sessions@pendle.gb",
    });

    // session 1: edit 0–30, preview 30–40
    // gap of 14m59s (under 15 min): still session 1, preview 15m39s–15m49s
    // gap of exactly 15 min: session 2, preview then edit
    await recordTab(author.id, 1, "edit", [segment(0, 0, 30)]);
    await recordTab(author.id, 1, "preview", [
      segment(0, 30, 40),
      segment(1, 40 + 15 * MINUTE - 1, 50 + 15 * MINUTE - 1),
    ]);

    const s2 = 50 + 30 * MINUTE - 1; // 15 min after session 1's last end
    await recordTab(author.id, 2, "preview", [segment(0, s2, s2 + 20)]);
    await recordTab(author.id, 2, "edit", [segment(0, s2 + 20, s2 + 25)]);

    const rows = (await getUsageReport({ sessionGapMinutes: 15 })).filter(
      ({ authorId }) => authorId === author.id,
    );

    assert.deepEqual(
      rows.map(({ email: _, authorId: __, ...row }) => row),
      [
        {
          session: 1,
          sessionStartedAt: at(0),
          sessionEndedAt: at(50 + 15 * MINUTE - 1),
          editSeconds: 30,
          previewSeconds: 20,
          switches: 1, // edit → preview; the idle gap isn't a switch
        },
        {
          session: 2,
          sessionStartedAt: at(s2),
          sessionEndedAt: at(s2 + 25),
          editSeconds: 5,
          previewSeconds: 20,
          // session 1 ended on preview and session 2 starts on preview; only
          // preview → edit inside session 2 counts
          switches: 1,
        },
      ],
    );

    // a longer gap merges everything back into one session, and the change
    // of page across the old boundary now counts
    const merged = (await getUsageReport({ sessionGapMinutes: 60 })).filter(
      ({ authorId }) => authorId === author.id,
    );

    assert.deepEqual(
      merged.map(({ session, editSeconds, previewSeconds, switches }) => ({
        session,
        editSeconds,
        previewSeconds,
        switches,
      })),
      [{ session: 1, editSeconds: 35, previewSeconds: 40, switches: 2 }],
    );
  });

  test("a long segment in another tab bridges what would otherwise be a gap", async () => {
    const { createAuthor, recordTab, getUsageReport } = setUp();

    const author = await createAuthor({
      name: "Two tabs",
      email: "tabs@pendle.gb",
    });

    // With a 1 minute gap: an edit tab active 0–50 s, a preview tab 10–20 s,
    // then edit again at 100 s. Measured from the previous row's end (20 s)
    // that's a 80 s gap, but the author was active until 50 s, so the real
    // gap is 50 s: one session.
    await recordTab(author.id, 1, "edit", [
      segment(0, 0, 50),
      segment(1, 100, 110),
    ]);
    await recordTab(author.id, 1, "preview", [segment(0, 10, 20)]);

    const rows = (await getUsageReport({ sessionGapMinutes: 1 })).filter(
      ({ authorId }) => authorId === author.id,
    );

    assert.deepEqual(
      rows.map(({ session, sessionStartedAt, sessionEndedAt }) => ({
        session,
        sessionStartedAt,
        sessionEndedAt,
      })),
      [{ session: 1, sessionStartedAt: at(0), sessionEndedAt: at(110) }],
    );
  });
});
