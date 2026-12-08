import { index, integer, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { organisations, users } from "./tenancy";
import { studyUnits } from "./curriculum";
import { courseSteps } from "./delivery";

/**
 * The provider's library of learning material: videos, diagrams, recordings,
 * slides and documents a learner views on a study unit's page or downloads.
 *
 * Roland, 5 October 2026: material "can initially be uploaded through the
 * Study Unit, but the same material might be relevant to different Study
 * Units (over time) and would therefore make more sense to link the same
 * material housed in a library to different units". So an item is stored
 * once and linked to as many study units as use it. Heidi, the same day:
 * learners must be able to download it, so a ranger with no signal can watch
 * it later.
 *
 * A learner reaches an item only through a study unit they are on, and only
 * once the unit (or the step it is released with) is open to them.
 */
export const libraryItems = pgTable(
  "library_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    description: text("description"),
    /** What the file is, from its contents: video, image, audio, document, slides… */
    kind: text("kind").notNull(),
    /**
     * The file's details. Empty for a YouTube video (D46, 24 November 2026),
     * which is played from YouTube and has no file here.
     */
    storageKey: text("storage_key"),
    filename: text("filename"),
    mimeType: text("mime_type"),
    sizeBytes: integer("size_bytes"),
    sha256: text("sha256"),
    /** A YouTube video's identifier (lib/youtube.ts), in place of a file. */
    youtubeId: text("youtube_id"),
    uploadedById: uuid("uploaded_by_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("library_items_org_idx").on(t.organisationId)],
);

/** One library item used by one study unit. */
export const libraryLinks = pgTable(
  "library_links",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    itemId: uuid("item_id")
      .notNull()
      .references(() => libraryItems.id, { onDelete: "cascade" }),
    studyUnitId: uuid("study_unit_id")
      .notNull()
      .references(() => studyUnits.id, { onDelete: "cascade" }),
    /**
     * Released together with this step, so it reaches a cohort on that step's
     * date or hand release. Null: with the study unit's first step.
     */
    releaseWithStepId: uuid("release_with_step_id").references(() => courseSteps.id, { onDelete: "set null" }),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("library_links_item_unit_idx").on(t.itemId, t.studyUnitId),
    index("library_links_unit_idx").on(t.studyUnitId),
    index("library_links_org_idx").on(t.organisationId),
  ],
);

/**
 * The regulator library (job sheet D119, 8 December 2026): the QCTO's own
 * policies, guidelines, templates, forms and circulars.
 *
 * Roland, 8 December: "One of the critical roles of the library is that the
 * documents are used to guide the functionality of the LMS." So each entry
 * says what in the platform it governs, and a provider's staff can open the
 * rule the platform is following.
 *
 * The one table with no organisation_id, on purpose: these documents are the
 * same for every provider, so the platform keeps one copy rather than one per
 * tenant. Every signed-in session may read it; the application role cannot
 * write it at all (db/policies.sql, section 2a), so only the platform owner,
 * through the owner connection, adds or replaces a document.
 *
 * They are genuine QCTO documents shown as what they are. The rule against a
 * QCTO or SAQA logo is about what the platform produces: nothing it generates
 * may be mistaken for a document from either body (Roland, 8 December).
 */
export const regulatorDocuments = pgTable(
  "regulator_documents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Who issued it: QCTO, SAQA, DHET, DoEL, STATSSA, or the platform's own summary. */
    issuer: text("issuer").notNull().default("QCTO"),
    /** policy, guideline, template, form, circular, reference or summary. */
    kind: text("kind").notNull(),
    title: text("title").notNull(),
    /** The issuer's own reference or revision, where the document carries one. */
    reference: text("reference"),
    /** The date on the document, as `yyyy-mm-dd`, where it gives one. */
    issuedOn: text("issued_on"),
    description: text("description"),
    /** What in the platform follows this document, in a sentence. */
    governs: text("governs"),
    filename: text("filename").notNull(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    storageKey: text("storage_key").notNull(),
    /** SHA-256 of the bytes; also how a reload recognises a file already held. */
    contentHash: text("content_hash").notNull(),
    /** current, or superseded once a newer edition replaces it. */
    status: text("status").notNull().default("current"),
    /** The edition this one replaced. */
    supersedesId: uuid("supersedes_id"),
    /**
     * The words inside the file, for searching the library (lib/document-text.ts).
     * Empty when the file has none to read (a scan, a workbook); null until read.
     */
    searchText: text("search_text"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("regulator_documents_hash_idx").on(t.contentHash)],
);
