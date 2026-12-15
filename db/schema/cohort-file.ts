import { date, index, integer, jsonb, pgEnum, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { organisations, users } from "./tenancy";
import { studyUnits } from "./curriculum";
import { cohortSessions, cohorts } from "./delivery";

/**
 * What a cohort's file holds that the platform does not already keep
 * elsewhere (job sheet D20). Heidi's example folder of 8 October 2026 has a
 * folder per kind: facilitation plans one per lecture, the induction pack,
 * attendance exports from the meeting software, assessor reports per study
 * unit, programme feedback forms, monitoring reports and correspondence with
 * the QCTO. Everything else in that folder already lives on the platform
 * (enrolment documents, evidence, registers, logbooks) and is shown in the
 * cohort file from where it is, not copied here.
 */
export const cohortFileKind = pgEnum("cohort_file_kind", [
  "facilitation_plan",
  "induction_pack",
  "attendance_export",
  "assessor_report",
  "programme_feedback",
  "monitoring_report",
  "correspondence",
  "other",
  // Minutes of management and staff meetings, which the monitor asks for (D122).
  "meeting_minutes",
  // A document provided against the cohort's evidentiary checklist (D130).
  "audit_pack",
]);

export const cohortFiles = pgTable(
  "cohort_files",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    cohortId: uuid("cohort_id")
      .notNull()
      .references(() => cohorts.id, { onDelete: "cascade" }),
    /** The class session it belongs to: a facilitation plan, an attendance export. */
    sessionId: uuid("session_id").references(() => cohortSessions.id, { onDelete: "set null" }),
    /** The study unit it belongs to: an assessor report, a feedback form. */
    studyUnitId: uuid("study_unit_id").references(() => studyUnits.id, { onDelete: "set null" }),
    kind: cohortFileKind("kind").notNull(),
    title: text("title").notNull(),
    storageKey: text("storage_key").notNull(),
    filename: text("filename").notNull(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    sha256: text("sha256").notNull(),
    uploadedById: uuid("uploaded_by_id").references(() => users.id, { onDelete: "set null" }),
    /**
     * When the file left the server in a cohort archive (lib/cohort-archive.ts),
     * and which. Only the archive that takes the cohort's last learners removes
     * these; earlier archives carry a copy.
     */
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    archiveId: uuid("archive_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("cohort_files_cohort_idx").on(t.organisationId, t.cohortId),
    index("cohort_files_session_idx").on(t.sessionId),
  ],
);

/**
 * A QCTO monitoring visit to a cohort, recorded after it took place (job
 * sheet D122). The instrument ends with a four-point rating of six key
 * monitoring areas and an overall rating that is not their average, then the
 * monitor's recommendations; the next monitor asks what was done about them.
 */
export const monitoringVisits = pgTable(
  "monitoring_visits",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    cohortId: uuid("cohort_id")
      .notNull()
      .references(() => cohorts.id, { onDelete: "cascade" }),
    visitedOn: date("visited_on", { mode: "string" }).notNull(),
    monitorName: text("monitor_name"),
    /** 1 to 4 per area, keyed as lib/monitoring-areas.ts names them; an area not rated is absent. */
    ratings: jsonb("ratings").$type<Record<string, number>>().notNull().default({}),
    overall: integer("overall"),
    recommendations: text("recommendations"),
    response: text("response"),
    respondedOn: date("responded_on", { mode: "string" }),
    respondedById: uuid("responded_by_id").references(() => users.id, { onDelete: "set null" }),
    recordedById: uuid("recorded_by_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("monitoring_visits_cohort_idx").on(t.organisationId, t.cohortId)],
);
