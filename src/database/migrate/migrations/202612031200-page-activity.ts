import { type Kysely, sql } from "kysely";

// Append-only log of the time authors actively spend on the edit and preview
// story pages, for usage reporting. Each row is one *segment* of active time
// measured in the browser (tab visible, user not idle). Metrics — total
// seconds per page, number of edit<->preview switches — are derived from these
// raw segments at report time, so a later change to a metric's definition is
// a query change, not a migration.
//
// Deliberately FK-free (like storyEditLog): usage history should outlive the
// story or author it refers to.
const TABLE = "pageActivity";

export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable(TABLE)
    .addColumn("id", "serial", (col) => col.primaryKey())
    .addColumn("author_id", "integer", (col) => col.notNull())
    .addColumn("story_id", "integer", (col) => col.notNull())
    .addColumn("page", "varchar", (col) => col.notNull())
    // random per page load; with seq, makes a re-sent segment idempotent
    .addColumn("tab_id", "varchar", (col) => col.notNull())
    .addColumn("seq", "integer", (col) => col.notNull())
    .addColumn("started_at", "timestamptz", (col) => col.notNull())
    .addColumn("ended_at", "timestamptz", (col) => col.notNull())
    .addColumn("created_at", "timestamptz", (col) =>
      col.notNull().defaultTo(sql`now()`),
    )
    .addUniqueConstraint("page_activity_tab_id_seq_unique", ["tab_id", "seq"])
    .addCheckConstraint(
      "page_activity_page_check",
      sql`page in ('edit', 'preview')`,
    )
    .addCheckConstraint(
      "page_activity_ended_after_started_check",
      sql`ended_at > started_at`,
    )
    .execute();

  await db.schema
    .createIndex("page_activity_author_id_idx")
    .on(TABLE)
    .column("author_id")
    .execute();
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema.dropTable(TABLE).execute();
}
