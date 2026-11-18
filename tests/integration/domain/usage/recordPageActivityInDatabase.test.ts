import assert from "node:assert/strict";
import { before, describe, test } from "node:test";

import recordPageActivityInDatabase from "@domain/usage/recordPageActivityInDatabase.js";
import {
  getEnvironment,
  type IntegrationTestEnvironment,
} from "tests/integration/getEnvironment";
import createPostgreSqlContainer from "tests/integration/support/container";

describe("recordPageActivityInDatabase", () => {
  let environment: IntegrationTestEnvironment;

  before(async () => {
    const container = await createPostgreSqlContainer().start();

    environment = await getEnvironment(container.getConnectionUri());
  });

  const segment = (seq: number, start: string, end: string) => ({
    seq,
    startedAt: new Date(start),
    endedAt: new Date(end),
  });

  test("records each segment as a row, and a re-sent segment only once", async () => {
    const { log, getDB } = environment;

    const recordPageActivity = recordPageActivityInDatabase(log, getDB);

    const request = {
      authorId: 1,
      storyId: 2,
      page: "edit" as const,
      tabId: "0b8a3f0e-7c55-4c1e-9d3a-1f2e3d4c5b6a",
      segments: [
        segment(0, "2026-11-13T10:00:00Z", "2026-11-13T10:00:30Z"),
        segment(1, "2026-11-13T10:00:30Z", "2026-11-13T10:01:00Z"),
      ] as [ReturnType<typeof segment>, ...ReturnType<typeof segment>[]],
    };

    await recordPageActivity(request);
    // the browser retried: segment 1 again, plus a new segment 2
    await recordPageActivity({
      ...request,
      segments: [
        segment(1, "2026-11-13T10:00:30Z", "2026-11-13T10:01:00Z"),
        segment(2, "2026-11-13T10:01:00Z", "2026-11-13T10:01:20Z"),
      ],
    });

    const rows = await getDB()
      .selectFrom("pageActivity")
      .selectAll()
      .where("tabId", "=", request.tabId)
      .orderBy("seq")
      .execute();

    assert.deepEqual(
      rows.map(({ seq }) => seq),
      [0, 1, 2],
    );
    assert.equal(rows[0]!.authorId, 1);
    assert.equal(rows[0]!.storyId, 2);
    assert.equal(rows[0]!.page, "edit");
    assert.equal(rows[0]!.startedAt.toISOString(), "2026-11-13T10:00:00.000Z");
    assert.ok(rows[0]!.createdAt instanceof Date);
  });

  test("the database refuses an unknown page or a segment that ends before it starts", async () => {
    const { log, getDB } = environment;

    const recordPageActivity = recordPageActivityInDatabase(log, getDB);

    const base = {
      authorId: 1,
      storyId: 2,
      tabId: "5e4d3c2b-1a09-4f8e-8d7c-6b5a49382716",
    };

    await assert.rejects(
      recordPageActivity({
        ...base,
        page: "settings" as never,
        segments: [segment(0, "2026-11-13T10:00:00Z", "2026-11-13T10:00:30Z")],
      }),
    );

    await assert.rejects(
      recordPageActivity({
        ...base,
        page: "preview",
        segments: [segment(1, "2026-11-13T10:00:30Z", "2026-11-13T10:00:00Z")],
      }),
    );
  });
});
