import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { competencies, organisations, users } from "./tenancy";
import {
  assessmentCriteria,
  courses,
  curriculumModules,
  curriculumTopicElements,
  exitLevelOutcomes,
  publishStatus,
  qualifications,
  studyUnits,
} from "./curriculum";
import { enrolments } from "./learning";
import { rubrics } from "./rubrics";

export const assessmentType = pgEnum("assessment_type", [
  "quiz",
  "evidence_submission",
  "practical_observation",
  "workplace_logbook",
]);

export const assessmentPurpose = pgEnum("assessment_purpose", [
  "formative",
  "summative",
]);

export const itemType = pgEnum("item_type", [
  "multiple_choice",
  "multiple_response",
  "true_false",
  /**
   * True or false, and say why.
   *
   * A separate type rather than a flag, because it marks differently: the
   * choice can be marked by the engine and the justification cannot, so an
   * item of this kind is always part auto-marked and part human-marked. A
   * learner who guesses correctly and justifies it wrongly has not shown
   * competence, and only a person can see that.
   */
  "true_false_justified",
  "short_answer",
  /** A structured response of several paragraphs, marked against a rubric. */
  "long_answer",
  "numeric",
  "scenario",
  /** Two columns to be paired: prompts on the left, answers on the right. */
  "matching",
  "file_upload",
  "observation_checklist",
]);

/**
 * Which paper an attempt draws.
 *
 * Two written papers exist for the summative — V1 and V2 — so a re-sit is a
 * different paper rather than the same one again. `fixed` gives every attempt
 * the first paper, which is what an ordinary workbook wants.
 */
export const attemptPolicy = pgEnum("attempt_policy", [
  "fixed",
  "rotate",
  "random",
]);

/** How a paper is taken. An oral paper has prompts for the assessor, not items. */
export const paperMode = pgEnum("paper_mode", ["written", "oral"]);

export const competencyOutcome = pgEnum("competency_outcome", [
  "competent",
  "not_yet_competent",
]);

export const submissionStatus = pgEnum("submission_status", [
  "draft",
  "submitted",
  "assessed",
  "moderated",
  "referred_back",
  "finalised",
]);

export const moderationOutcome = pgEnum("moderation_outcome", [
  "endorsed",
  "referred_back",
  "overridden",
]);

export const assessments = pgTable(
  "assessments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    courseId: uuid("course_id").references(() => courses.id, {
      onDelete: "cascade",
    }),
    curriculumModuleId: uuid("curriculum_module_id").references(
      () => curriculumModules.id,
      { onDelete: "set null" },
    ),
    title: text("title").notNull(),
    instructions: text("instructions"),
    type: assessmentType("type").notNull().default("quiz"),
    purpose: assessmentPurpose("purpose").notNull().default("formative"),
    status: publishStatus("status").notNull().default("draft"),

    /** Percentage required to pass an auto-marked assessment. */
    passMark: integer("pass_mark").notNull().default(70),
    maxAttempts: integer("max_attempts"),
    timeLimitMinutes: integer("time_limit_minutes"),

    /** Which paper each attempt draws. See `assessmentPapers`. */
    attemptPolicy: attemptPolicy("attempt_policy").notNull().default("rotate"),

    /**
     * Whether a person opens the sitting for the learner.
     *
     * Almost every sitting is online and unsupervised, and the platform should
     * not imply otherwise. What it records is what it genuinely knows: when
     * the attempt started, how long it took, and — where this is set — who
     * opened it. None of that is proof of anything and none of it is shown as
     * though it were.
     */
    requiresInvigilator: boolean("requires_invigilator").notNull().default(false),

    /**
     * What a learner attests to on handing in. Frozen into each submission, so
     * a year later the record shows what was agreed rather than merely that
     * something was.
     */
    declarationText: text("declaration_text"),

    /**
     * Proportion of this assessment's decisions routed to a moderator, as a
     * fraction.
     *
     * 0.25 is this platform's default, not a figure any authority prescribes.
     * Sampling rates are set by the provider's own assessment and moderation
     * policy, and by whatever the relevant Quality Partner requires of it, so
     * a provider should set this to match their approved policy rather than
     * assume the default is compliant. An externally accredited summative
     * assessment is usually set to 1.0 so every decision is moderated.
     */
    moderationSampleRate: numeric("moderation_sample_rate", {
      precision: 4,
      scale: 3,
    })
      .notNull()
      .default("0.25"),
    /** Newly registered assessors are moderated in full regardless of the rate. */
    moderateAllForNewAssessors: boolean("moderate_all_for_new_assessors")
      .notNull()
      .default(true),

    version: integer("version").notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("assessments_org_idx").on(t.organisationId),
    index("assessments_course_idx").on(t.courseId),
  ],
);

/**
 * The item bank, per step 1 of the Section 9 workflow. Questions are authored
 * against a competency and a criterion, versioned, and reviewed before use —
 * not written ad hoc at the point of assessment.
 */
export const assessmentItems = pgTable(
  "assessment_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    assessmentId: uuid("assessment_id")
      .notNull()
      .references(() => assessments.id, { onDelete: "cascade" }),
    competencyId: uuid("competency_id").references(() => competencies.id, {
      onDelete: "set null",
    }),
    criterionId: uuid("criterion_id").references(() => assessmentCriteria.id, {
      onDelete: "set null",
    }),
    /**
     * The section of a paper this item sits in.
     *
     * Null for an item written straight onto an assessment, which is what a
     * short quiz is and what every assessment authored before papers existed
     * still is. An item with a section belongs to that section's paper.
     */
    sectionId: uuid("section_id").references(() => assessmentSections.id, {
      onDelete: "cascade",
    }),

    type: itemType("type").notNull().default("multiple_choice"),
    stem: text("stem").notNull(),
    /** Answer options for a selected-response item: [{ id, text }]. */
    options: jsonb("options").$type<{ id: string; text: string }[]>(),
    /** Option ids that count as correct. Never sent to a learner's browser. */
    correctOptionIds: jsonb("correct_option_ids").$type<string[]>(),
    /**
     * The left column of a matching item. The right column is `options`, so
     * the pool of answers is shared with every other selected-response type
     * and nothing new has to learn how to render it.
     */
    matchPrompts: jsonb("match_prompts").$type<{ id: string; text: string }[]>(),
    /**
     * Which answer belongs to which prompt: { promptId: optionId }.
     *
     * Held apart from the prompts themselves for the same reason
     * correctOptionIds is held apart from options: the prompts go to the
     * learner's browser and this must not. Putting the answer on the prompt
     * would send the mark scheme with the question.
     */
    correctMatches: jsonb("correct_matches").$type<Record<string, string>>(),
    /** Marking guidance for a human-marked item. */
    markingGuide: text("marking_guide"),
    /**
     * The matrix an assessor marks this against, where it is marked by a
     * person. Prose guidance says what a good answer looks like; a rubric says
     * what each grade of answer looks like, which is what makes two assessors
     * agree.
     */
    rubricId: uuid("rubric_id").references(() => rubrics.id, {
      onDelete: "set null",
    }),
    /**
     * A question's marks. Two decimals, because papers do print 2.5 marks a
     * statement (Curiosa's workbooks, 27 September 2026).
     */
    points: numeric("points", { precision: 6, scale: 2, mode: "number" }).notNull().default(1),
    feedbackCorrect: text("feedback_correct"),
    feedbackIncorrect: text("feedback_incorrect"),
    sortOrder: integer("sort_order").notNull().default(0),
    version: integer("version").notNull().default(1),
    reviewedById: uuid("reviewed_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  },
  (t) => [
    index("assessment_items_assessment_idx").on(t.assessmentId),
    index("assessment_items_org_idx").on(t.organisationId),
    index("assessment_items_criterion_idx").on(t.criterionId),
    index("assessment_items_section_idx").on(t.sectionId),
  ],
);

/** One learner attempt at one assessment. */
export const assessmentSubmissions = pgTable(
  "assessment_submissions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    assessmentId: uuid("assessment_id")
      .notNull()
      .references(() => assessments.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    enrolmentId: uuid("enrolment_id").references(() => enrolments.id, {
      onDelete: "set null",
    }),

    attemptNumber: integer("attempt_number").notNull().default(1),
    status: submissionStatus("status").notNull().default("draft"),

    /** Which paper this attempt drew. Null for a flat quiz with no papers. */
    paperId: uuid("paper_id").references(() => assessmentPapers.id, {
      onDelete: "set null",
    }),

    /**
     * The paper exactly as it was presented: stems, options, marks, sections.
     *
     * An author correcting a question next month must not change the paper a
     * learner already sat. A moderator opening this in six months sees what
     * the learner saw, not what the assessment has since become.
     */
    frozenPaper: jsonb("frozen_paper"),

    /** When the learner started, which is what the clock runs from. */
    startedAt: timestamp("started_at", { withTimezone: true }),
    /** Recorded only where a person actually opened the sitting. */
    invigilatorId: uuid("invigilator_id").references(() => users.id, {
      onDelete: "set null",
    }),

    /**
     * The declaration of authenticity, and the moment it was accepted.
     *
     * The wording is copied in rather than referenced, because the assessment
     * wording may change later. Submission is refused without this.
     */
    declarationText: text("declaration_text"),
    declarationAcceptedAt: timestamp("declaration_accepted_at", {
      withTimezone: true,
    }),
    /**
     * Set when the clock ran out rather than the learner handing in.
     *
     * The work is kept — a dropped connection is not cheating — but nobody
     * attested to it, and the record has to say which of the two happened
     * rather than leaving an assessor to infer it from a missing timestamp.
     */
    closedOnTime: boolean("closed_on_time").notNull().default(false),
    /** Learner responses keyed by item id. Retained in full for audit. */
    responses: jsonb("responses").$type<Record<string, unknown>>(),
    autoScore: numeric("auto_score", { precision: 6, scale: 2 }),
    maxScore: numeric("max_score", { precision: 6, scale: 2 }),

    // Provenance captured at submission, so evidence can be tied to a person,
    // a place and a moment during a regulatory audit.
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    /**
     * When the learner's answers were last written down, submitted or not.
     *
     * Needed because a workbook is worked through across days: the learner
     * is told when their answers were last kept, and an assessor looking at
     * an unfinished one can tell a learner who stopped a fortnight ago from
     * one who was still working an hour before the deadline.
     */
    lastSavedAt: timestamp("last_saved_at", { withTimezone: true }),
    submittedIp: text("submitted_ip"),
    submittedUserAgent: text("submitted_user_agent"),
    gpsLatitude: numeric("gps_latitude", { precision: 9, scale: 6 }),
    gpsLongitude: numeric("gps_longitude", { precision: 9, scale: 6 }),

    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("assessment_submissions_attempt_idx").on(
      t.assessmentId,
      t.userId,
      t.attemptNumber,
    ),
    index("assessment_submissions_org_idx").on(t.organisationId),
    index("assessment_submissions_user_idx").on(t.userId),
  ],
);

/**
 * An uploaded piece of evidence. The SHA-256 hash is written once at upload;
 * if the stored file is ever altered its hash stops matching and the record is
 * flagged, which is what makes the portfolio defensible at audit.
 */
export const evidenceArtifacts = pgTable(
  "evidence_artifacts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    /**
     * Evidence belongs to an assessment submission or to a work experience
     * logbook entry — exactly one, enforced by a check constraint in
     * policies.sql.
     *
     * One store rather than two, because the Portfolio of Evidence is one
     * thing to an external verifier. Splitting it would mean two hashing
     * paths, two download routes and two integrity checks, and the second of
     * each is where the gap appears.
     */
    submissionId: uuid("submission_id").references(
      () => assessmentSubmissions.id,
      { onDelete: "cascade" },
    ),
    logbookEntryId: uuid("logbook_entry_id"),
    criterionId: uuid("criterion_id").references(() => assessmentCriteria.id, {
      onDelete: "set null",
    }),
    /**
     * The question this file answers, where a paper asks for a file. Null for
     * evidence handed in against the whole assessment.
     */
    itemId: uuid("item_id").references(() => assessmentItems.id, {
      onDelete: "set null",
    }),

    filename: text("filename").notNull(),
    storageKey: text("storage_key").notNull(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: bigint("size_bytes", { mode: "number" }).notNull(),
    sha256: text("sha256").notNull(),

    uploadedById: uuid("uploaded_by_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    uploadedAt: timestamp("uploaded_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    uploadedIp: text("uploaded_ip"),
    gpsLatitude: numeric("gps_latitude", { precision: 9, scale: 6 }),
    gpsLongitude: numeric("gps_longitude", { precision: 9, scale: 6 }),

    /** Set when a later integrity check found the stored file altered. */
    integrityFailedAt: timestamp("integrity_failed_at", { withTimezone: true }),

    /**
     * Set when the file has left this server in a cohort archive.
     *
     * The row stays, so the learner's history is complete; only the bytes are
     * elsewhere, in the archive the provider holds. See lib/cohort-archive.ts.
     * No foreign key, because the archive table lives in another schema file
     * and a record of where a file went must outlive any tidying of archives.
     */
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    archiveId: uuid("archive_id"),
  },
  (t) => [
    index("evidence_artifacts_submission_idx").on(t.submissionId),
    index("evidence_artifacts_logbook_entry_idx").on(t.logbookEntryId),
    index("evidence_artifacts_org_idx").on(t.organisationId),
    index("evidence_artifacts_sha256_idx").on(t.sha256),
  ],
);

/**
 * A file the assessor attaches to their feedback: a voice note, a short video
 * or a marked-up document (Curiosa's evaluation checklist, 14 October 2026).
 *
 * Kept apart from evidence_artifacts, which is the learner's Portfolio of
 * Evidence: an assessor's file is not evidence of the learner's competence and
 * must not reach a moderation pack as if it were. The learner sees it once the
 * work is returned to them.
 */
export const feedbackAttachments = pgTable(
  "feedback_attachments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    submissionId: uuid("submission_id")
      .notNull()
      .references(() => assessmentSubmissions.id, { onDelete: "cascade" }),
    filename: text("filename").notNull(),
    storageKey: text("storage_key").notNull(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: bigint("size_bytes", { mode: "number" }).notNull(),
    sha256: text("sha256").notNull(),
    uploadedById: uuid("uploaded_by_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    uploadedAt: timestamp("uploaded_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("feedback_attachments_submission_idx").on(t.submissionId),
    index("feedback_attachments_org_idx").on(t.organisationId),
  ],
);

/**
 * An assessor's judgement, per step 2 of the Section 9 workflow. Immutable
 * once signed: a correction is a new decision, not an edit of this one.
 */
export const assessmentDecisions = pgTable(
  "assessment_decisions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    submissionId: uuid("submission_id")
      .notNull()
      .references(() => assessmentSubmissions.id, { onDelete: "cascade" }),
    assessorId: uuid("assessor_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),

    outcome: competencyOutcome("outcome").notNull(),
    /** Per-criterion judgements: { criterionId: "competent" | "not_yet_competent" }. */
    criterionOutcomes: jsonb("criterion_outcomes").$type<
      Record<string, "competent" | "not_yet_competent">
    >(),
    /**
     * What the marks implied at the time, before the assessor decided.
     *
     * Kept beside the decision so a moderator can see where the assessor
     * departed from the arithmetic and read why. Without it, an override is
     * invisible: the record would show only the judgement that survived.
     */
    criterionProposed: jsonb("criterion_proposed").$type<
      Record<string, "competent" | "not_yet_competent">
    >(),
    /**
     * The assessor's reasoning, per criterion.
     *
     * Marks are not the whole picture. Practical performance, workplace
     * evidence and things seen in a simulation do not reach the platform, and
     * the assessor weighs them before calling competence. This is where that
     * reasoning is written down — which is the difference between a defensible
     * judgement and an unexplained one.
     */
    criterionNotes: jsonb("criterion_notes").$type<Record<string, string>>(),
    score: numeric("score", { precision: 6, scale: 2 }),
    comments: text("comments"),

    /** Assessor's registration number as it stood at the time of the decision. */
    assessorRegistrationNumber: text("assessor_registration_number"),
    signedAt: timestamp("signed_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    signatureHash: text("signature_hash"),
    /** Set when this decision replaces an earlier one after a referral back. */
    supersedesDecisionId: uuid("supersedes_decision_id"),
  },
  (t) => [
    index("assessment_decisions_submission_idx").on(t.submissionId),
    index("assessment_decisions_assessor_idx").on(t.assessorId),
    index("assessment_decisions_org_idx").on(t.organisationId),
  ],
);

/**
 * Internal moderation, per step 3. A database constraint prevents the
 * moderator being the assessor — segregation of duties is enforced by the
 * database, not left to the interface.
 */
export const moderationRecords = pgTable(
  "moderation_records",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    decisionId: uuid("decision_id")
      .notNull()
      .references(() => assessmentDecisions.id, { onDelete: "cascade" }),
    moderatorId: uuid("moderator_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),

    outcome: moderationOutcome("outcome").notNull(),
    /** Why this decision was sampled: random, new assessor, borderline, full. */
    samplingReason: text("sampling_reason").notNull(),
    comments: text("comments"),
    /** Set only when the moderator overrode the assessor's judgement. */
    revisedOutcome: competencyOutcome("revised_outcome"),

    moderatorRegistrationNumber: text("moderator_registration_number"),
    actionedAt: timestamp("actioned_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    signatureHash: text("signature_hash"),
  },
  (t) => [
    index("moderation_records_decision_idx").on(t.decisionId),
    index("moderation_records_org_idx").on(t.organisationId),
  ],
);

/**
 * A moderation queue entry. Created automatically when a decision is signed
 * and the sampling rule selects it, so moderation is a worklist rather than
 * something someone has to remember to do.
 */
export const moderationQueue = pgTable(
  "moderation_queue",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    decisionId: uuid("decision_id")
      .notNull()
      .references(() => assessmentDecisions.id, { onDelete: "cascade" }),
    samplingReason: text("sampling_reason").notNull(),
    assignedModeratorId: uuid("assigned_moderator_id").references(
      () => users.id,
      { onDelete: "set null" },
    ),
    queuedAt: timestamp("queued_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("moderation_queue_decision_idx").on(t.decisionId),
    index("moderation_queue_org_idx").on(t.organisationId),
  ],
);

export const certificates = pgTable(
  "certificates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    enrolmentId: uuid("enrolment_id")
      .notNull()
      .references(() => enrolments.id, { onDelete: "restrict" }),

    /** Public reference used to verify the certificate without logging in. */
    verificationReference: text("verification_reference").notNull(),
    /**
     * The twenty random characters of the reference, without the operator's
     * prefix or the grouping hyphens. Verification matches on this rather than
     * on the printed reference, so a platform that changes its name — or is
     * rebranded for a different operator — cannot invalidate certificates it
     * has already issued. Derived by the database, so it can never drift from
     * the reference it belongs to.
     */
    verificationBody: text("verification_body").generatedAlwaysAs(
      sql`right(replace(verification_reference, '-', ''), 20)`,
    ),
    title: text("title").notNull(),

    /**
     * Whether this certificate carries NQF credits.
     *
     * Raised in Curiosa's enrolment SOP: non-credit-bearing certificates follow
     * a separate route, and are currently prepared outside the platform on
     * three days' notice. Nothing here distinguished them, which meant an
     * attendance certificate and a qualification looked alike on the record -
     * and only one of them belongs in a statutory return.
     *
     * True by default, because the certificates the platform issues today all
     * follow an assessed enrolment. A short course or an attendance
     * certificate is the exception and has to say so.
     */
    creditBearing: boolean("credit_bearing").notNull().default(true),

    /** The specific competencies this certificate attests to, frozen at issue. */
    competenciesAttested: jsonb("competencies_attested")
      .notNull()
      .$type<{ code: string; name: string; level?: string }[]>()
      .default([]),
    issuedAt: timestamp("issued_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    storageKey: text("storage_key"),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    revokedReason: text("revoked_reason"),
    /** Set when the certificate's file has left this server in a cohort archive. */
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    archiveId: uuid("archive_id"),
  },
  (t) => [
    uniqueIndex("certificates_verification_ref_idx").on(t.verificationReference),
    uniqueIndex("certificates_verification_body_idx").on(t.verificationBody),
    index("certificates_org_idx").on(t.organisationId),
    index("certificates_user_idx").on(t.userId),
  ],
);

// ---------------------------------------------------------------------------
// Work Integrated Learning
// ---------------------------------------------------------------------------

/**
 * The agreement that puts a learner in a workplace under a named coach.
 *
 * Work experience happens at an employer, supervised by somebody the
 * employer provides. The curriculum is explicit: "the supervisor must provide
 * coaching and must sign the logbook indicating that the learner has gained
 * adequate exposure". This record is what makes that person identifiable at
 * audit — a signature from an unnamed supervisor attests to nothing.
 *
 * The coach's details are copied here as well as linked. People leave
 * employers; the agreement has to keep saying who signed, in what role, at the
 * time.
 */
export const workplaceAgreements = pgTable(
  "workplace_agreements",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    learnerId: uuid("learner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    coachId: uuid("coach_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    qualificationId: uuid("qualification_id").references(
      () => qualifications.id,
      { onDelete: "set null" },
    ),

    employerName: text("employer_name").notNull(),
    employerAddress: text("employer_address"),
    coachName: text("coach_name").notNull(),
    coachDesignation: text("coach_designation"),
    coachEmail: text("coach_email").notNull(),

    startDate: timestamp("start_date", { withTimezone: false }),
    endDate: timestamp("end_date", { withTimezone: false }),
    endedAt: timestamp("ended_at", { withTimezone: true }),

    createdById: uuid("created_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("workplace_agreements_org_idx").on(t.organisationId),
    index("workplace_agreements_learner_idx").on(t.learnerId),
    index("workplace_agreements_coach_idx").on(t.coachId),
  ],
);

/**
 * Where a work experience logbook has got to.
 *
 * The order matters and the platform enforces it: a learner records what they
 * did, the coach attests to it, and only then does it reach an assessor. A
 * logbook that reached an assessor without a coach's signature is the exact
 * document an external verifier rejects.
 */
export const logbookStatus = pgEnum("logbook_status", [
  "draft",
  "submitted_to_coach",
  "returned_by_coach",
  "coach_signed",
  "accepted_by_assessor",
]);

export const workplaceLogbooks = pgTable(
  "workplace_logbooks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    agreementId: uuid("agreement_id")
      .notNull()
      .references(() => workplaceAgreements.id, { onDelete: "cascade" }),
    learnerId: uuid("learner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** The Work Experience Module this logbook covers. Key named below (D5). */
    curriculumModuleId: uuid("curriculum_module_id").notNull(),

    status: logbookStatus("status").notNull().default("draft"),
    /** The curriculum states a range; the learner records what it took. */
    hoursClaimed: integer("hours_claimed"),

    submittedAt: timestamp("submitted_at", { withTimezone: true }),

    coachSignedAt: timestamp("coach_signed_at", { withTimezone: true }),
    coachComments: text("coach_comments"),
    /**
     * Hash over what was signed — the coach, the logbook, and every entry as
     * it stood. Not a cryptographic signature, which would need a key the
     * coach does not have, but enough that a later edit is detectable rather
     * than deniable.
     */
    coachSignatureHash: text("coach_signature_hash"),

    assessorId: uuid("assessor_id").references(() => users.id, {
      onDelete: "set null",
    }),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),

    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    // Named: the generated name runs past PostgreSQL's 63 characters and the
    // schema push then re-creates it on every deploy (job sheet D5).
    foreignKey({
      name: "workplace_logbooks_curriculum_module_fk",
      columns: [t.curriculumModuleId],
      foreignColumns: [curriculumModules.id],
    }).onDelete("cascade"),
    uniqueIndex("workplace_logbooks_learner_module_idx").on(
      t.learnerId,
      t.curriculumModuleId,
    ),
    index("workplace_logbooks_org_idx").on(t.organisationId),
    index("workplace_logbooks_status_idx").on(t.status),
  ],
);

/**
 * One line of the logbook: a work activity done, a piece of workplace
 * knowledge covered, or a piece of supporting evidence supplied.
 *
 * Generated from the curriculum's own WA / WK / SE lines rather than typed, so
 * a logbook cannot quietly omit a requirement. Evidence files attach through
 * evidence_artifacts, the same store the rest of the Portfolio of Evidence
 * uses.
 */
export const workplaceLogbookEntries = pgTable(
  "workplace_logbook_entries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    logbookId: uuid("logbook_id")
      .notNull()
      .references(() => workplaceLogbooks.id, { onDelete: "cascade" }),
    topicElementId: uuid("topic_element_id").notNull(),

    completed: boolean("completed").notNull().default(false),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    note: text("note"),
  },
  (t) => [
    foreignKey({
      name: "workplace_logbook_entries_topic_element_fk",
      columns: [t.topicElementId],
      foreignColumns: [curriculumTopicElements.id],
    }).onDelete("cascade"),
    uniqueIndex("workplace_logbook_entries_unique_idx").on(
      t.logbookId,
      t.topicElementId,
    ),
    index("workplace_logbook_entries_org_idx").on(t.organisationId),
  ],
);

/**
 * What a workplace coach records about a learner beyond the logbook (Heidi's
 * role specifications, job sheet D52 (8) to (10), 18 November 2026): practical
 * observation checklists and witness testimonies the coach signs, structured
 * feedback on workplace readiness, and messages to the learner's facilitator
 * and assessor. The learner and their staff read them; the assessor takes the
 * signed ones as evidence.
 */
export const coachRecordKind = pgEnum("coach_record_kind", ["observation_checklist", "witness_testimony", "readiness_feedback", "message"]);

export const coachRecords = pgTable(
  "coach_records",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    learnerId: uuid("learner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    coachId: uuid("coach_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    logbookId: uuid("logbook_id").references(() => workplaceLogbooks.id, { onDelete: "set null" }),
    kind: coachRecordKind("kind").notNull(),
    title: text("title").notNull(),
    /**
     * By kind: a checklist's items [{ label, observed, comment }]; readiness
     * ratings { dimension: 1-4 } with a recommendation; a message's recipients.
     */
    details: jsonb("details"),
    /** A testimony's statement, the feedback's comments, a message's text. */
    body: text("body").notNull().default(""),
    witnessName: text("witness_name"),
    witnessRole: text("witness_role"),
    observedOn: date("observed_on"),
    signedAt: timestamp("signed_at", { withTimezone: true }),
    signatureHash: text("signature_hash"),
    /** A message to staff the coach chose to show the learner too (Roland, 19 November 2026). Not shown by default. */
    sharedWithLearner: boolean("shared_with_learner").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("coach_records_org_idx").on(t.organisationId), index("coach_records_learner_idx").on(t.learnerId, t.createdAt)],
);

/**
 * The Statement of Results.
 *
 * The document that admits a learner to the External Integrated Summative
 * Assessment. The qualification document requires the provider to produce one
 * "indicating the final result and the date on which the competence in each
 * module, of each component, was achieved", and the learner presents it, with
 * their identity document, at the assessment centre.
 *
 * Everything it claims is frozen here at issue rather than recomputed when the
 * page is opened. A curriculum can be reimported and a module renamed; the
 * statement a learner is holding must keep saying what it said on the day it
 * was signed, or it is not evidence of anything.
 */
export const statementsOfResults = pgTable(
  "statements_of_results",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    qualificationId: uuid("qualification_id")
      .notNull()
      .references(() => qualifications.id, { onDelete: "cascade" }),
    /**
     * The study unit this statement covers, or null for the whole
     * qualification.
     *
     * Curiosa issues a Statement of Results after *each* study unit, not only
     * at the end of a programme. That was raised against them at a monitoring
     * visit and their own procedures were amended accordingly, so a platform
     * that can only issue at the end cannot follow the procedure it is meant
     * to support.
     *
     * Null is the whole-qualification statement, which is what every statement
     * issued before this column existed was, and what the EISA still needs.
     * Both remain valid and both verify.
     */
    studyUnitId: uuid("study_unit_id").references(() => studyUnits.id, {
      onDelete: "cascade",
    }),

    /** Checkable by an assessment centre without signing in. */
    verificationReference: text("verification_reference").notNull(),
    /** The reference without its operator prefix. See `certificates`. */
    verificationBody: text("verification_body").generatedAlwaysAs(
      sql`right(replace(verification_reference, '-', ''), 20)`,
    ),

    /**
     * The whole statement as issued: learner, qualification, provider, and
     * every module with its result and the date competence was achieved.
     */
    statement: jsonb("statement")
      .notNull()
      .$type<{
        learner: {
          firstName: string;
          lastName: string;
          nationalId: string | null;
        };
        qualification: {
          title: string;
          saqaId: string | null;
          curriculumCode: string | null;
          nqfLevel: number | null;
          totalCredits: number | null;
          assessmentQualityPartner: string | null;
          /**
           * The qualification's own accreditation number as it stood when the
           * statement was issued. Copied rather than looked up, so a statement
           * still says what it was issued under after the number changes.
           */
          accreditationNumber?: string | null;
        };
        /** Present when the statement covers one study unit rather than all. */
        studyUnit?: {
          code: string;
          title: string;
        } | null;
        provider: {
          legalName: string;
          accreditationNumber: string | null;
          /**
           * The address as it stood at issue. The QCTO's own template opens
           * with the provider's letterhead and address, and a statement in
           * somebody's hand must keep saying where it came from after the
           * provider moves.
           */
          address?: string[] | null;
        };
        /**
         * The next External Integrated Summative Assessment as it was
         * scheduled at issue, which the QCTO template asks for by name.
         *
         * Frozen like everything else here: a learner holding a statement that
         * names a date is holding what they were told, even after the sitting
         * is rescheduled. Null when no sitting was on the calendar.
         */
        nextEisa?: { name: string; date: string } | null;
        /**
         * When this statement stops being current.
         *
         * "This SoR is valid for a period of two years from date of issue" -
         * the QCTO template's own words. Stored rather than computed at read
         * time so that a change to the rule cannot silently re-date every
         * statement already in circulation.
         */
        validUntil?: string | null;
        modules: {
          code: string;
          title: string;
          component: string;
          credits: number | null;
          route: string;
          result: string;
          achievedAt: string | null;
        }[];
      }>(),

    issuedById: uuid("issued_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    issuedAt: timestamp("issued_at", { withTimezone: true })
      .notNull()
      .defaultNow(),

    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    revokedReason: text("revoked_reason"),

    /**
     * Not yet released (D108, meeting of 8 December 2026). Every statement
     * issued from 9 December starts here: a person checks the learner's name
     * and ID number against the records and signs it before the learner sees
     * it or anyone can verify it. False for every statement issued before,
     * which were released on issue.
     */
    pendingRelease: boolean("pending_release").notNull().default(false),
    releasedAt: timestamp("released_at", { withTimezone: true }),
    releasedById: uuid("released_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    /**
     * Who signed it and how, copied at release so the statement keeps the
     * signature it was released with after the person replaces theirs.
     */
    signedName: text("signed_name"),
    signedDesignation: text("signed_designation"),
    signatureStorageKey: text("signature_storage_key"),
    signatureMimeType: text("signature_mime_type"),
  },
  (t) => [
    uniqueIndex("statements_of_results_reference_idx").on(
      t.verificationReference,
    ),
    uniqueIndex("statements_of_results_body_idx").on(t.verificationBody),
    index("statements_of_results_org_idx").on(t.organisationId),
    index("statements_of_results_user_idx").on(t.userId),
  ],
);

/**
 * A qualification certificate the learner has received from the body that
 * awards it: for an accredited occupational qualification, the QCTO, after the
 * EISA.
 *
 * Recorded, never issued. The provider issues statements of results and
 * badges; the qualification certificate is not the provider's to issue, and
 * the platform must not imply otherwise. Until 27 September (job sheet D2) the
 * platform had nowhere to say a learner was qualified at all, and the cohort
 * archive, whose rule is "archive once the cohort has its certificates", had
 * nothing to count but certificates the platform had issued itself.
 *
 * The awarding body is text rather than fixed to the QCTO: another provider's
 * qualification can be awarded by another body, and the platform records what
 * the certificate says.
 */
export const qualificationAwards = pgTable(
  "qualification_awards",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    qualificationId: uuid("qualification_id")
      .notNull()
      .references(() => qualifications.id, { onDelete: "cascade" }),

    /** As printed on the certificate. */
    certificateNumber: text("certificate_number").notNull(),
    /** The date on the certificate, not the date it was recorded here. */
    awardedOn: date("awarded_on", { mode: "string" }).notNull(),
    awardedBy: text("awarded_by").notNull().default("QCTO"),
    note: text("note"),

    /**
     * When the certificate reached the learner, and who gave it to them
     * (D126, 9 December 2026). For a skills programme the provider collects
     * the certificates from the QCTO and distributes them (Certification
     * Policy 7.5). Nothing may hold this back for fees owed (7.6), so no
     * payment record is consulted.
     */
    handedOverOn: date("handed_over_on", { mode: "string" }),
    handedOverById: uuid("handed_over_by_id").references(() => users.id, {
      onDelete: "set null",
    }),

    recordedById: uuid("recorded_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    recordedAt: timestamp("recorded_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("qualification_awards_learner_idx").on(
      t.organisationId,
      t.userId,
      t.qualificationId,
    ),
    index("qualification_awards_org_idx").on(t.organisationId),
  ],
);

/**
 * A parallel form of one assessment.
 *
 * The summative for Study Unit 1 exists as V1 and V2: same pass mark, same
 * criteria, same moderation policy, different questions. Modelling them as two
 * papers of one assessment rather than two assessments is what makes a re-sit
 * a second attempt instead of an unrelated event, and what stops the two
 * drifting apart, since everything that governs them is stated once.
 *
 * A third attempt is oral and carries no items of its own: the assessor works
 * from the same sections and criteria and records what was asked and answered.
 */
export const assessmentPapers = pgTable(
  "assessment_papers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    assessmentId: uuid("assessment_id")
      .notNull()
      .references(() => assessments.id, { onDelete: "cascade" }),

    /** "V1", "V2". Shown to the assessor, never to the learner. */
    code: text("code").notNull(),
    mode: paperMode("mode").notNull().default("written"),
    status: publishStatus("status").notNull().default("draft"),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("assessment_papers_code_idx").on(t.assessmentId, t.code),
    index("assessment_papers_org_idx").on(t.organisationId),
  ],
);

/**
 * A section of a paper, with its own mark allocation and its own stimulus.
 *
 * Workbook 1 runs Activity 1.1 at four marks, 1.2 at four and 1.3 at fifty.
 * The summative runs Sections A, B and C at 15, 15 and 70, and Section C opens
 * with a scenario that all four of its questions draw on. A stimulus belongs
 * to the section rather than being repeated on each item, because that is what
 * it is: one piece of context, on screen throughout.
 */
export const assessmentSections = pgTable(
  "assessment_sections",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    paperId: uuid("paper_id")
      .notNull()
      .references(() => assessmentPapers.id, { onDelete: "cascade" }),

    title: text("title").notNull(),
    /** "Select the most appropriate answer for each question." */
    instruction: text("instruction"),
    /** Shared context the items draw on. Stays on screen while answering. */
    stimulus: text("stimulus"),
    /**
     * What the section is worth, as the paper states it. Checked against the
     * marks on its items rather than derived from them, so a paper whose
     * printed total does not match its questions is caught rather than
     * silently corrected.
     */
    markTotal: numeric("mark_total", { precision: 6, scale: 2, mode: "number" }),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [
    index("assessment_sections_paper_idx").on(t.paperId, t.sortOrder),
    index("assessment_sections_org_idx").on(t.organisationId),
  ],
);

/**
 * One learner answer to one question.
 *
 * Replaces holding every answer in a single JSON blob on the submission. The
 * blob is fine for a four-question quiz and wrong for a fifty-mark structured
 * paper marked question by question, where an assessor awards seven of ten on
 * C1 and refers C3 back. It is also what makes autosave per question rather
 * than per paper, so a dropped connection costs one answer and not an
 * afternoon.
 */
export const itemResponses = pgTable(
  "item_responses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    submissionId: uuid("submission_id")
      .notNull()
      .references(() => assessmentSubmissions.id, { onDelete: "cascade" }),
    itemId: uuid("item_id")
      .notNull()
      .references(() => assessmentItems.id, { onDelete: "cascade" }),

    /** Option ids for a selected-response item. */
    selectedOptionIds: jsonb("selected_option_ids").$type<string[]>(),
    /** Written text for a short or long answer. */
    answerText: text("answer_text"),
    /** A number, where the item asks for one. */
    answerNumber: numeric("answer_number", { precision: 14, scale: 4 }),
    /**
     * How the learner paired a matching item: { promptId: optionId }.
     *
     * A prompt left unpaired is simply absent, which is the honest
     * representation: it is not the same as pairing it wrongly, and a report
     * that cannot tell the two apart cannot show whether a learner ran out of
     * time or misunderstood.
     */
    matchedPairs: jsonb("matched_pairs").$type<Record<string, string>>(),

    /** Awarded by the marking engine, where the item can be marked by one. */
    autoMarks: numeric("auto_marks", { precision: 6, scale: 2 }),

    /**
     * What an assessor actually gave, which is the number that counts.
     *
     * An auto-marked item proposes; a person disposes. Keeping both means a
     * moderator can see where an assessor departed from the engine and why,
     * rather than seeing only the figure that survived.
     */
    awardedMarks: numeric("awarded_marks", { precision: 6, scale: 2 }),
    /** Chosen level per rubric dimension: { dimensionId: levelId }. */
    rubricLevels: jsonb("rubric_levels").$type<Record<string, string>>(),
    /** What the learner is told about this answer. */
    assessorComment: text("assessor_comment"),
    /**
     * Why the assessor changed the platform's mark, where they did. Optional,
     * and kept beside both figures so a moderator reads the reason with them.
     */
    overrideReason: text("override_reason"),
    markedById: uuid("marked_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    markedAt: timestamp("marked_at", { withTimezone: true }),

    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("item_responses_unique_idx").on(t.submissionId, t.itemId),
    index("item_responses_org_idx").on(t.organisationId),
  ],
);

/**
 * Which criteria a question evidences.
 *
 * Replaces the single `criterion_id` on an item, which could only ever hold
 * one. Question 1.3.3 of Workbook 1 is tagged IAC0103 and IAC0104, and an item
 * that can claim only one of them makes the alignment matrix under-report
 * coverage — which is what a moderator writes up. The old column stays for
 * now and is read as a fallback, so nothing authored before this loses its
 * tag.
 */
export const assessmentItemCriteria = pgTable(
  "assessment_item_criteria",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    itemId: uuid("item_id")
      .notNull()
      .references(() => assessmentItems.id, { onDelete: "cascade" }),
    criterionId: uuid("criterion_id")
      .notNull()
      .references(() => assessmentCriteria.id, { onDelete: "cascade" }),
  },
  (t) => [
    uniqueIndex("assessment_item_criteria_unique_idx").on(
      t.itemId,
      t.criterionId,
    ),
    index("assessment_item_criteria_item_idx").on(t.itemId),
    index("assessment_item_criteria_org_idx").on(t.organisationId),
  ],
);

/**
 * A facilitator returning a marked workbook.
 *
 * Deliberately its own table rather than a flag on `assessment_decisions`.
 * A workbook is developmental: it prepares a learner for the summative and is
 * not a measurement of competence, so what comes back from one is feedback and
 * never a decision. Keeping the two in separate tables makes that wall
 * structural rather than a condition somebody has to remember to write — there
 * is no path from here to the criterion ledger, because there is no row here
 * that readiness reads.
 *
 * `criteriaOfConcern` is the useful part: which criteria the weak answers
 * cluster around, so the learner knows what to re-read before the summative.
 * It is a diagnosis, not a judgement.
 */
/**
 * A facilitator's comment on one section of a learner's work.
 *
 * `formativeFeedback` already exists and is one comment on a whole submission.
 * That is the right shape for "here is how you did", and the wrong shape for
 * developmental feedback, which is the point of a workbook: a learner needs to
 * know which part was weak, and a single paragraph covering twenty questions
 * cannot say so without being read as a verdict on all of them.
 *
 * So this sits alongside rather than replacing it. The submission-level comment
 * remains the summary; these are attached to the section they refer to, which
 * is where the learner is looking when they read them.
 *
 * Deliberately not per item. Feedback on every question is not feedback, it is
 * marking, and the platform already records an assessor comment against each
 * answer for that. A section is the unit a facilitator actually thinks in.
 */
export const sectionFeedback = pgTable(
  "section_feedback",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    submissionId: uuid("submission_id")
      .notNull()
      .references(() => assessmentSubmissions.id, { onDelete: "cascade" }),
    sectionId: uuid("section_id")
      .notNull()
      .references(() => assessmentSections.id, { onDelete: "cascade" }),
    facilitatorId: uuid("facilitator_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),

    comments: text("comments").notNull(),

    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    // One comment per section per submission, edited rather than appended.
    // A thread of comments on one section reads as a conversation nobody had.
    uniqueIndex("section_feedback_unique_idx").on(t.submissionId, t.sectionId),
    index("section_feedback_submission_idx").on(t.submissionId),
    index("section_feedback_org_idx").on(t.organisationId),
  ],
);

export const formativeFeedback = pgTable(
  "formative_feedback",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    submissionId: uuid("submission_id")
      .notNull()
      .references(() => assessmentSubmissions.id, { onDelete: "cascade" }),
    facilitatorId: uuid("facilitator_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),

    comments: text("comments").notNull(),
    /** Criterion ids the answers suggest are not yet secure. */
    criteriaOfConcern: jsonb("criteria_of_concern").$type<string[]>(),
    /** Marks out of the paper total, for the learner's own information. */
    marksAwarded: numeric("marks_awarded", { precision: 6, scale: 2 }),
    marksAvailable: numeric("marks_available", { precision: 6, scale: 2 }),

    returnedAt: timestamp("returned_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("formative_feedback_submission_idx").on(t.submissionId),
    index("formative_feedback_org_idx").on(t.organisationId),
  ],
);

/**
 * What a programme review decided after a second not-yet-competent result.
 *
 * The rule this exists for: a learner who has been found not yet competent
 * twice is not failed. The step is held, and a programme review is convened
 * with the employer before anything else happens — because by this point the
 * question is rarely "does this person know it" and usually "what has been
 * going on", and the employer is the only party who can answer that.
 *
 * Three outcomes, and only one of them opens an oral attempt. The other two
 * are recorded here just as deliberately: a decision to put somebody back
 * through further learning, or to withdraw them, is the kind of thing that
 * gets agreed in a room and then remembered differently a year later.
 */
export const reassessmentOutcome = pgEnum("reassessment_outcome", [
  "oral_reassessment",
  "further_learning",
  "withdrawn",
]);

export const reassessmentAuthorisations = pgTable(
  "reassessment_authorisations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    assessmentId: uuid("assessment_id")
      .notNull()
      .references(() => assessments.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),

    /** Who convened the review. Never the learner, never the assessor of record. */
    reviewedById: uuid("reviewed_by_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true })
      .notNull()
      .defaultNow(),

    /**
     * Whether the employer was actually consulted, and who by name.
     *
     * Held as a flag and a name rather than assumed from the record existing,
     * because "we discussed it with the employer" is exactly the claim an
     * external verifier will test, and an unnamed employer is not evidence.
     */
    employerConsulted: boolean("employer_consulted").notNull().default(false),
    employerRepresentative: text("employer_representative"),
    employerComments: text("employer_comments"),

    outcome: reassessmentOutcome("outcome").notNull(),
    /** Why. Required, because an unexplained third attempt is indefensible. */
    rationale: text("rationale").notNull(),

    /**
     * The oral attempt this authorisation opened, once it has been started.
     *
     * Set here rather than inferred, so that one authorisation can open one
     * attempt and no more. A third attempt granted twice is not a third
     * attempt.
     */
    submissionId: uuid("submission_id"),

    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    foreignKey({
      name: "reassessment_authorisations_submission_fk",
      columns: [t.submissionId],
      foreignColumns: [assessmentSubmissions.id],
    }).onDelete("set null"),
    index("reassessment_authorisations_subject_idx").on(
      t.assessmentId,
      t.userId,
    ),
    uniqueIndex("reassessment_authorisations_submission_idx").on(t.submissionId),
    index("reassessment_authorisations_org_idx").on(t.organisationId),
  ],
);

/**
 * What was asked and what was answered in an oral assessment.
 *
 * A written attempt leaves its own evidence: the paper, the answers, the
 * marks. An oral attempt leaves nothing unless somebody writes it down, and
 * "the learner was found competent orally" with no record of the exchange is
 * not evidence of anything.
 *
 * The decision itself is not here. It goes through the ordinary assessor
 * decision, against the ordinary criteria, and reaches the criterion ledger by
 * the same route as any other — which is the whole point. This record is the
 * evidence behind that decision, not a parallel route around it.
 */
export const oralAssessmentRecords = pgTable(
  "oral_assessment_records",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    authorisationId: uuid("authorisation_id").notNull(),
    submissionId: uuid("submission_id").notNull(),
    assessorId: uuid("assessor_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),

    conductedAt: timestamp("conducted_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    /** In person, or the video call it was held on. */
    medium: text("medium"),
    /**
     * Who else was in the room.
     *
     * Not required by the platform, because sometimes there genuinely is
     * nobody. Recorded because an oral assessment with no witness is harder to
     * defend at moderation, and the moderator should be able to see which kind
     * this was.
     */
    witnessName: text("witness_name"),

    /** Each question put, the answer given, and which criterion it went to. */
    exchanges: jsonb("exchanges")
      .$type<
        {
          criterionId?: string;
          question: string;
          response: string;
          note?: string;
        }[]
      >()
      .notNull()
      .default(sql`'[]'::jsonb`),

    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    foreignKey({
      name: "oral_assessment_records_authorisation_fk",
      columns: [t.authorisationId],
      foreignColumns: [reassessmentAuthorisations.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "oral_assessment_records_submission_fk",
      columns: [t.submissionId],
      foreignColumns: [assessmentSubmissions.id],
    }).onDelete("cascade"),
    uniqueIndex("oral_assessment_records_submission_idx").on(t.submissionId),
    index("oral_assessment_records_org_idx").on(t.organisationId),
  ],
);

// ---------------------------------------------------------------------------
// FISA: the provider's own final integrated summative assessment
// ---------------------------------------------------------------------------

export const fisaStatus = pgEnum("fisa_status", [
  /** The examiner is still writing it. */
  "draft",
  /** With the moderator, who has not finished. */
  "in_moderation",
  /** Signed off as fit for purpose. Only now may a candidate sit it. */
  "approved",
  /** Superseded or withdrawn. Kept, because it may have been sat. */
  "retired",
]);

export const fisaRole = pgEnum("fisa_role", ["examiner", "moderator"]);

/**
 * A FISA instrument: the paper a provider sets for its own skills programme.
 *
 * Distinct from an EISA and deliberately not folded into it. An EISA is set and
 * administered by the Assessment Quality Partner and the provider only
 * registers learners for a sitting; a FISA is written by the provider's own
 * examiner and moderated by the provider's own moderator. The provider owns the
 * whole chain, which is exactly why the chain has to be evidenced.
 *
 * The pass mark is a percentage, which is worth noticing because nothing else
 * in this platform works that way. Internal competence is every criterion or
 * not yet competent, with no mark to round up to. A FISA is an examination:
 * Curiosa's own template says 70% (56 of 80), and the examiner's report shows a
 * paper with two components scored differently - "Written: 60% and for
 * Practical: Competent".
 */
export const fisaInstruments = pgTable(
  "fisa_instruments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),

    /**
     * The skills programme this assesses.
     *
     * A qualification rather than a course, because the exit level outcomes the
     * moderator maps against belong to the qualification.
     */
    qualificationId: uuid("qualification_id")
      .notNull()
      .references(() => qualifications.id, { onDelete: "cascade" }),

    title: text("title").notNull(),

    /**
     * Versioned, because a paper that has been sat cannot be edited.
     *
     * A second version supersedes rather than replaces: the candidates who sat
     * version 1 sat version 1, and their results have to keep pointing at what
     * they actually answered.
     */
    version: integer("version").notNull().default(1),
    supersedesId: uuid("supersedes_id"),

    status: fisaStatus("status").notNull().default("draft"),

    /** In minutes. The template says "2 hours"; minutes divide cleanly. */
    durationMinutes: integer("duration_minutes"),

    totalMarks: integer("total_marks"),

    /**
     * The percentage a candidate must reach. Curiosa's template says 70%.
     *
     * Null where the component is judged competent or not yet competent rather
     * than scored - which is how the examiner's own report describes the
     * practical half of a two-part paper.
     */
    passMarkPercent: integer("pass_mark_percent"),

    /**
     * A second, practical component judged rather than scored.
     *
     * Held as a flag and a note rather than as a second set of marks, because
     * the template expresses it in words: "Practical: Competent/Not yet
     * competent". Inventing a mark for it would be inventing information.
     */
    hasPracticalComponent: boolean("has_practical_component")
      .notNull()
      .default(false),
    practicalNote: text("practical_note"),

    /** What the moderator thought of it overall. */
    qualityRating: text("quality_rating"),
    qualityMotivation: text("quality_motivation"),
    moderatorComments: text("moderator_comments"),

    /**
     * When the moderator signed it off as fit for purpose, and who.
     *
     * The gate. Until this is set, no candidate may sit this paper - which is
     * the entire point of a *pre*-moderation, and the one rule in this file
     * worth enforcing in the database as well as in the library.
     */
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    approvedById: uuid("approved_by_id").references(() => users.id, {
      onDelete: "set null",
    }),

    /**
     * And then it goes to the QCTO.
     *
     * Curiosa's enrolment procedure, for a skills programme: "Submit two FISA
     * instruments and related documentation to the QCTO for approval." So the
     * moderator's sign-off is not the end of it - internal pre-moderation makes
     * the paper fit for purpose, and the QCTO approves it separately.
     *
     * Recorded rather than enforced. Whether a candidate may sit a paper the
     * QCTO has not yet returned is a regulatory question, and guessing at it
     * would be inventing a rule. The platform shows where each paper stands and
     * leaves the judgement to somebody who knows.
     */
    qctoSubmittedAt: timestamp("qcto_submitted_at", { withTimezone: true }),
    qctoSubmittedById: uuid("qcto_submitted_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    qctoApprovedAt: timestamp("qcto_approved_at", { withTimezone: true }),
    /** Whatever reference the QCTO returns, which is the evidence it happened. */
    qctoReference: text("qcto_reference"),

    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("fisa_instruments_org_idx").on(t.organisationId),
    index("fisa_instruments_qualification_idx").on(t.qualificationId),
  ],
);

/**
 * Who wrote it and who moderated it, and the confidentiality each signed.
 *
 * Both templates in `Design/Templates/` are confidentiality agreements before
 * they are anything else: the examiner and the moderator each undertake not to
 * release the contents. So the agreement is not an attachment to the
 * appointment - it *is* the appointment, and somebody who has not signed one
 * has not been appointed.
 *
 * `userId` is nullable on purpose. A provider may appoint an external examiner
 * who has no account here, and the agreement still has to be recorded against
 * a named person with an identity number.
 */
export const fisaAppointments = pgTable(
  "fisa_appointments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    instrumentId: uuid("instrument_id")
      .notNull()
      .references(() => fisaInstruments.id, { onDelete: "cascade" }),

    role: fisaRole("role").notNull(),

    /** Where they hold an account. Null for somebody brought in from outside. */
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),

    // What both agreements ask for, by name.
    fullName: text("full_name").notNull(),
    idNumber: text("id_number"),
    email: text("email"),
    mobile: text("mobile"),

    /**
     * When they signed. Null means appointed but not yet bound, and the
     * platform will not let them touch the instrument until it is set.
     */
    confidentialitySignedAt: timestamp("confidentiality_signed_at", {
      withTimezone: true,
    }),

    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("fisa_appointments_org_idx").on(t.organisationId),
    /** One examiner and one moderator per instrument. */
    uniqueIndex("fisa_appointments_role_idx").on(t.instrumentId, t.role),
  ],
);

/** An answer to one numbered item on one of the two reports. */
export const fisaChecklistResponses = pgTable(
  "fisa_checklist_responses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    instrumentId: uuid("instrument_id")
      .notNull()
      .references(() => fisaInstruments.id, { onDelete: "cascade" }),

    /** Whose report this answer is on. Both answer the same questions. */
    role: fisaRole("role").notNull(),

    /** "1.1", "5.8" - the number the paper prints. */
    itemCode: text("item_code").notNull(),
    answer: text("answer").notNull(),

    /** The report's own column. Where a "no" is explained, it is explained here. */
    recommendation: text("recommendation"),

    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("fisa_checklist_org_idx").on(t.organisationId),
    uniqueIndex("fisa_checklist_item_idx").on(
      t.instrumentId,
      t.role,
      t.itemCode,
    ),
  ],
);

/**
 * Section 2 of both reports: every exit level outcome, and where it is assessed.
 *
 * The part a monitor actually interrogates, because it is the only place that
 * shows the paper covers the qualification rather than merely looking like an
 * exam. One row per outcome per report.
 *
 * `competenceLevel` is text rather than one of H, M and L. The examiner's own
 * template has "L,H" against a single outcome, and forcing a choice the paper
 * does not force would lose what they meant.
 */
export const fisaOutcomeCoverage = pgTable(
  "fisa_outcome_coverage",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    instrumentId: uuid("instrument_id")
      .notNull()
      .references(() => fisaInstruments.id, { onDelete: "cascade" }),
    role: fisaRole("role").notNull(),

    exitLevelOutcomeId: uuid("exit_level_outcome_id").notNull(),

    /** "Learners should be able to maintain and repair drainage pipes." */
    requiredStandard: text("required_standard"),
    competenceLevel: text("competence_level"),
    /** "1.1 - 2.3", or "SECTION 2". Free text, because the papers are. */
    questionReference: text("question_reference"),
    comment: text("comment"),
    /** The moderator's column: was the required standard actually achieved. */
    standardAchieved: boolean("standard_achieved"),

    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    foreignKey({
      name: "fisa_outcome_coverage_outcome_fk",
      columns: [t.exitLevelOutcomeId],
      foreignColumns: [exitLevelOutcomes.id],
    }).onDelete("cascade"),
    index("fisa_coverage_org_idx").on(t.organisationId),
    uniqueIndex("fisa_coverage_outcome_idx").on(
      t.instrumentId,
      t.role,
      t.exitLevelOutcomeId,
    ),
  ],
);
