import { sql } from "drizzle-orm";
import { boolean, index, integer, jsonb, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { organisations, users } from "./tenancy";
import { cohorts } from "./delivery";

/**
 * A cohort's evidentiary checklist (job sheet D130; Roland and Heidi, 15
 * December 2026).
 *
 * An employer claiming a learnership allowance from SARS (IT14SD) or points
 * on its B-BBEE scorecard needs an audit pack: the provider's accreditation,
 * the LEISA, the workplace agreement, payslips, statements of results and
 * more. Some of it the employer holds, some the provider. Curiosa's own
 * checklist ("Curiosa Doc Checklist Programme Start.docx") lists each
 * document with its audit purpose, in sections.
 *
 * The provider uploads its checklist once as a template. For each cohort, an
 * outside person (the employer's SDF or project manager) is sent a link, says
 * who they are, and provides the documents through a page that shows them
 * nothing else. The platform reminds them of what is outstanding and of what
 * falls due later, and removes them when the cohort is archived.
 */

/** Who provides a document: the cohort contact, or the provider itself. */
export const checklistProvider = pgEnum("checklist_provider", ["contact", "provider"]);

/** When a document is wanted. */
export const checklistDue = pgEnum("checklist_due", ["at_start", "during", "at_completion"]);

export const checklistTemplates = pgTable(
  "checklist_templates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    /** The document it was read from. */
    sourceFilename: text("source_filename"),
    /** Read from the document and kept in draft until somebody confirms it once. */
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
    confirmedById: uuid("confirmed_by_id").references(() => users.id, { onDelete: "set null" }),
    retiredAt: timestamp("retired_at", { withTimezone: true }),
    createdById: uuid("created_by_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("checklist_templates_org_idx").on(t.organisationId)],
);

export const checklistTemplateItems = pgTable(
  "checklist_template_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    templateId: uuid("template_id")
      .notNull()
      .references(() => checklistTemplates.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    /** The section heading as the document gives it, "A. Core Enrolment ...". */
    section: text("section").notNull(),
    title: text("title").notNull(),
    /** The document's "Audit Purpose & Notes". */
    purpose: text("purpose").notNull().default(""),
    providedBy: checklistProvider("provided_by").notNull().default("contact"),
    due: checklistDue("due").notNull().default("at_start"),
    /** One for each learner on the cohort, rather than one for the cohort. */
    perLearner: boolean("per_learner").notNull().default(false),
    /** Wanted only when the programme runs as a learnership. */
    learnershipOnly: boolean("learnership_only").notNull().default(false),
  },
  (t) => [index("checklist_template_items_template_idx").on(t.templateId, t.position)],
);

/**
 * The header facts the outside party gives about the cohort, which the
 * platform does not otherwise hold.
 */
export type ChecklistHeader = {
  employerName?: string;
  employerAddress?: string;
  projectManaged?: "yes" | "no";
  funder?: string;
  industryFunded?: "yes" | "no";
  qpFunded?: "yes" | "no";
  learnership?: "yes" | "no";
  constituentQp?: string;
};

/** Who the outside party said they are, on first opening the link. */
export type ChecklistContactDetails = {
  idNumber?: string;
  designation?: string;
  cellNumber?: string;
  companyName?: string;
  capacity?: "project_manager" | "employer";
};

export const cohortChecklists = pgTable(
  "cohort_checklists",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    cohortId: uuid("cohort_id")
      .notNull()
      .references(() => cohorts.id, { onDelete: "cascade" }),
    templateId: uuid("template_id")
      .notNull()
      .references(() => checklistTemplates.id, { onDelete: "restrict" }),
    /** Where the link was sent. */
    contactEmail: text("contact_email").notNull(),
    /** The person, once they have opened the link and said who they are. */
    contactUserId: uuid("contact_user_id").references(() => users.id, { onDelete: "set null" }),
    contactDetails: jsonb("contact_details").$type<ChecklistContactDetails>().notNull().default({}),
    header: jsonb("header").$type<ChecklistHeader>().notNull().default({}),
    contactComments: text("contact_comments"),
    /** The provider's representative who finalised it, and when. */
    finalisedAt: timestamp("finalised_at", { withTimezone: true }),
    finalisedById: uuid("finalised_by_id").references(() => users.id, { onDelete: "set null" }),
    /** When the contact was removed, at the end of the cohort. */
    contactRemovedAt: timestamp("contact_removed_at", { withTimezone: true }),
    createdById: uuid("created_by_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("cohort_checklists_cohort_idx").on(t.cohortId),
    index("cohort_checklists_contact_idx").on(t.contactUserId),
  ],
);

export const checklistEntryStatus = pgEnum("checklist_entry_status", [
  "outstanding",
  "provided",
  "accepted",
  "returned",
  "not_applicable",
]);

/** One document on one cohort's checklist, for the cohort or for one learner. */
export const cohortChecklistEntries = pgTable(
  "cohort_checklist_entries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    checklistId: uuid("checklist_id")
      .notNull()
      .references(() => cohortChecklists.id, { onDelete: "cascade" }),
    itemId: uuid("item_id")
      .notNull()
      .references(() => checklistTemplateItems.id, { onDelete: "cascade" }),
    /** The learner it is for, when the item is per learner. */
    learnerId: uuid("learner_id").references(() => users.id, { onDelete: "cascade" }),
    status: checklistEntryStatus("status").notNull().default("outstanding"),
    /** The cohort files provided against it. */
    fileIds: uuid("file_ids").array().notNull().default([]),
    comment: text("comment"),
    /** The provider's reason for returning it, or note on accepting it. */
    reviewNote: text("review_note"),
    providedAt: timestamp("provided_at", { withTimezone: true }),
    providedById: uuid("provided_by_id").references(() => users.id, { onDelete: "set null" }),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    reviewedById: uuid("reviewed_by_id").references(() => users.id, { onDelete: "set null" }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("cohort_checklist_entries_checklist_idx").on(t.checklistId),
    // One entry per item for the cohort (no learner) or per learner.
    uniqueIndex("cohort_checklist_entries_item_idx").on(
      t.checklistId,
      t.itemId,
      sql`coalesce(${t.learnerId}, '00000000-0000-0000-0000-000000000000'::uuid)`,
    ),
  ],
);

/** The link sent to the outside party. Kept as a hash; it works until the cohort ends. */
export const checklistInvites = pgTable(
  "checklist_invites",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    checklistId: uuid("checklist_id")
      .notNull()
      .references(() => cohortChecklists.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdById: uuid("created_by_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("checklist_invites_token_idx").on(t.tokenHash)],
);
