import parseEmailList from "./parseEmailList.js";
import type { User } from "./types.js";

/**
 * May this user download the usage report? Only if their email is listed in
 * REPORT_VIEWER_EMAILS (comma-separated, case-insensitive).
 *
 * Deliberately stricter than `isStewardUser`: the report holds every author's
 * email and behaviour, so there is no `*` wildcard, no dev cookie override,
 * and stewards are not included automatically. Unset or empty means nobody.
 */
export default function isReportViewer(user?: User | null): boolean {
  if (!user?.email) {
    return false;
  }

  return parseEmailList(process.env.REPORT_VIEWER_EMAILS).includes(
    user.email.toLowerCase(),
  );
}
