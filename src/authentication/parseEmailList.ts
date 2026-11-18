/**
 * Parse a comma-separated list of emails, as found in role env vars such as
 * STEWARD_EMAILS: trimmed, lowercased, blanks dropped.
 */
export default function parseEmailList(raw: string | undefined): string[] {
  return (
    raw
      ?.split(",")
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean) ?? []
  );
}
