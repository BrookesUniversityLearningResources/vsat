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

  /** A segment from `from` to `to` seconds after T0. */
  const segment = (seq: number, from: number, to: number) => ({
    seq,
    startedAt: new Date(T0 + from * 1000),
    endedAt: new Date(T0 + to * 1000),
  });

  test("totals seconds per page and counts edit<->preview switches per author", async () => {
    const { log, getDB } = environment;

    const createAuthor = createAuthorInDatabase(log, getDB);
    const record = recordPageActivityInDatabase(log, getDB);
    const getUsageReport = getUsageReportInDatabase(log, getDB);

    const alizon = await createAuthor({
      name: "Alizon",
      email: "alizon@pendle.gb",
    });
    const james = await createAuthor({
      name: "James",
      email: "james@pendle.gb",
    });
    const idle = await createAuthor({ name: "Idle", email: "idle@pendle.gb" });

    const tab = (n: number) =>
      `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

    const recordTab = (
      authorId: number,
      storyId: number,
      page: TrackedPage,
      tabId: string,
      segments: ReturnType<typeof segment>[],
    ) =>
      record({
        authorId,
        storyId,
        page,
        tabId,
        segments: segments as [
          ReturnType<typeof segment>,
          ...ReturnType<typeof segment>[],
        ],
      });

    // Alizon: edit 0–60 (split into two 30 s segments: NOT a switch), then
    // preview 60–70.4, edit 70.4–80, preview (another story, another tab)
    // 100–110.3. Edit tab and preview tab interleave in time.
    await recordTab(alizon.id, 1, "edit", tab(1), [
      segment(0, 0, 30),
      segment(1, 30, 60),
      segment(2, 70.4, 80),
    ]);
    await recordTab(alizon.id, 1, "preview", tab(2), [segment(0, 60, 70.4)]);
    await recordTab(alizon.id, 2, "preview", tab(3), [segment(0, 100, 110.3)]);

    // James only ever previews: no switches
    await recordTab(james.id, 1, "preview", tab(4), [
      segment(0, 0, 20),
      segment(1, 40, 45),
    ]);

    // activity of an author who no longer exists is left out
    await recordTab(999_999, 1, "edit", tab(5), [segment(0, 0, 10)]);

    const report = await getUsageReport();

    assert.deepEqual(
      report.filter(({ authorId }) =>
        [alizon.id, james.id, idle.id].includes(authorId),
      ),
      [
        {
          authorId: alizon.id,
          email: "alizon@pendle.gb",
          editSeconds: 70, // 30 + 30 + 9.6 = 69.6, rounded once
          previewSeconds: 21, // 10.4 + 10.3 = 20.7
          switches: 3, // edit → preview → edit → preview
        },
        {
          authorId: james.id,
          email: "james@pendle.gb",
          editSeconds: 0,
          previewSeconds: 25,
          switches: 0,
        },
        {
          authorId: idle.id,
          email: "idle@pendle.gb",
          editSeconds: 0,
          previewSeconds: 0,
          switches: 0,
        },
      ],
    );

    assert.ok(!report.some(({ authorId }) => authorId === 999_999));

    // ordered by author id
    const ids = report.map(({ authorId }) => authorId);
    assert.deepEqual(
      ids,
      [...ids].sort((a, b) => a - b),
    );
  });
});
