import assert from "node:assert/strict";
import { describe, test } from "node:test";

import toUsageCsv, {
  csvField,
  csvTimestamp,
  pseudonymFor,
} from "@domain/usage/toUsageCsv.js";

const HEADER =
  "user,session,session-start,session-end,edit-seconds,preview-seconds,switches\r\n";

const rows = [
  {
    authorId: 3,
    email: "rich@example.com",
    session: 1,
    sessionStartedAt: new Date("2026-12-03T11:16:56.789Z"),
    sessionEndedAt: new Date("2026-12-03T11:34:29.001Z"),
    editSeconds: 123,
    previewSeconds: 456,
    switches: 855,
  },
  {
    authorId: 3,
    email: "rich@example.com",
    session: 2,
    sessionStartedAt: new Date("2026-12-04T19:12:33.000Z"),
    sessionEndedAt: new Date("2026-12-04T19:19:27.000Z"),
    editSeconds: 1,
    previewSeconds: 3,
    switches: 2,
  },
  {
    authorId: 11,
    email: "emma@example.co.uk",
    session: 1,
    sessionStartedAt: new Date("2026-12-04T08:59:11.000Z"),
    sessionEndedAt: new Date("2026-12-04T09:59:10.000Z"),
    editSeconds: 614,
    previewSeconds: 23,
    switches: 185,
  },
];

describe("toUsageCsv", () => {
  test("a header row, then one row per session, with CRLF line endings", () => {
    assert.equal(
      toUsageCsv(rows, { pseudonymous: false }),
      HEADER +
        "rich@example.com,1,2026-12-03T11:16:56Z,2026-12-03T11:34:29Z,123,456,855\r\n" +
        "rich@example.com,2,2026-12-04T19:12:33Z,2026-12-04T19:19:27Z,1,3,2\r\n" +
        "emma@example.co.uk,1,2026-12-04T08:59:11Z,2026-12-04T09:59:10Z,614,23,185\r\n",
    );
  });

  test("pseudonymous output names authors by a stable id, never by email", () => {
    const csv = toUsageCsv(rows, { pseudonymous: true });

    assert.equal(
      csv,
      HEADER +
        "user-3,1,2026-12-03T11:16:56Z,2026-12-03T11:34:29Z,123,456,855\r\n" +
        "user-3,2,2026-12-04T19:12:33Z,2026-12-04T19:19:27Z,1,3,2\r\n" +
        "user-11,1,2026-12-04T08:59:11Z,2026-12-04T09:59:10Z,614,23,185\r\n",
    );
    assert.ok(!csv.includes("@"));
  });

  test("the pseudonym depends only on the author, not on who else is in the report", () => {
    const alone = toUsageCsv(
      rows.filter(({ authorId }) => authorId === 11),
      { pseudonymous: true },
    );

    assert.ok(alone.includes(`${pseudonymFor(11)},1,`));
  });

  test("no sessions is just the header", () => {
    assert.equal(toUsageCsv([], { pseudonymous: false }), HEADER);
  });
});

describe("csvTimestamp", () => {
  test("ISO 8601 in UTC, to the second, with an explicit Z", () => {
    assert.equal(
      csvTimestamp(new Date("2026-12-03T11:16:56.999+01:00")),
      "2026-12-03T10:16:56Z",
    );
  });
});

describe("csvField", () => {
  test("plain values pass through", () => {
    assert.equal(csvField("rich@example.com"), "rich@example.com");
    assert.equal(csvField(42), "42");
  });

  test("values with commas, quotes or line breaks are quoted", () => {
    assert.equal(csvField("a,b"), '"a,b"');
    assert.equal(csvField('say "hi"'), '"say ""hi"""');
    assert.equal(csvField("two\nlines"), '"two\nlines"');
  });

  test("text a spreadsheet would run as a formula is defused", () => {
    assert.equal(csvField("=HYPERLINK(1)"), "'=HYPERLINK(1)");
    assert.equal(csvField("+1@example.com"), "'+1@example.com");
    assert.equal(csvField("-x@example.com"), "'-x@example.com");
    assert.equal(csvField("@x"), "'@x");
    assert.equal(csvField("=a,b"), `"'=a,b"`);
  });

  test("numbers are never defused, even negative ones", () => {
    assert.equal(csvField(-1), "-1");
  });
});
