import type { UsageReportRow } from "../../database/schema.js";

export const USAGE_CSV_HEADER = [
  "user",
  "session",
  "session-start",
  "session-end",
  "edit-seconds",
  "preview-seconds",
  "switches",
] as const;

export type UsageCsvOptions = {
  /**
   * Replace each email with `user-<authorId>`. Unlike A, B, C… this label is
   * stable from one report to the next, so reports can be compared over time,
   * but it can't be traced to a person without access to the database.
   */
  pseudonymous: boolean;
};

export const pseudonymFor = (authorId: number) => `user-${authorId}`;

/** ISO 8601 in UTC, to the second: `2026-12-03T11:16:56Z`. */
export const csvTimestamp = (date: Date) =>
  `${date.toISOString().slice(0, 19)}Z`;

/**
 * RFC 4180 quoting, plus a guard against CSV formula injection: a value a
 * spreadsheet would run as a formula (leading = + - @ tab or CR) is prefixed
 * with a single quote. Emails may legally start with some of these.
 */
export function csvField(value: string | number): string {
  let field = String(value);

  if (typeof value === "string" && /^[=+\-@\t\r]/.test(field)) {
    field = `'${field}`;
  }

  return /[",\r\n]/.test(field) ? `"${field.replaceAll('"', '""')}"` : field;
}

/** The usage report as CSV text: a header row, then one row per session. */
export default function toUsageCsv(
  rows: UsageReportRow[],
  { pseudonymous }: UsageCsvOptions,
): string {
  const lines = [
    USAGE_CSV_HEADER.join(","),
    ...rows.map((row) =>
      [
        pseudonymous ? pseudonymFor(row.authorId) : row.email,
        row.session,
        csvTimestamp(row.sessionStartedAt),
        csvTimestamp(row.sessionEndedAt),
        row.editSeconds,
        row.previewSeconds,
        row.switches,
      ]
        .map(csvField)
        .join(","),
    ),
  ];

  // RFC 4180 line endings, with a trailing one
  return `${lines.join("\r\n")}\r\n`;
}
