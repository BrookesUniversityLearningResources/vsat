import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import {
  after,
  afterEach,
  before,
  beforeEach,
  describe,
  test,
} from "node:test";
import assertIsReportViewerHandler from "@authentication/assertIsReportViewerHandler.js";
import isReportViewer from "@authentication/isReportViewer.js";
import routeGetUsageReport from "@domain/usage/route/routeGetUsageReport.js";
import express, { type RequestHandler } from "express";
import type {
  GetUsageReportInDatabase,
  UsageReportOptions,
  UsageReportRow,
} from "src/database/schema.js";

const silentLog = {
  debug() {},
  info() {},
  trace() {},
  warn() {},
} as unknown as Parameters<typeof routeGetUsageReport>[0];

type TestUser = { id: number; name: string; email: string };

const VIEWER: TestUser = { id: 1, name: "Viewer", email: "Viewer@Study.org" };
const AUTHOR: TestUser = { id: 2, name: "Author", email: "author@example.com" };

const ROWS: UsageReportRow[] = [
  {
    authorId: 2,
    email: "author@example.com",
    session: 1,
    sessionStartedAt: new Date("2026-12-03T11:16:56Z"),
    sessionEndedAt: new Date("2026-12-03T11:34:29Z"),
    editSeconds: 61,
    previewSeconds: 12,
    switches: 4,
  },
];

let previousViewerEmails: string | undefined;

beforeEach(() => {
  previousViewerEmails = process.env.REPORT_VIEWER_EMAILS;
  process.env.REPORT_VIEWER_EMAILS = " viewer@study.org , other@study.org ";
});

afterEach(() => {
  if (previousViewerEmails === undefined) {
    delete process.env.REPORT_VIEWER_EMAILS;
  } else {
    process.env.REPORT_VIEWER_EMAILS = previousViewerEmails;
  }
});

describe("isReportViewer", () => {
  test("a listed email, matched case-insensitively", () => {
    assert.equal(isReportViewer(VIEWER), true);
  });

  test("an unlisted email", () => {
    assert.equal(isReportViewer(AUTHOR), false);
  });

  test("nobody, when the list is unset or empty", () => {
    delete process.env.REPORT_VIEWER_EMAILS;
    assert.equal(isReportViewer(VIEWER), false);

    process.env.REPORT_VIEWER_EMAILS = " , ";
    assert.equal(isReportViewer(VIEWER), false);
  });

  test("no wildcard: `*` matches nobody", () => {
    process.env.REPORT_VIEWER_EMAILS = "*";
    assert.equal(isReportViewer(VIEWER), false);
  });

  test("stewards are not report viewers automatically", () => {
    const previousStewards = process.env.STEWARD_EMAILS;
    process.env.STEWARD_EMAILS = AUTHOR.email;
    try {
      assert.equal(isReportViewer(AUTHOR), false);
    } finally {
      if (previousStewards === undefined) {
        delete process.env.STEWARD_EMAILS;
      } else {
        process.env.STEWARD_EMAILS = previousStewards;
      }
    }
  });

  test("no user", () => {
    assert.equal(isReportViewer(undefined), false);
  });
});

describe("routeGetUsageReport", () => {
  let server: Server;
  let baseUrl: string;
  let currentUser: TestUser | undefined;
  let forcePseudonymous = false;
  let getUsageReport: GetUsageReportInDatabase;

  // rebuilt per request so forcePseudonymous can vary between tests
  const app = express();
  app.use(((req, _res, next) => {
    req.user = currentUser;
    next();
  }) as RequestHandler);
  app.use("/api", (req, res, next) =>
    routeGetUsageReport(
      silentLog,
      (options) => getUsageReport(options),
      { forcePseudonymous },
      assertIsReportViewerHandler(silentLog),
    )(req, res, next),
  );

  before(async () => {
    server = await new Promise<Server>((resolve) => {
      const s = app.listen(0, () => resolve(s));
    });
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  after(() => {
    server.close();
  });

  beforeEach(() => {
    currentUser = VIEWER;
    forcePseudonymous = false;
    getUsageReport = async () => ROWS;
  });

  const CSV_HEADER =
    "user,session,session-start,session-end,edit-seconds,preview-seconds,switches\r\n";
  const SESSION = "1,2026-12-03T11:16:56Z,2026-12-03T11:34:29Z,61,12,4";

  const get = (query = "") => fetch(`${baseUrl}/api/report/usage.csv${query}`);

  test("a report viewer gets the CSV as an uncached download", async () => {
    const response = await get();

    assert.equal(response.status, 200);
    assert.equal(
      response.headers.get("content-type"),
      "text/csv; charset=utf-8",
    );
    assert.match(
      response.headers.get("content-disposition") ?? "",
      /^attachment; filename="vsat-usage-\d{4}-\d{2}-\d{2}\.csv"$/,
    );
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(
      await response.text(),
      `${CSV_HEADER}author@example.com,${SESSION}\r\n`,
    );
  });

  test("?pseudonymous=1 replaces emails with stable pseudonyms", async () => {
    const response = await get("?pseudonymous=1");

    assert.equal(response.status, 200);
    assert.match(
      response.headers.get("content-disposition") ?? "",
      /-pseudonymous\.csv"$/,
    );
    assert.equal(await response.text(), `${CSV_HEADER}user-2,${SESSION}\r\n`);
  });

  test("REPORT_PSEUDONYMOUS forces pseudonyms even when not asked for", async () => {
    forcePseudonymous = true;

    const body = await (await get("?pseudonymous=0")).text();

    assert.ok(body.includes(`user-2,${SESSION}`));
    assert.ok(!body.includes("@"));
  });

  test("sessions are split on a 15 minute gap unless ?session-gap= says otherwise", async () => {
    const asked: UsageReportOptions[] = [];
    getUsageReport = async (options) => {
      asked.push(options);
      return ROWS;
    };

    assert.equal((await get()).status, 200);
    assert.equal((await get("?session-gap=5")).status, 200);

    assert.deepEqual(asked, [
      { sessionGapMinutes: 15 },
      { sessionGapMinutes: 5 },
    ]);
  });

  test("a session gap that isn't a whole number of minutes from 1 to a week is a 400", async () => {
    let built = false;
    getUsageReport = async () => {
      built = true;
      return ROWS;
    };

    for (const gap of ["0", "-5", "1.5", "abc", String(7 * 24 * 60 + 1)]) {
      assert.equal(
        (await get(`?session-gap=${encodeURIComponent(gap)}`)).status,
        400,
        gap,
      );
    }

    assert.equal(built, false);
  });

  test("an author who isn't a report viewer is refused, and the report is never built", async () => {
    currentUser = AUTHOR;
    let built = false;
    getUsageReport = async () => {
      built = true;
      return ROWS;
    };

    const response = await get();

    assert.equal(response.status, 403);
    assert.equal(built, false);
  });

  test("everyone is refused when no report viewers are configured", async () => {
    delete process.env.REPORT_VIEWER_EMAILS;

    assert.equal((await get()).status, 403);
  });

  test("an anonymous request is refused", async () => {
    currentUser = undefined;

    assert.equal((await get()).status, 401);
  });

  test("a database failure is a 500, not a partial CSV", async () => {
    getUsageReport = async () => {
      throw new Error("connection lost");
    };

    const response = await get();

    assert.equal(response.status, 500);
    assert.notEqual(response.headers.get("content-type"), "text/csv");
  });
});
