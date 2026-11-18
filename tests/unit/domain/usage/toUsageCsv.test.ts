import assert from "node:assert/strict";
import { describe, test } from "node:test";

import toUsageCsv, {
  csvField,
  pseudonymFor,
} from "@domain/usage/toUsageCsv.js";

const rows = [
  {
    authorId: 3,
    email: "rich@example.com",
    editSeconds: 123,
    previewSeconds: 456,
    switches: 855,
  },
  {
    authorId: 11,
    email: "emma@example.co.uk",
    editSeconds: 614,
    previewSeconds: 23,
    switches: 185,
  },
];

describe("toUsageCsv", () => {
  test("a header row, then one row per author, with CRLF line endings", () => {
    assert.equal(
      toUsageCsv(rows, { pseudonymous: false }),
      "user,edit-seconds,preview-seconds,switches\r\n" +
        "rich@example.com,123,456,855\r\n" +
        "emma@example.co.uk,614,23,185\r\n",
    );
  });

  test("pseudonymous output names authors by a stable id, never by email", () => {
    const csv = toUsageCsv(rows, { pseudonymous: true });

    assert.equal(
      csv,
      "user,edit-seconds,preview-seconds,switches\r\n" +
        "user-3,123,456,855\r\n" +
        "user-11,614,23,185\r\n",
    );
    assert.ok(!csv.includes("@"));
  });

  test("the pseudonym depends only on the author, not on who else is in the report", () => {
    const alone = toUsageCsv([rows[1]!], { pseudonymous: true });

    assert.ok(alone.includes(`${pseudonymFor(11)},614,23,185`));
  });

  test("no authors is just the header", () => {
    assert.equal(
      toUsageCsv([], { pseudonymous: false }),
      "user,edit-seconds,preview-seconds,switches\r\n",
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
