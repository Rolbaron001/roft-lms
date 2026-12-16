import {
  boolean,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { liveClassMethod, organisations, users } from "./tenancy";
import {
  courses,
  curriculumModules,
  lessons,
  programmeDocuments,
  qualifications,
  studyUnits,
} from "./curriculum";
import { assessmentDecisions, assessments } from "./assessment";

/**
 * The spine: the one ordered list a learner walks through a course.
 *
 * Before this, a course held sections and lessons in one list and assessments
 * in another, with no position between them. There was no single answer to
 * "what comes next", which is exactly what gating needs — so the ordering and
 * the gates live here, in one sequence, rather than being inferred from two.
 *
 * A step points at exactly one thing. Which one is named by `kind`, and a
 * check constraint in db/policies.sql enforces that precisely that column is
 * set — the same one-owner pattern the evidence store uses, for the same
 * reason: a row that claims to be two things is a row nothing can reason
 * about.
 */
export const stepKind = pgEnum("step_kind", [
  /** A lesson to work through. */
  "lesson",
  /** An assessment to sit, formative or summative. */
  "assessment",
  /** A document to read or download — a theory guide, a roadmap. */
  "document",
  /**
   * A work experience module, evidenced by a signed logbook. The step names
   * the module; the learner's own logbook is found from that and from them.
   */
  "workplace",
]);

/**
 * How a step is released.
 *
 * `sequential` is a convenience that means "the step before this one on the
 * spine", so an author does not write the obvious prerequisite by hand. It is
 * not a separate mechanism: it is evaluated as though that prerequisite had
 * been written, under the rule named in `sequentialRule`.
 */
export const stepRelease = pgEnum("step_release", [
  "open",
  "sequential",
  "prerequisites",
]);

/**
 * What "completed" has to mean for a prerequisite to be satisfied.
 *
 * These are deliberately five and not one. A workbook is developmental: it
 * prepares a learner for the summative and is not a measurement of competence,
 * so the gate between one workbook and the next is `submitted` and cannot be
 * `competent` — there is no competence decision to wait for. Competence is
 * measured by the summative, and it is what opens the next study unit.
 */
export const prerequisiteRule = pgEnum("prerequisite_rule", [
  /** Viewed. Enough for a reading step. */
  "opened",
  /** Handed in. The workbook-to-workbook rule. */
  "submitted",
  /** A facilitator has returned feedback. Stronger, still not a decision. */
  "reviewed",
  /** An assessor judged a summative competent and moderation has settled. */
  "competent",
  /** A logbook signed by the coach and accepted by an assessor. */
  "signed_off",
]);

export const courseSteps = pgTable(
  "course_steps",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    courseId: uuid("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),

    kind: stepKind("kind").notNull(),

    // Exactly one of these four is set, matching `kind`.
    lessonId: uuid("lesson_id").references(() => lessons.id, {
      onDelete: "cascade",
    }),
    assessmentId: uuid("assessment_id").references(() => assessments.id, {
      onDelete: "cascade",
    }),
    programmeDocumentId: uuid("programme_document_id").references(
      () => programmeDocuments.id,
      { onDelete: "cascade" },
    ),
    curriculumModuleId: uuid("curriculum_module_id").references(
      () => curriculumModules.id,
      { onDelete: "cascade" },
    ),

    /** Shown to the learner. Falls back to the target's own title when null. */
    title: text("title"),
    /** One line of context above the step. */
    guidance: text("guidance"),

    release: stepRelease("release").notNull().default("sequential"),
    /** Which rule `sequential` applies to the step before this one. */
    sequentialRule: prerequisiteRule("sequential_rule")
      .notNull()
      .default("opened"),

    /**
     * A step held shut until a date, and closed after one. Set per course for
     * now; when cohorts arrive these are derived from the cohort's start so
     * one change moves every date for everyone in it.
     */
    availableFrom: timestamp("available_from", { withTimezone: true }),
    availableUntil: timestamp("available_until", { withTimezone: true }),

    /**
     * A step a learner may skip. Optional steps still appear and can still be
     * worked, but they gate nothing and do not hold anyone up.
     */
    optional: integer("optional").notNull().default(0),

    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("course_steps_course_idx").on(t.courseId, t.sortOrder),
    index("course_steps_org_idx").on(t.organisationId),
    index("course_steps_lesson_idx").on(t.lessonId),
    index("course_steps_assessment_idx").on(t.assessmentId),
  ],
);

/**
 * What a step waits for.
 *
 * Prerequisites are ANDed: every one must be satisfied. A group of them may be
 * marked with the same `anyOfGroup` label, and then any one of that group is
 * enough — for genuinely equivalent alternatives, not as a way to soften a
 * gate that should have been written differently.
 */
export const courseStepPrerequisites = pgTable(
  "course_step_prerequisites",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    stepId: uuid("step_id")
      .notNull()
      .references(() => courseSteps.id, { onDelete: "cascade" }),
    /** The step that must be satisfied first. */
    requiredStepId: uuid("required_step_id")
      .notNull()
      .references(() => courseSteps.id, { onDelete: "cascade" }),
    rule: prerequisiteRule("rule").notNull(),
    /** Prerequisites sharing a label satisfy the step if any one of them does. */
    anyOfGroup: text("any_of_group"),
  },
  (t) => [
    uniqueIndex("course_step_prerequisites_unique_idx").on(
      t.stepId,
      t.requiredStepId,
      t.rule,
    ),
    index("course_step_prerequisites_step_idx").on(t.stepId),
    index("course_step_prerequisites_org_idx").on(t.organisationId),
  ],
);

/**
 * A named exception for a named learner.
 *
 * Real programmes need them: a learner joins late, a workbook is lost, an
 * assessor is on leave. What matters is that an exception is visible. It is
 * written to the audit log, shown on the learner's record and listed in the
 * moderation pack, because an exception nobody can see is indistinguishable
 * from a broken gate.
 */
export const stepOverrides = pgTable(
  "step_overrides",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    stepId: uuid("step_id")
      .notNull()
      .references(() => courseSteps.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),

    /** Required. An override without a reason is not an override, it is a hole. */
    reason: text("reason").notNull(),
    grantedById: uuid("granted_by_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    grantedAt: timestamp("granted_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    /** Set when it is withdrawn, rather than deleted, so the record survives. */
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (t) => [
    index("step_overrides_step_user_idx").on(t.stepId, t.userId),
    index("step_overrides_org_idx").on(t.organisationId),
  ],
);

/**
 * That a learner opened a step.
 *
 * Lessons record completion of their own and assessments record submissions,
 * but neither answers "has this learner looked at it yet" for a step that is
 * only a document to read. Rather than infer opening from four different
 * places — and get it wrong for the one kind that has nowhere to look — every
 * step records it here, uniformly.
 *
 * A document step gated on `opened` and with no way to record an open would
 * hold every step after it shut for ever, which is the failure this exists to
 * prevent.
 */
export const stepProgress = pgTable(
  "step_progress",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    stepId: uuid("step_id")
      .notNull()
      .references(() => courseSteps.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    openedAt: timestamp("opened_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("step_progress_unique_idx").on(t.stepId, t.userId),
    index("step_progress_org_idx").on(t.organisationId),
  ],
);

/**
 * An uploaded document waiting for a person to confirm what was read out of it.
 *
 * The pipeline never commits what it parses. A parser that gets question
 * three's correct answer wrong produces confidently wrong marking, and nobody
 * finds out until a moderator does — or until a learner appeals. So the parse
 * lands here as a proposal, with everything it could not work out listed
 * beside it, and somebody holding `assessment:author` accepts responsibility
 * for it before any of it becomes an assessment.
 *
 * The source files are kept and hashed even after a successful commit, so a
 * dispute about what a question said is settled against the file the author
 * wrote rather than against the platform's reading of it.
 */
export const captureJobs = pgTable(
  "capture_jobs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),

    /** The learner's copy, and the answer guide beside it. */
    paperFilename: text("paper_filename").notNull(),
    paperStorageKey: text("paper_storage_key").notNull(),
    paperSha256: text("paper_sha256").notNull(),
    guideFilename: text("guide_filename"),
    guideStorageKey: text("guide_storage_key"),
    guideSha256: text("guide_sha256"),

    /**
     * The qualification this material belongs to, chosen at upload.
     *
     * Named rather than guessed from the filename: the criteria a question
     * evidences are looked up against this qualification's curriculum, and
     * getting it from a filename would mean a typo silently tagging questions
     * to the wrong programme.
     */
    qualificationId: uuid("qualification_id").references(() => qualifications.id, {
      onDelete: "cascade",
    }),

    /** What the filename said, under this tenant's own naming convention. */
    classified: jsonb("classified").$type<Record<string, string | null>>(),

    /** The parsed structure, exactly as proposed. */
    proposal: jsonb("proposal").notNull(),
    /** Everything the parser could not work out, for the review screen. */
    problems: jsonb("problems").$type<string[]>().notNull(),

    uploadedById: uuid("uploaded_by_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    uploadedAt: timestamp("uploaded_at", { withTimezone: true })
      .notNull()
      .defaultNow(),

    /** Who took responsibility for it, and when. Null until confirmed. */
    committedById: uuid("committed_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    committedAt: timestamp("committed_at", { withTimezone: true }),
    /** The paper this became, once committed. */
    paperId: uuid("paper_id"),
  },
  (t) => [
    index("capture_jobs_org_idx").on(t.organisationId),
    index("capture_jobs_sha_idx").on(t.paperSha256),
  ],
);

/**
 * A named group working through a programme together, on a schedule.
 *
 * Before this the platform enrolled individuals, and a facilitator setting
 * dates set them learner by learner — which drifts the moment anything moves.
 * A cohort has one start date, and every step's window is expressed as an
 * offset from it. Moving the start by a week moves every date for everyone in
 * the group, once.
 */
export const cohortStatus = pgEnum("cohort_status", [
  "planned",
  "running",
  "finished",
  "cancelled",
]);

export const monitoringVisitStatus = pgEnum("monitoring_visit_status", [
  "not_scheduled",
  "scheduled",
  "conducted",
  /** Been and gone, with findings the provider still has to answer. */
  "findings_outstanding",
  "closed",
]);

export const cohorts = pgTable(
  "cohorts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),

    /**
     * The course this cohort walks: one course or one study unit. Null for a
     * cohort that walks a whole qualification, which names it below instead.
     */
    courseId: uuid("course_id").references(() => courses.id, { onDelete: "cascade" }),
    /**
     * The qualification a cohort walks end to end: every study unit of it, on
     * one schedule. Roland, 5 October 2026: "I would prefer that both options
     * exist", a cohort for one study unit or for the whole qualification,
     * because providers and their clients run learning both ways.
     */
    qualificationId: uuid("qualification_id").references(() => qualifications.id, { onDelete: "cascade" }),
    /**
     * How material reaches the cohort. "scheduled": on the schedule's dates or
     * the facilitator's hand. "open": everything at once, for learners who
     * study independently (Roland, 5 October 2026).
     */
    releaseMode: text("release_mode").notNull().default("scheduled"),

    /** "HRM Officer 2026 Intake 1". */
    name: text("name").notNull(),
    /** Short reference used on registers and returns. */
    code: text("code"),

    /**
     * The date everything else is measured from. Held as a date rather than a
     * timestamp: a cohort starts on a day, in the provider's own week, and
     * pinning it to an instant only invites time-zone arguments.
     */
    startDate: date("start_date").notNull(),
    endDate: date("end_date"),

    facilitatorId: uuid("facilitator_id").references(() => users.id, {
      onDelete: "set null",
    }),
    status: cohortStatus("status").notNull().default("planned"),

    /**
     * Proof that this cohort has been paid for.
     *
     * Curiosa's enrolment procedure opens with it: the process "kicks in once
     * the client has been invoiced and proof of payment has been received".
     * The client, note, not the learner - a company buys places for a group
     * and one payment covers the lot.
     *
     * Roland, 15 September: it can be either. A cohort a client paid for is
     * settled here; a learner paying their own way supplies a proof of payment
     * document against themselves instead. So a learner is covered if their
     * cohort is paid for, or if they are, and the platform asks both questions
     * rather than insisting on one shape of business.
     *
     * Reported, never enforced. A coordinator may have very good reasons to
     * enrol somebody while the payment clears, and a platform that refuses
     * would be telling a provider how to run its own commercial relationships.
     */
    invoicedAt: timestamp("invoiced_at", { withTimezone: true }),
    paymentReceivedAt: timestamp("payment_received_at", {
      withTimezone: true,
    }),
    /** Their reference, so it can be matched to what finance holds. */
    paymentReference: text("payment_reference"),
    /**
     * The client the cohort is trained for: the company that booked and paid
     * for the places. Recorded with the payment and shown on the tracker
     * (Heidi's life cycle, D99). Null for learners paying their own way.
     */
    clientName: text("client_name"),
    paymentRecordedById: uuid("payment_recorded_by_id").references(
      () => users.id,
      { onDelete: "set null" },
    ),

    /**
     * The external assessment dates a provider plans a cohort around.
     *
     * Both matter and they are months apart: there are only three assessment
     * dates a year and registration closes about three months ahead, so a
     * cohort that misses the registration date waits for the next cycle. Held
     * on the cohort because that is the unit the provider registers, and shown
     * on the tracker so the window is visible before it closes rather than
     * after.
     */
    eisaRegistrationDate: date("eisa_registration_date"),
    eisaDate: date("eisa_date"),
    /** "No EISA dates available", "Awaiting rewrite date", and so on. */
    eisaNote: text("eisa_note"),
    /**
     * The accreditation number of the assessment centre where this cohort's
     * learners sit the EISA: LEISA column AM, which the QCTO requires once a
     * learner's Statement of Results is issued (job sheet D114). Per cohort,
     * because a cohort is entered at one centre.
     */
    assessmentCentreCode: text("assessment_centre_code"),
    /**
     * How the provider prepared the cohort for the EISA, as the LEISA's
     * column AN codes it: "4" training and assessment, "5" e-learning. Null
     * is "4", the ordinary case. A learner admitted through RPL is coded from
     * the RPL record instead (lib/leisa-readiness.ts).
     */
    eisaPreparation: text("eisa_preparation"),
    /**
     * The mock EISA score, as a percentage, at or above which a learner is
     * ready; below it they need remediation (Heidi's life cycle, D99). Set
     * per cohort, because each programme's mock is its own instrument.
     */
    mockPassMark: integer("mock_pass_mark").notNull().default(50),

    /**
     * How many learners the client booked places for. The cohort is fully
     * enrolled when this many are on it (Heidi's life cycle, D99:
     * "enrolled_count == expected_count"). Null: as many as are on it.
     */
    expectedLearners: integer("expected_learners"),

    /**
     * When the cohort was activated: the moment its learners are given access
     * to the material, and are sent the welcome with the induction (Heidi's
     * life cycle, D99, stage 4). Until then nothing on the cohort opens to
     * its learners. Cohorts that had started before 5 December 2026 were
     * given their start date, so nobody already learning lost access.
     */
    activatedAt: timestamp("activated_at", { withTimezone: true }),
    activatedById: uuid("activated_by_id").references(() => users.id, { onDelete: "set null" }),

    /**
     * Whether the quality council has been to look at this cohort, and when.
     *
     * Kept per cohort rather than per provider because that is how it is
     * asked: a monitoring visit examines a cohort's records, and the answer
     * "yes, on another programme, two years ago" is not the answer to the
     * question.
     */
    monitoringVisitStatus: monitoringVisitStatus("monitoring_visit_status")
      .notNull()
      .default("not_scheduled"),
    monitoringVisitDate: date("monitoring_visit_date"),
    monitoringVisitNote: text("monitoring_visit_note"),

    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("cohorts_course_idx").on(t.courseId),
    index("cohorts_org_idx").on(t.organisationId),
  ],
);

/**
 * A programme's roll-out schedule, kept as the template its cohorts are
 * drafted from (meeting of 3 December 2026, job sheet D95). One a programme:
 * the qualification a cohort walks whole, or the course it walks. Reading a
 * new schedule for the programme replaces it. `content` is what the
 * spreadsheet said, with its own dates; each cohort moves them to its start
 * date (lib/rollout-template-shape.ts). `gaps` names what the spreadsheet did
 * not say.
 */
export const rolloutTemplates = pgTable(
  "rollout_templates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    qualificationId: uuid("qualification_id").references(() => qualifications.id, { onDelete: "cascade" }),
    courseId: uuid("course_id").references(() => courses.id, { onDelete: "cascade" }),
    filename: text("filename").notNull(),
    content: jsonb("content").notNull(),
    gaps: jsonb("gaps").$type<string[]>().notNull().default([]),
    createdById: uuid("created_by_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("rollout_templates_org_idx").on(t.organisationId),
    index("rollout_templates_qualification_idx").on(t.qualificationId),
    index("rollout_templates_course_idx").on(t.courseId),
  ],
);

/**
 * Why a learner is no longer in a cohort.
 *
 * Two outcomes the client tracks separately and the platform could not tell
 * apart, because both were recorded as nothing more than a date. A transferred
 * learner is still in training somewhere and their record follows them; one
 * who left is gone, and the QCTO is told something different about each.
 */
export const departureReason = pgEnum("departure_reason", [
  /** Moved to another cohort. */
  "transferred",
  /** Left the programme. */
  "left",
]);

/**
 * A facilitator's announcement to a cohort (Heidi's role specifications,
 * job sheet D52 (1), 17 November 2026). Kept, so the cohort and its learners
 * can read every one again; delivered through the notifications.
 */
export const cohortAnnouncements = pgTable(
  "cohort_announcements",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    cohortId: uuid("cohort_id")
      .notNull()
      .references(() => cohorts.id, { onDelete: "cascade" }),
    authorId: uuid("author_id").references(() => users.id, { onDelete: "set null" }),
    subject: text("subject").notNull(),
    body: text("body").notNull(),
    /** Sent by email as well as in the platform. */
    emailed: boolean("emailed").notNull().default(false),
    postedAt: timestamp("posted_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("cohort_announcements_org_idx").on(t.organisationId), index("cohort_announcements_cohort_idx").on(t.cohortId, t.postedAt)],
);

/**
 * A Moderation Report, which the moderator completes and signs off (Heidi's
 * role specifications, job sheet D52 (4) and (5), 17 November 2026). For a
 * cohort or a qualification; its figures are drafted from the moderation done,
 * its findings and recommendations are the moderator's. Signing it snapshots
 * the moderated decisions it covers (moderation_report_decisions), and those
 * are locked: no further decision or moderation on them, ready for the
 * external verifier.
 */
export const moderationReports = pgTable(
  "moderation_reports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    qualificationId: uuid("qualification_id").references(() => qualifications.id, { onDelete: "cascade" }),
    cohortId: uuid("cohort_id").references(() => cohorts.id, { onDelete: "cascade" }),
    moderatorId: uuid("moderator_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    title: text("title").notNull(),
    findings: text("findings").notNull().default(""),
    recommendations: text("recommendations").notNull().default(""),
    /** The figures as they stood when it was signed. */
    summary: jsonb("summary"),
    moderatorRegistrationNumber: text("moderator_registration_number"),
    signedAt: timestamp("signed_at", { withTimezone: true }),
    signatureHash: text("signature_hash"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("moderation_reports_org_idx").on(t.organisationId), index("moderation_reports_scope_idx").on(t.qualificationId, t.cohortId)],
);

export const moderationReportDecisions = pgTable(
  "moderation_report_decisions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    // Foreign keys named below: the generated names run past PostgreSQL's
    // 63 characters (tests/constraint-names.test.ts).
    organisationId: uuid("organisation_id").notNull(),
    reportId: uuid("report_id").notNull(),
    decisionId: uuid("decision_id").notNull(),
  },
  (t) => [
    foreignKey({ name: "moderation_report_decisions_organisation_fk", columns: [t.organisationId], foreignColumns: [organisations.id] }).onDelete("cascade"),
    foreignKey({ name: "moderation_report_decisions_report_fk", columns: [t.reportId], foreignColumns: [moderationReports.id] }).onDelete("cascade"),
    foreignKey({ name: "moderation_report_decisions_decision_fk", columns: [t.decisionId], foreignColumns: [assessmentDecisions.id] }).onDelete("cascade"),
    index("moderation_report_decisions_org_idx").on(t.organisationId),
    uniqueIndex("moderation_report_decisions_pair_idx").on(t.reportId, t.decisionId),
    index("moderation_report_decisions_decision_idx").on(t.decisionId),
  ],
);

export const cohortMembers = pgTable(
  "cohort_members",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    cohortId: uuid("cohort_id")
      .notNull()
      .references(() => cohorts.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),

    joinedAt: timestamp("joined_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    /** Set rather than deleted, so a register a year old still reads true. */
    leftAt: timestamp("left_at", { withTimezone: true }),
    /**
     * Why they left, which the tracker needs and a date cannot say.
     *
     * The client records "Transferred" and "Left the programme" as different
     * things, and they are: a transferred learner is still in training
     * somewhere and their record follows them, while one who left is gone.
     * Reported to the QCTO differently too. Null on a row written before this
     * column existed, and on anybody still in the cohort.
     */
    departureReason: departureReason("departure_reason"),

    /**
     * This learner's own induction, when it is not the cohort's.
     *
     * Heidi, 9 September: a learner joining after the cohort starts "needs
     * their own induction, their own enrolment form, and their own LEISA
     * submitted alongside the cohort's". The statutory clock runs from the
     * induction date, so for a late joiner it runs from a different day to
     * everybody else's - and the deadline is therefore per learner, not per
     * cohort.
     *
     * Null for anybody inducted with the cohort, which is the ordinary case;
     * the cohort's own induction session answers for them.
     */
    inductionOn: date("induction_on"),

    /*
     * The learner's way through the external assessment (Heidi's life cycle,
     * D99): what the platform cannot know for itself and a person records.
     * Eligibility, standing and induction are worked out from what it holds
     * (lib/cohort-lifecycle.ts); these three are the facts from outside.
     */
    /** Entered for the EISA: "submitted" to the quality partner, then "confirmed" by it. */
    eisaRegistration: text("eisa_registration"),
    eisaRegistrationOn: date("eisa_registration_on"),
    /**
     * The candidate registration number the assessment quality partner gives
     * the learner on accepting the entry (QCTO EISA brochure; D124, 9
     * December 2026). The learner quotes it at the assessment centre.
     */
    eisaCandidateNumber: text("eisa_candidate_number"),
    /** The mock EISA, as a percentage, with the facilitator's note on remediation. */
    mockScore: integer("mock_score"),
    mockOn: date("mock_on"),
    mockNote: text("mock_note"),
    /** The external result: "competent" or "not_yet_competent". Dropping out is the departure above. */
    finalOutcome: text("final_outcome"),
    finalOutcomeOn: date("final_outcome_on"),
  },
  (t) => [
    uniqueIndex("cohort_members_unique_idx").on(t.cohortId, t.userId),
    index("cohort_members_user_idx").on(t.userId),
    index("cohort_members_org_idx").on(t.organisationId),
  ],
);

/**
 * When a step opens and when it is due, for one cohort.
 *
 * Expressed in days from the cohort's start rather than as dates. That is the
 * whole point: a rollout schedule is written as "workbook 3 in week four", and
 * holding it that way means a delayed intake is one edit rather than forty.
 *
 * A step with no row here is governed by whatever the course itself says,
 * which for most steps is nothing at all. Except on a study unit's course:
 * there a learner in a cohort meets only what the cohort has released, by
 * date or by hand (lib/spine.ts, 5 October 2026).
 */
export const stepReleases = pgTable(
  "step_releases",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    cohortId: uuid("cohort_id")
      .notNull()
      .references(() => cohorts.id, { onDelete: "cascade" }),
    stepId: uuid("step_id")
      .notNull()
      .references(() => courseSteps.id, { onDelete: "cascade" }),

    /** Days after the cohort starts before this opens. Null means at once. */
    opensAfterDays: integer("opens_after_days"),
    /** Days after the cohort starts by which it should be done. */
    dueAfterDays: integer("due_after_days"),
    /** Days after the due date before it shuts entirely. Null means never. */
    closesAfterDays: integer("closes_after_days"),
    /**
     * Released by a facilitator's hand, whatever the date says. Heidi, 5
     * October 2026: material reaches a cohort "by the schedule or when the
     * facilitator clicks a button", and not before.
     */
    releasedAt: timestamp("released_at", { withTimezone: true }),
    releasedById: uuid("released_by_id").references(() => users.id, { onDelete: "set null" }),
  },
  (t) => [
    uniqueIndex("step_releases_unique_idx").on(t.cohortId, t.stepId),
    index("step_releases_cohort_idx").on(t.cohortId),
    index("step_releases_org_idx").on(t.organisationId),
  ],
);

// ---------------------------------------------------------------------------
// Sessions: the dated occasions a cohort actually meets.
//
// Nothing here existed before, and its absence was the largest single gap
// between the platform and how the client works. Everything they run turns on
// a lecture happening on a date: the roll-out schedule, the attendance
// register, the workbook handed out and collected, the summative sitting, and
// the monitoring visit that asks for evidence that any of it took place.
//
// It also carries a regulatory weight. A credit-bearing programme requires
// facilitator-led delivery; self-study alone is not permitted. Without a record
// of sessions the platform cannot evidence that the delivery happened, which is
// precisely what a monitoring visit asks to see.
// ---------------------------------------------------------------------------

/**
 * What kind of occasion this is.
 *
 * Split out rather than left as free text because the client's own schedule
 * distinguishes them and each behaves differently: an induction is dated and
 * attended but sits outside the lecture count, a summative sitting is
 * invigilated, and a walk-in is voluntary so absence from it means nothing.
 */
export const sessionKind = pgEnum("session_kind", [
  /** The opening session. Dated and attended, but outside the lecture count. */
  "induction",
  /** An ordinary facilitator-led lecture. */
  "lecture",
  /** Revision, held two to four weeks after the study it revises. */
  "revision",
  /** A summative assessment sitting. Invigilated. */
  "summative",
  /** The mock external assessment, run under EISA conditions. */
  "mock_eisa",
  /** Workplace experience induction, for coaches and learners together. */
  "workplace_induction",
  /**
   * The fortnightly workplace walk-in. Voluntary by design, so absence from it
   * is not a fact about the learner and this kind is left out of attendance.
   */
  "walk_in",
]);

export const sessionStatus = pgEnum("session_status", [
  /** On the schedule, not yet held. The client's "Not Yet Started". */
  "scheduled",
  "completed",
  "cancelled",
  "postponed",
]);

export const deliveryMode = pgEnum("delivery_mode", [
  "virtual",
  "in_person",
  "blended",
]);

/**
 * Named for the cohort rather than called `sessions` alone: this schema
 * already has a `sessions` table, and it is the one that holds sign-ins. Two
 * tables of that name in one codebase is a bug waiting for whoever reads the
 * shorter name and assumes.
 */
export const cohortSessions = pgTable(
  "cohort_sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    cohortId: uuid("cohort_id")
      .notNull()
      .references(() => cohorts.id, { onDelete: "cascade" }),

    /**
     * The lecture number the client counts by, or null for anything outside
     * that count: an induction, a walk-in, a summative sitting. Their schedule
     * numbers lectures and dates the rest alongside them.
     */
    sequence: integer("sequence"),
    kind: sessionKind("kind").notNull().default("lecture"),
    title: text("title"),

    /**
     * Date and clock time held apart, and the time as text.
     *
     * A lecture is at 18:30 in the provider's own week. Storing that as an
     * instant forces a time zone onto something that does not have one, and
     * then moves the lecture whenever the server's zone is read differently.
     * This platform has already been bitten once by a machine reading local
     * time where the reader assumed UTC. The date is a date; the time is what
     * the schedule says.
     */
    scheduledDate: date("scheduled_date").notNull(),
    startTime: text("start_time"),
    endTime: text("end_time"),

    deliveryMode: deliveryMode("delivery_mode").notNull().default("virtual"),
    /**
     * How this session is held, when not the provider's usual way: a class
     * moved out of a full classroom, or out of one that failed on the night.
     * Null follows the provider (lib/classroom-rules.ts).
     */
    liveClassMethod: liveClassMethod("live_class_method"),
    /** Where a virtual session is held. Sent with the notice announcing it. */
    meetingUrl: text("meeting_url"),
    /**
     * Set when the LMS created the meeting in the provider's connected Google
     * Meet or Microsoft Teams account (lib/meetings): which service, and the
     * service's own id for it, so attendance can be read back afterwards.
     * Null for a link somebody pasted.
     */
    meetingService: text("meeting_service"),
    meetingExternalId: text("meeting_external_id"),
    venue: text("venue"),

    facilitatorId: uuid("facilitator_id").references(() => users.id, {
      onDelete: "set null",
    }),

    /** What this session covers. Both optional: an induction covers neither. */
    curriculumModuleId: uuid("curriculum_module_id").references(
      () => curriculumModules.id,
      { onDelete: "set null" },
    ),
    studyUnitId: uuid("study_unit_id").references(() => studyUnits.id, {
      onDelete: "set null",
    }),

    status: sessionStatus("status").notNull().default("scheduled"),
    /** Why a session was cancelled or postponed. */
    statusNote: text("status_note"),

    /**
     * The facilitator's own parts of the session's facilitation plan (job
     * sheet D20): what was planned, what was used, and what happened. The
     * rest of the plan is read from the record: the programme, the modules,
     * the workbooks, the register and the next session.
     */
    agenda: text("agenda"),
    resources: text("resources"),
    proceedings: text("proceedings"),

    /**
     * When the facilitator opened the LMS classroom for this session, and
     * when they ended it (job sheet D41). Learners wait in the lobby until the
     * first is set, and are let in no longer once the second is.
     */
    classStartedAt: timestamp("class_started_at", { withTimezone: true }),
    classEndedAt: timestamp("class_ended_at", { withTimezone: true }),
    /**
     * Breakout groups while they run: each group's learners, by user id.
     * Null in the whole class. Kept here so a learner reconnecting goes back
     * to their own group, and nobody can choose another.
     */
    classBreakout: jsonb("class_breakout").$type<{ startedAt: string; groups: string[][] }>(),

    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("cohort_sessions_cohort_idx").on(t.cohortId),
    index("cohort_sessions_date_idx").on(t.scheduledDate),
    index("cohort_sessions_org_idx").on(t.organisationId),
  ],
);

/**
 * What happens to a workbook at a session.
 *
 * The client's roll-out schedule carries three columns against each lecture:
 * which workbook is handed out, which is submitted, and which comes back with
 * feedback. They are usually three different workbooks at the same lecture,
 * which is why this is a row per role rather than three columns on the session.
 */
export const sessionWorkbookRole = pgEnum("session_workbook_role", [
  "handout",
  "submission",
  "feedback",
  /** Moderation falling in the period this session sits in. */
  "moderation",
]);

export const sessionWorkbooks = pgTable(
  "session_workbooks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => cohortSessions.id, { onDelete: "cascade" }),
    assessmentId: uuid("assessment_id")
      .notNull()
      .references(() => assessments.id, { onDelete: "cascade" }),
    role: sessionWorkbookRole("role").notNull(),
  },
  (t) => [
    uniqueIndex("session_workbooks_unique_idx").on(
      t.sessionId,
      t.assessmentId,
      t.role,
    ),
    index("session_workbooks_session_idx").on(t.sessionId),
    index("session_workbooks_org_idx").on(t.organisationId),
  ],
);

/**
 * A cohort's results on one summative, released to its learners (job sheet
 * D136, meeting of 15 December 2026: internal moderation before feedback,
 * then the feedback form). Until a row is here, a learner on the cohort sees
 * that summative as handed in and waiting (lib/summative-release.ts).
 */
export const summativeReleases = pgTable(
  "summative_releases",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    cohortId: uuid("cohort_id")
      .notNull()
      .references(() => cohorts.id, { onDelete: "cascade" }),
    assessmentId: uuid("assessment_id")
      .notNull()
      .references(() => assessments.id, { onDelete: "cascade" }),
    releasedAt: timestamp("released_at", { withTimezone: true }).notNull().defaultNow(),
    /** Null when the hourly job released it at the end of the moderation period. */
    releasedById: uuid("released_by_id").references(() => users.id, { onDelete: "set null" }),
  },
  (t) => [
    uniqueIndex("summative_releases_unique_idx").on(t.cohortId, t.assessmentId),
    index("summative_releases_org_idx").on(t.organisationId),
  ],
);

/**
 * Whether a learner was there.
 *
 * The client records present or absent against roughly thirty-five dated
 * lectures per cohort. Excused is kept apart from absent rather than folded
 * into it: their support procedure turns on a learner who missed a session for
 * a reason the provider accepted, and a register that cannot tell the two
 * apart cannot evidence that the procedure was followed.
 */
export const attendanceStatus = pgEnum("attendance_status", [
  "present",
  "absent",
  /** Absent for a reason the provider accepted. Counted separately. */
  "excused",
]);

export const attendanceRecords = pgTable(
  "attendance_records",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => cohortSessions.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),

    status: attendanceStatus("status").notNull(),
    note: text("note"),

    /**
     * Who took the register, and when. A register is evidence, so the question
     * a monitoring visit asks is not only who was present but who says so.
     */
    markedById: uuid("marked_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    markedAt: timestamp("marked_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("attendance_records_unique_idx").on(t.sessionId, t.userId),
    index("attendance_records_user_idx").on(t.userId),
    index("attendance_records_org_idx").on(t.organisationId),
  ],
);

/**
 * Where a piece of work on a cohort has got to.
 *
 * The client's own tracker uses "Not Yet Started", "Complete", "Cancelled" and
 * "Postponed", and drives a percentage complete from them. The same four words
 * are used here rather than a tidier set, because the tracker is read by
 * people who have been using those words for years and a rename buys nothing.
 */
export const taskStatus = pgEnum("task_status", [
  "not_yet_started",
  "in_progress",
  "complete",
  "cancelled",
  "postponed",
]);

/**
 * The work of running a cohort, as opposed to the teaching of it.
 *
 * Sessions cover what the learners attend. This covers everything else a
 * coordinator is tracking on a spreadsheet: material to be readied, documents
 * to be submitted, a moderator to be appointed, certificates to be chased.
 *
 * Deliberately thin. This is not a project management tool and should not grow
 * into one; it exists so that the one sheet per cohort the client keeps by
 * hand has somewhere to live next to the cohort it describes.
 */
export const cohortTasks = pgTable(
  "cohort_tasks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    cohortId: uuid("cohort_id")
      .notNull()
      .references(() => cohorts.id, { onDelete: "cascade" }),

    name: text("name").notNull(),
    description: text("description"),
    status: taskStatus("status").notNull().default("not_yet_started"),

    /** Who is doing it. Null for something nobody has picked up yet. */
    assigneeId: uuid("assignee_id").references(() => users.id, {
      onDelete: "set null",
    }),
    startDate: date("start_date"),
    dueDate: date("due_date"),
    completedAt: timestamp("completed_at", { withTimezone: true }),

    sortOrder: integer("sort_order").notNull().default(0),

    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("cohort_tasks_cohort_idx").on(t.cohortId),
    index("cohort_tasks_org_idx").on(t.organisationId),
  ],
);

// ---------------------------------------------------------------------------
// Invigilation
//
// A note on the word, because this codebase now uses it twice. In papers.ts a
// "sitting" is one learner's timed attempt at a paper. Here it is the room:
// the scheduled occasion a cohort writes under supervision, with a door that
// closes, a register that is also a declaration, and an incident log.
//
// The two are different things and both are needed. The individual attempt
// already existed; none of the room did, and the room is what an external
// invigilation licence actually buys. The client intends to end theirs in
// March, which is the only deadline in this queue set from outside.
// ---------------------------------------------------------------------------

export const sittingStatus = pgEnum("sitting_status", [
  "scheduled",
  /** The door is open and candidates are being admitted. */
  "open",
  /** The door has closed. Nobody else may be admitted. */
  "in_progress",
  "closed",
  "cancelled",
]);

/**
 * A supervised writing occasion.
 *
 * One to one with the session it happens at, rather than a second dated thing
 * of its own: the schedule already holds when and where a cohort meets, and
 * two records of the same event drift apart. This holds only what supervision
 * adds.
 */
export const invigilatedSittings = pgTable(
  "invigilated_sittings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => cohortSessions.id, { onDelete: "cascade" }),
    /** The paper being written. */
    assessmentId: uuid("assessment_id")
      .notNull()
      .references(() => assessments.id, { onDelete: "cascade" }),

    invigilatorId: uuid("invigilator_id").references(() => users.id, {
      onDelete: "set null",
    }),

    /**
     * How long after the appointed hour the door stays open.
     *
     * The client's rule is five minutes, for both the external assessment and
     * their own summatives. Held as a number rather than assumed, because it
     * is a provider's policy rather than a law, and a tenant with a different
     * rule should not need a fork to express it.
     */
    admissionClosesAfterMinutes: integer("admission_closes_after_minutes")
      .notNull()
      .default(5),

    /**
     * Whether cameras must stay on for the duration.
     *
     * The client's rule for a virtual sitting, and the platform cannot verify
     * it: the meeting is held on Google Meet or Teams, and only the meeting
     * knows what a camera is doing. What the platform holds is that the rule
     * applied, that the invigilator confirmed each candidate on camera at
     * admission, and who dropped off - which is what an appeal actually asks
     * about.
     */
    cameraRequired: integer("camera_required").notNull().default(1),

    /**
     * How early a candidate is expected to arrive.
     *
     * Thirty minutes in a venue, ten on a virtual platform. A number rather
     * than a rule in prose, so the sitting page can say it and a tenant with
     * different practice is not forced into the client's.
     */
    arriveBeforeMinutes: integer("arrive_before_minutes").notNull().default(10),

    /**
     * What a candidate may bring or open.
     *
     * Free text rather than a list, because the answer is a sentence: "the
     * prescribed theory guide only, no printed notes". A checklist would
     * flatten the distinctions that matter.
     */
    permittedMaterials: text("permitted_materials"),

    /**
     * The declaration a candidate accepts when they sign in.
     *
     * Copied onto each candidate row at the moment they accept, not
     * referenced, so that changing the wording later cannot alter what
     * somebody is recorded as having agreed to.
     */
    declarationText: text("declaration_text"),

    status: sittingStatus("status").notNull().default("scheduled"),
    openedAt: timestamp("opened_at", { withTimezone: true }),
    closedAt: timestamp("closed_at", { withTimezone: true }),

    /**
     * What became of the printed question papers (D123, 9 December 2026).
     * The Assessment Policy (6.2.11) has them collected and destroyed within
     * 24 hours of the sitting. "destroyed", or "none_printed" for a sitting
     * written entirely on screen. Null until somebody records it.
     */
    papersDisposal: text("papers_disposal"),
    papersDisposedAt: timestamp("papers_disposed_at", { withTimezone: true }),
    papersDisposedById: uuid("papers_disposed_by_id").references(() => users.id, {
      onDelete: "set null",
    }),

    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("invigilated_sittings_session_idx").on(t.sessionId),
    index("invigilated_sittings_org_idx").on(t.organisationId),
  ],
);

export const admissionOutcome = pgEnum("admission_outcome", [
  "admitted",
  /** Turned away, with a reason. Late, no identity document, and so on. */
  "refused",
]);

/**
 * One candidate at one sitting.
 *
 * The register, the declaration and the receipt for the script all live here
 * because they are the same act seen from three sides: the invigilator says
 * this person was here, the candidate says they will not cheat, and the
 * provider says it holds what they wrote.
 */
export const sittingCandidates = pgTable(
  "sitting_candidates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    sittingId: uuid("sitting_id")
      .notNull()
      .references(() => invigilatedSittings.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),

    outcome: admissionOutcome("outcome"),
    admittedAt: timestamp("admitted_at", { withTimezone: true }),
    /** Why somebody was turned away. Required when they were. */
    refusedReason: text("refused_reason"),
    admittedById: uuid("admitted_by_id").references(() => users.id, {
      onDelete: "set null",
    }),

    /**
     * Signing the register is accepting the rules and declaring no intention
     * to cheat. The wording is copied in at the moment of acceptance.
     */
    declarationAcceptedAt: timestamp("declaration_accepted_at", {
      withTimezone: true,
    }),
    declarationText: text("declaration_text"),

    /**
     * When the invigilator saw them on camera.
     *
     * Separate from admission because they are separate acts: a candidate can
     * be in the meeting and not on camera, which is the thing the rule exists
     * to catch.
     */
    cameraConfirmedAt: timestamp("camera_confirmed_at", { withTimezone: true }),

    /**
     * When the invigilator checked the candidate's identity document (and,
     * at an external assessment, their Statement of Results) against the
     * person in front of them. Assessment Policy 6.3.7 (D123).
     */
    identityCheckedAt: timestamp("identity_checked_at", { withTimezone: true }),
    identityCheckedById: uuid("identity_checked_by_id").references(() => users.id, {
      onDelete: "set null",
    }),

    /**
     * When they dropped out of the meeting.
     *
     * The client's rule is that a candidate who drops off a virtual sitting is
     * not readmitted, so this is not a note: it closes the door on that person
     * for the rest of the sitting, and `admitCandidate` refuses on it.
     */
    droppedOffAt: timestamp("dropped_off_at", { withTimezone: true }),
    droppedOffReason: text("dropped_off_reason"),

    /**
     * The receipt for the script.
     *
     * The client acknowledges receipt of every answer sheet on the day. A
     * script that was written and then lost between the room and the assessor
     * is the failure this exists to make impossible to hide.
     */
    scriptReceivedAt: timestamp("script_received_at", { withTimezone: true }),
    scriptReference: text("script_reference"),
    scriptReceivedById: uuid("script_received_by_id").references(
      () => users.id,
      { onDelete: "set null" },
    ),

    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("sitting_candidates_unique_idx").on(t.sittingId, t.userId),
    index("sitting_candidates_org_idx").on(t.organisationId),
  ],
);

/**
 * Anything that happened which the provider has to be able to explain.
 *
 * The client's procedure requires every incident to be reported in writing on
 * the same day. Held against the sitting, and against a candidate where one is
 * involved, because "a phone rang" and "this candidate was found with notes"
 * are answered very differently at an appeal.
 */
export const sittingIncidents = pgTable(
  "sitting_incidents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    sittingId: uuid("sitting_id")
      .notNull()
      .references(() => invigilatedSittings.id, { onDelete: "cascade" }),
    /** Null where the incident concerns the room rather than a person. */
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),

    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
    description: text("description").notNull(),
    /** What the invigilator did about it, at the time. */
    actionTaken: text("action_taken"),

    reportedById: uuid("reported_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    reportedAt: timestamp("reported_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("sitting_incidents_sitting_idx").on(t.sittingId),
    index("sitting_incidents_org_idx").on(t.organisationId),
  ],
);

// ---------------------------------------------------------------------------
// Statutory notification of enrolment
// ---------------------------------------------------------------------------

/**
 * Why the QCTO was told, when, and what they said back.
 *
 * A provider must notify the QCTO that learners have been enrolled, within
 * twenty-one working days of induction for a full or part qualification and
 * five for a skills programme (Heidi, 9 September). Missing it is not a
 * paperwork slip: the learners are not registered, so their results have
 * nowhere to go.
 *
 * One row per submission rather than per learner, because that is what is
 * actually sent - a workbook covering a cohort. A late joiner gets their own
 * row covering one person, which is exactly what Heidi described.
 *
 * The acknowledgement is here because a submission nobody confirmed receiving
 * is not evidence of anything, and a monitor asks for it.
 */
export const statutoryNotificationStatus = pgEnum(
  "statutory_notification_status",
  ["draft", "submitted", "acknowledged", "rejected"],
);

export const statutoryNotifications = pgTable(
  "statutory_notifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),

    /**
     * The cohort this covers, where it covers one.
     *
     * Null for a late joiner's own submission, which belongs to a learner
     * rather than to a cohort's intake.
     */
    cohortId: uuid("cohort_id").references(() => cohorts.id, {
      onDelete: "cascade",
    }),

    /** Shown to a reader so a list of submissions can be scanned. */
    title: text("title").notNull(),

    /**
     * The day the clock started: the induction this submission answers for.
     * Held rather than derived so that a later change to a session's date
     * cannot silently move a deadline that has already been met.
     */
    inductionOn: date("induction_on").notNull(),

    /** The working-day deadline, computed from the induction and the kind. */
    dueOn: date("due_on").notNull(),

    status: statutoryNotificationStatus("status").notNull().default("draft"),

    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    submittedById: uuid("submitted_by_id").references(() => users.id, {
      onDelete: "set null",
    }),

    /**
     * What came back. A reference the QCTO issued, and when. Both, because a
     * reference without a date cannot be placed in a sequence of events.
     */
    acknowledgedAt: timestamp("acknowledged_at", { withTimezone: true }),
    acknowledgementReference: text("acknowledgement_reference"),

    /** Why it was rejected, where it was. Kept so the next attempt is better. */
    rejectionReason: text("rejection_reason"),

    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("statutory_notifications_org_idx").on(t.organisationId),
    index("statutory_notifications_due_idx").on(t.organisationId, t.dueOn),
  ],
);

/**
 * Which learners a submission covered.
 *
 * Held explicitly rather than recomputed from cohort membership, because
 * membership changes. A learner who left in March was still on the January
 * submission, and the record of what was sent has to stay true to what was
 * sent.
 */
export const statutoryNotificationLearners = pgTable(
  "statutory_notification_learners",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    // Both keys named below (job sheet D5).
    organisationId: uuid("organisation_id").notNull(),
    notificationId: uuid("notification_id").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
  },
  (t) => [
    // Named: the generated names run past PostgreSQL's 63 characters and the
    // schema push then re-creates them on every deploy.
    foreignKey({
      name: "statutory_notification_learners_organisation_fk",
      columns: [t.organisationId],
      foreignColumns: [organisations.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "statutory_notification_learners_notification_fk",
      columns: [t.notificationId],
      foreignColumns: [statutoryNotifications.id],
    }).onDelete("cascade"),
    index("statutory_notification_learners_org_idx").on(t.organisationId),
    uniqueIndex("statutory_notification_learners_unique_idx").on(
      t.notificationId,
      t.userId,
    ),
  ],
);

// ---------------------------------------------------------------------------
// Offline capture
// ---------------------------------------------------------------------------

export const offlineSubmissionState = pgEnum("offline_submission_state", [
  /** Received from a device and not yet applied. */
  "queued",
  /** Applied to the real record. */
  "accepted",
  /**
   * Something changed while the learner was away, so a person has to decide.
   * Never merged automatically: last-write-wins silently discards somebody's
   * work, which is the one outcome assessment evidence cannot tolerate.
   */
  "held",
  /** A person resolved it by discarding this copy. */
  "discarded",
]);

/**
 * Work captured on a device with no signal, waiting to be applied.
 *
 * Two dates, always, and never one standing in for the other.
 *
 * `capturedAt` is what the device said. `receivedAt` is when the server heard
 * it. A phone's clock can be wrong by accident or set wrong on purpose, and
 * evidence whose date cannot be checked is evidence somebody will challenge at
 * a monitoring visit. Holding both means the platform never has to guess which
 * one it meant, and a reader can see the gap for themselves.
 *
 * Only written for a tenant with offline enabled. For everybody else this table
 * stays empty and nothing in their path touches it.
 */
export const offlineSubmissions = pgTable(
  "offline_submissions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),

    /** What kind of work this is: an answer, a photograph, a sign-off entry. */
    kind: text("kind").notNull(),

    /** What it belongs to, in the table its kind implies. */
    targetType: text("target_type").notNull(),
    targetId: uuid("target_id").notNull(),

    /** The work itself, as the device recorded it. */
    payload: jsonb("payload").notNull().$type<Record<string, unknown>>(),

    /**
     * The device's own idempotency key.
     *
     * A phone that uploads, loses signal before hearing the reply, and retries
     * must not create the work twice. The device generates this once when the
     * work is captured and sends the same one on every attempt.
     */
    deviceKey: text("device_key").notNull(),

    /** When the device said it happened. Not to be trusted on its own. */
    capturedAt: timestamp("captured_at", { withTimezone: true }).notNull(),
    /** When the server actually heard about it. This one is ours. */
    receivedAt: timestamp("received_at", { withTimezone: true })
      .notNull()
      .defaultNow(),

    state: offlineSubmissionState("state").notNull().default("queued"),

    /** Why it is held, in words a coordinator can act on. */
    heldReason: text("held_reason"),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    resolvedById: uuid("resolved_by_id").references(() => users.id, {
      onDelete: "set null",
    }),

    /**
     * Whether this was captured while the programme allowed offline
     * summatives.
     *
     * Recorded at the time, because accreditation arrives partway through. When
     * a programme is later accredited, work done under the looser rule does not
     * retrospectively become defensible - and somebody has to be able to see a
     * list of it rather than discover it at a visit.
     */
    underRelaxedRule: boolean("under_relaxed_rule").notNull().default(false),

    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("offline_submissions_org_idx").on(t.organisationId),
    index("offline_submissions_state_idx").on(t.organisationId, t.state),
    /** The idempotency guarantee: one device key, one piece of work. */
    uniqueIndex("offline_submissions_device_key_idx").on(
      t.organisationId,
      t.deviceKey,
    ),
  ],
);
