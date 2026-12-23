import { index, integer, jsonb, pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { organisations, users } from "./tenancy";

/**
 * The programme studio (job sheet D133; Roland and Heidi, 15 December 2026).
 *
 * Builds a whole learning programme (study units, roll-out schedule, handbook,
 * workbooks, summative assessments and their guides, the programme matrix)
 * from the three regulator documents, through the person's own AI extension,
 * and hands the result to the folder import as if it had been uploaded.
 *
 * A project is one programme. Its source documents and the documents built
 * are files in storage; every model answer is kept, so a build that stops is
 * resumed and one rejected document is written again on its own.
 */
export const studioProjects = pgTable(
  "studio_projects",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    saqaId: text("saqa_id"),
    /**
     * reading → units (study units proposed, awaiting approval) → approved →
     * building → built; failed when a step could not finish. A built
     * programme waits for the quality check until `signedOffAt` is set.
     */
    status: text("status").notNull().default("reading"),
    /** The programme record read from the documents (lib/studio/model.ts ProgrammeSource). */
    source: jsonb("source"),
    /** Prefix, cohort name, year and the schedule rules (lib/studio/plan.ts ScheduleRules). */
    settings: jsonb("settings").notNull(),
    /** Documents written so far, of how many, and what failed. */
    done: integer("done").notNull().default(0),
    total: integer("total").notNull().default(0),
    message: text("message"),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    /**
     * Who approved the study units: the subject-matter sign-off (Roland, 15
     * December 2026: the instructional designer builds, Heidi signs off).
     */
    approvedById: uuid("approved_by_id").references(() => users.id, { onDelete: "set null" }),
    /**
     * The quality sign-off of the built programme, after its documents have
     * been read and corrected (Roland, 20 December 2026: "there is supposed
     * to be an approval step between Programme Built and Transfer to the LMS
     * ... A quality checker (in this case Heidi) must check the content").
     * Only a signed-off programme is transferred to the LMS.
     */
    signedOffAt: timestamp("signed_off_at", { withTimezone: true }),
    signedOffById: uuid("signed_off_by_id").references(() => users.id, { onDelete: "set null" }),
    /**
     * The run in progress (23 December 2026). Pressing Build or Continue
     * lets the Studio use that person's own AI extension for this one
     * programme until it is finished or somebody presses Stop, also after
     * they sign out (Roland's decision). `runById` is that permission: no
     * person, no run. Everything else the extension does still ends with the
     * sitting.
     */
    runById: uuid("run_by_id").references(() => users.id, { onDelete: "set null" }),
    /** units or build. */
    runStage: text("run_stage"),
    /** The instructions of a document being written again, by key. */
    runGuidance: jsonb("run_guidance"),
    /** The token clock: when a run that ran out of allowance carries on by itself. */
    resumeAt: timestamp("resume_at", { withTimezone: true }),
    /** Written every minute by the server doing the work, so a run cut off by a restart is seen and taken up again. */
    heartbeatAt: timestamp("heartbeat_at", { withTimezone: true }),
    /** Times in a row it carried on by itself without finishing a piece. */
    runRetries: integer("run_retries").notNull().default(0),
    /** The folder import it was sent to, once sent. */
    ingestJobId: uuid("ingest_job_id"),
    createdById: uuid("created_by_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("studio_projects_org_idx").on(t.organisationId)],
);

export const studioFiles = pgTable(
  "studio_files",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    projectId: uuid("project_id")
      .notNull()
      .references(() => studioProjects.id, { onDelete: "cascade" }),
    /** source: a regulator document uploaded; built: a document the studio wrote. */
    kind: text("kind").notNull(),
    /** The path inside the programme's folder, e.g. "Study Unit 1/CF 118706 SU1 WB1.docx". */
    path: text("path").notNull(),
    storageKey: text("storage_key").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    /**
     * Marked for editing while it was read (Roland, 17 December 2026: "whilst
     * browsing if I see a mistake ... I want to be able to mark the
     * document"). Cleared when the edited copy comes back.
     */
    markedAt: timestamp("marked_at", { withTimezone: true }),
    markedById: uuid("marked_by_id").references(() => users.id, { onDelete: "set null" }),
    /** Last saved to the holding folder for editing. */
    outAt: timestamp("out_at", { withTimezone: true }),
    /**
     * Replaced by a copy edited by hand. A rebuild keeps this copy rather
     * than overwrite somebody's corrections with the model's draft.
     */
    editedAt: timestamp("edited_at", { withTimezone: true }),
    editedById: uuid("edited_by_id").references(() => users.id, { onDelete: "set null" }),
    /** The copy it replaced, kept in storage so a bad upload can be undone. */
    previousStorageKey: text("previous_storage_key"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("studio_files_project_idx").on(t.projectId)],
);

export const studioAnswers = pgTable(
  "studio_answers",
  {
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    projectId: uuid("project_id")
      .notNull()
      .references(() => studioProjects.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    value: jsonb("value").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.projectId, t.key] })],
);
