import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, describe, mock, test } from "node:test";
import routeRecordPageActivity, {
  MAX_SEGMENT_MS,
  plausibleSegments,
} from "@domain/usage/route/routeRecordPageActivity.js";
import express, { type RequestHandler } from "express";
import type { RecordPageActivityInDatabase } from "src/database/schema.js";

const silentLog = {
  debug() {},
  trace() {},
  warn() {},
} as unknown as Parameters<typeof routeRecordPageActivity>[0];

const TAB_ID = "7f1d6a9e-3c1b-4a8e-9f3e-2b6c5d4e3f21";

const at = (iso: string) => new Date(iso);

describe("plausibleSegments", () => {
  const now = at("2026-11-13T12:00:00Z");

  test("keeps a normal segment", () => {
    const segment = {
      seq: 0,
      startedAt: at("2026-11-13T11:59:30Z"),
      endedAt: at("2026-11-13T12:00:00Z"),
    };

    assert.deepEqual(plausibleSegments([segment], now), [segment]);
  });

  test("drops zero-length and negative segments", () => {
    assert.deepEqual(
      plausibleSegments(
        [
          { seq: 0, startedAt: now, endedAt: now },
          { seq: 1, startedAt: now, endedAt: at("2026-11-13T11:59:00Z") },
        ],
        now,
      ),
      [],
    );
  });

  test("keeps a segment of exactly the maximum length, drops a longer one", () => {
    const startedAt = at("2026-11-13T11:50:00Z");
    const exactly = new Date(startedAt.getTime() + MAX_SEGMENT_MS);
    const tooLong = new Date(startedAt.getTime() + MAX_SEGMENT_MS + 1);

    assert.deepEqual(
      plausibleSegments(
        [
          { seq: 0, startedAt, endedAt: exactly },
          { seq: 1, startedAt, endedAt: tooLong },
        ],
        now,
      ).map(({ seq }) => seq),
      [0],
    );
  });

  test("drops a segment ending implausibly far in the future", () => {
    assert.deepEqual(
      plausibleSegments(
        [
          {
            seq: 0,
            startedAt: at("2026-11-13T12:59:30Z"),
            endedAt: at("2026-11-13T13:00:00Z"),
          },
        ],
        now,
      ),
      [],
    );
  });
});

describe("routeRecordPageActivity", () => {
  let server: Server;
  let baseUrl: string;
  let currentUser: { id: number; name: string; email: string } | undefined;
  let recordPageActivity: ReturnType<
    typeof mock.fn<RecordPageActivityInDatabase>
  >;

  before(async () => {
    // stands in for the passport session: req.user is whoever we say it is
    const fakeSession: RequestHandler = (req, _res, next) => {
      req.user = currentUser;
      next();
    };

    const app = express();
    app.use(fakeSession);
    app.use(
      "/api",
      routeRecordPageActivity(silentLog, (request) =>
        recordPageActivity(request),
      ),
    );

    server = await new Promise<Server>((resolve) => {
      const s = app.listen(0, () => resolve(s));
    });
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  after(() => {
    server.close();
  });

  beforeEach(() => {
    currentUser = { id: 7, name: "Alizon Device", email: "alizon@pendle.gb" };
    recordPageActivity = mock.fn<RecordPageActivityInDatabase>(
      async () => undefined,
    );
  });

  const post = (storyId: string, body: unknown) =>
    fetch(`${baseUrl}/api/story/${storyId}/activity`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

  const recentSegment = (seq: number, seconds = 30) => {
    const endedAt = new Date();
    const startedAt = new Date(endedAt.getTime() - seconds * 1000);
    return {
      seq,
      startedAt: startedAt.toISOString(),
      endedAt: endedAt.toISOString(),
    };
  };

  test("records segments against the logged-in user and the story in the path", async () => {
    const response = await post("42", {
      page: "preview",
      tabId: TAB_ID,
      segments: [recentSegment(0), recentSegment(1)],
    });

    assert.equal(response.status, 204);
    assert.equal(recordPageActivity.mock.callCount(), 1);

    const [request] = recordPageActivity.mock.calls[0]!.arguments;
    assert.equal(request.authorId, 7);
    assert.equal(request.storyId, 42);
    assert.equal(request.page, "preview");
    assert.equal(request.tabId, TAB_ID);
    assert.deepEqual(
      request.segments.map(({ seq }) => seq),
      [0, 1],
    );
    assert.ok(request.segments[0].startedAt instanceof Date);
  });

  test("ignores any author or story named in the body", async () => {
    const response = await post("42", {
      authorId: 999,
      storyId: 999,
      page: "edit",
      tabId: TAB_ID,
      segments: [recentSegment(0)],
    });

    assert.equal(response.status, 204);

    const [request] = recordPageActivity.mock.calls[0]!.arguments;
    assert.equal(request.authorId, 7);
    assert.equal(request.storyId, 42);
  });

  test("drops implausible segments and records the rest", async () => {
    const response = await post("42", {
      page: "edit",
      tabId: TAB_ID,
      segments: [recentSegment(0), recentSegment(1, 3600)],
    });

    assert.equal(response.status, 204);

    const [request] = recordPageActivity.mock.calls[0]!.arguments;
    assert.deepEqual(
      request.segments.map(({ seq }) => seq),
      [0],
    );
  });

  test("records nothing, successfully, when every segment is implausible", async () => {
    const response = await post("42", {
      page: "edit",
      tabId: TAB_ID,
      segments: [recentSegment(0, 3600)],
    });

    assert.equal(response.status, 204);
    assert.equal(recordPageActivity.mock.callCount(), 0);
  });

  test("rejects an anonymous request with 401", async () => {
    currentUser = undefined;

    const response = await post("42", {
      page: "edit",
      tabId: TAB_ID,
      segments: [recentSegment(0)],
    });

    assert.equal(response.status, 401);
    assert.equal(recordPageActivity.mock.callCount(), 0);
  });

  for (const [description, body] of [
    [
      "an unknown page",
      { page: "settings", tabId: TAB_ID, segments: [recentSegment(0)] },
    ],
    [
      "a tab id that isn't a UUID",
      { page: "edit", tabId: "tab-1", segments: [recentSegment(0)] },
    ],
    ["no segments", { page: "edit", tabId: TAB_ID, segments: [] }],
    [
      "a negative seq",
      { page: "edit", tabId: TAB_ID, segments: [recentSegment(-1)] },
    ],
  ] as const) {
    test(`rejects ${description} with 400`, async () => {
      const response = await post("42", body);

      assert.equal(response.status, 400);
      assert.equal(recordPageActivity.mock.callCount(), 0);
    });
  }

  test("responds 500 when the database write fails", async () => {
    recordPageActivity = mock.fn<RecordPageActivityInDatabase>(async () => {
      throw new Error("connection lost");
    });

    const response = await post("42", {
      page: "edit",
      tabId: TAB_ID,
      segments: [recentSegment(0)],
    });

    assert.equal(response.status, 500);
  });
});
