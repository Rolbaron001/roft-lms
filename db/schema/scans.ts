import { integer, jsonb, pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { organisations, users } from "./tenancy";

/**
 * What a scanned document says, page by page (Roland, 24 December 2026).
 *
 * A scan holds pictures of words. The person's own AI extension transcribes
 * the pages once; they are kept here by the file's own hash, so the same file
 * read again (on the confirm step, at the commit, in another programme) costs
 * nothing, and a reading that stopped carries on from the page it reached.
 */
export const scanReadings = pgTable(
  "scan_readings",
  {
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    sha256: text("sha256").notNull(),
    filename: text("filename").notNull(),
    pageCount: integer("page_count").notNull(),
    /** Page number to the words on it. An empty page is an empty string. */
    pages: jsonb("pages").$type<Record<string, string>>().notNull(),
    readById: uuid("read_by_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.organisationId, t.sha256] })],
);
