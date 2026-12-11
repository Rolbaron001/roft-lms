import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { withTenant, type TenantDatabase } from "@/db/client";
import {
  cohortMembers,
  cohortSessions,
  cohorts,
  courses,
  enrolments,
  learnerProfiles,
  organisations,
  qualifications,
  rplApplications,
  statementsOfResults,
  statutoryNotificationLearners,
  statutoryNotifications,
  users,
} from "@/db/schema";
import { readinessColumns } from "./leisa-readiness";
import { addWorkingDays, workingDaysBetween } from "./working-days";
import { holidaysForTenant } from "./tenant-holidays";
import { qctoAlternateIdType } from "./learner-codes";
import { writeXlsx } from "./xlsx-write";
import { leisaAccreditationProblem } from "./accreditation-period";
import { recordAudit } from "./audit";
import { assertSessionCan, type AuthenticatedSession } from "./session";

/**
 * Telling the QCTO that learners have been enrolled, and proving it was done.
 *
 * The clock runs from the **induction date** - Heidi, 9 September - not from
 * the enrolment, the payment or the first lecture. Twenty-one working days for
 * a full or part qualification, five for a skills programme.
 *
 * Missing the deadline is not a paperwork slip. The learners are not
 * registered, so when they finish there is nowhere for their results to go, and
 * the fix is a late submission with an explanation rather than a form.
 *
 * Three things follow from Heidi's answer and shape this file.
 *
 * **The deadline is per learner, not per cohort.** A late joiner "needs their
 * own induction, their own enrolment form, and their own LEISA submitted
 * alongside the cohort's". So a cohort's deadline is the deadline of whoever
 * was inducted with it, and anybody inducted later carries their own.
 *
 * **Five days is not twenty-one.** A skills programme runs on a much shorter
 * clock, and the difference is easy to miss because both are "the notification
 * deadline". The kind comes from the qualification, so nobody has to remember.
 *
 * **Working days skip public holidays.** See lib/public-holidays.ts; until
 * today nothing in the platform did, which made every deadline land early.
 */

export class NotificationError extends Error {
  constructor(
    message: string,
    readonly reason: "not_found" | "invalid" | "already_submitted",
  ) {
    super(message);
    this.name = "NotificationError";
  }
}

/** Working days allowed, by what the learner is enrolled on. */
export const DAYS_TO_NOTIFY = {
  full: 21,
  part: 21,
  skills_programme: 5,
} as const;

export type ProgrammeKind = keyof typeof DAYS_TO_NOTIFY;

/**
 * How long there is to notify, for a given kind.
 *
 * A named function rather than a lookup at each call site, so that the one
 * place the rule lives is the one place it can be got wrong.
 */
export function daysAllowedFor(kind: ProgrammeKind | null): number {
  // An enrolment with no qualification attached is not a statutory enrolment;
  // the longer window is the safe assumption for anything unrecognised.
  return kind ? DAYS_TO_NOTIFY[kind] : 21;
}

export type LearnerDue = {
  userId: string;
  firstName: string;
  lastName: string;
  cohortId: string | null;
  cohortName: string | null;
  programme: string | null;
  kind: ProgrammeKind | null;
  inductionOn: string | null;
  /** Null when there is no induction date to count from. */
  dueOn: string | null;
  /** Negative once the deadline has passed. */
  workingDaysLeft: number | null;
  notifiedOn: string | null;
  state: "notified" | "overdue" | "due_soon" | "in_hand" | "no_induction";
};

/**
 * Everybody who has to be notified, and where each one stands.
 *
 * Returns learners rather than cohorts because that is where the obligation
 * actually sits. A coordinator reading this wants to know who is at risk, and
 * a cohort where one late joiner is overdue and everybody else is fine is not
 * usefully described by a single cohort-level status.
 */
export async function notificationDue(
  session: AuthenticatedSession,
  asAt: string,
): Promise<LearnerDue[]> {
  assertSessionCan(session, "enrolment:read_all");
  return dueWithin(session.organisationId, asAt);
}

/**
 * The same question, asked by the nightly sweep rather than by a person.
 *
 * The sweep has no session to check, which is why this is split out rather
 * than given a fake one: a permission check against an invented session is
 * worse than no check, because it looks like a check.
 */
export async function statutoryWatch(
  organisationId: string,
  now: Date,
): Promise<LearnerDue[]> {
  const asAt = now.toISOString().slice(0, 10);
  const all = await dueWithin(organisationId, asAt);
  return all.filter(
    (row) => row.state === "overdue" || row.state === "due_soon",
  );
}

async function dueWithin(
  organisationId: string,
  asAt: string,
): Promise<LearnerDue[]> {
  const holidays = await holidaysForTenant(organisationId, asAt);

  return withTenant(organisationId, async (tx) => {
    const members = await tx
      .select({
        userId: cohortMembers.userId,
        firstName: users.firstName,
        lastName: users.lastName,
        cohortId: cohorts.id,
        cohortName: cohorts.name,
        ownInduction: cohortMembers.inductionOn,
        // Its course, or the whole qualification it walks (5 October 2026).
        programme: sql<string>`coalesce(${courses.title}, ${qualifications.title})`,
      })
      .from(cohortMembers)
      .innerJoin(cohorts, eq(cohorts.id, cohortMembers.cohortId))
      .leftJoin(courses, eq(courses.id, cohorts.courseId))
      .leftJoin(qualifications, eq(qualifications.id, cohorts.qualificationId))
      .innerJoin(users, eq(users.id, cohortMembers.userId))
      .where(isNull(cohortMembers.leftAt));

    if (members.length === 0) return [];

    // The cohort's own induction, for everybody who did not have their own.
    const inductions = await tx
      .select({
        cohortId: cohortSessions.cohortId,
        on: cohortSessions.scheduledDate,
      })
      .from(cohortSessions)
      .where(eq(cohortSessions.kind, "induction"));

    // What each learner is enrolled on, which decides five days or twenty-one.
    const enrolled = await tx
      .select({
        userId: enrolments.userId,
        kind: qualifications.kind,
      })
      .from(enrolments)
      .leftJoin(
        qualifications,
        eq(qualifications.id, enrolments.qualificationId),
      );

    // Who has already been told about, and on which submission.
    const notified = await tx
      .select({
        userId: statutoryNotificationLearners.userId,
        submittedAt: statutoryNotifications.submittedAt,
        status: statutoryNotifications.status,
      })
      .from(statutoryNotificationLearners)
      .innerJoin(
        statutoryNotifications,
        eq(statutoryNotifications.id, statutoryNotificationLearners.notificationId),
      );

    return members.map((member) => {
      const inductionOn =
        member.ownInduction ??
        inductions.find((i) => i.cohortId === member.cohortId)?.on ??
        null;

      const kind =
        (enrolled.find((e) => e.userId === member.userId)?.kind as
          | ProgrammeKind
          | null) ?? null;

      const already = notified.find(
        (n) => n.userId === member.userId && n.status !== "rejected",
      );

      const dueOn = inductionOn
        ? addWorkingDays(inductionOn, daysAllowedFor(kind), holidays)
        : null;

      const workingDaysLeft = dueOn
        ? workingDaysBetween(asAt, dueOn, holidays)
        : null;

      let state: LearnerDue["state"];
      if (already?.submittedAt) state = "notified";
      else if (!inductionOn) state = "no_induction";
      else if (dueOn && asAt > dueOn) state = "overdue";
      else if (workingDaysLeft !== null && workingDaysLeft <= 5)
        state = "due_soon";
      else state = "in_hand";

      return {
        userId: member.userId,
        firstName: member.firstName,
        lastName: member.lastName,
        cohortId: member.cohortId,
        cohortName: member.cohortName,
        programme: member.programme,
        kind,
        inductionOn,
        dueOn,
        workingDaysLeft,
        notifiedOn: already?.submittedAt?.toISOString().slice(0, 10) ?? null,
        state,
      };
    });
  });
}

/**
 * A learner's own induction date, where it differs from the cohort's.
 *
 * The late-joiner path. Setting it moves that learner's deadline and takes them
 * off the cohort's submission, because they now need their own.
 */
export async function setOwnInduction(
  session: AuthenticatedSession,
  cohortId: string,
  userId: string,
  inductionOn: string | null,
) {
  assertSessionCan(session, "enrolment:manage");

  if (inductionOn && !/^\d{4}-\d{2}-\d{2}$/.test(inductionOn)) {
    throw new NotificationError("That is not a date.", "invalid");
  }

  return withTenant(session.organisationId, async (tx) => {
    const [updated] = await tx
      .update(cohortMembers)
      .set({ inductionOn })
      .where(
        and(eq(cohortMembers.cohortId, cohortId), eq(cohortMembers.userId, userId)),
      )
      .returning();

    if (!updated) {
      throw new NotificationError("That learner is not in the cohort.", "not_found");
    }

    await recordAudit(tx, {
      organisationId: session.organisationId,
      actorId: session.userId,
      action: "statutory.own_induction_set",
      entityType: "cohort_member",
      entityId: updated.id,
      after: { userId, inductionOn },
    });

    return updated;
  });
}

export const notificationInput = z.object({
  title: z.string().trim().min(1).max(200),
  cohortId: z.string().uuid().nullable().optional(),
  inductionOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  kind: z.enum(["full", "part", "skills_programme"]).optional(),
  learnerIds: z.array(z.string().uuid()).min(1),
});

export type NotificationInput = z.infer<typeof notificationInput>;

/**
 * Opens a submission covering a named set of learners.
 *
 * Drafted rather than sent: the workbook has to be produced, checked and
 * uploaded to the QCTO by a person, and the platform's job is to know what was
 * sent and when rather than to pretend it did the sending.
 */
export async function draftNotification(
  session: AuthenticatedSession,
  input: NotificationInput,
) {
  assertSessionCan(session, "report:statutory");

  const parsed = notificationInput.parse(input);
  const holidays = await holidaysForTenant(
    session.organisationId,
    parsed.inductionOn,
  );
  const dueOn = addWorkingDays(
    parsed.inductionOn,
    daysAllowedFor(parsed.kind ?? null),
    holidays,
  );

  return withTenant(session.organisationId, async (tx) => {
    const [notification] = await tx
      .insert(statutoryNotifications)
      .values({
        organisationId: session.organisationId,
        cohortId: parsed.cohortId ?? null,
        title: parsed.title,
        inductionOn: parsed.inductionOn,
        dueOn,
        status: "draft",
      })
      .returning();

    await tx.insert(statutoryNotificationLearners).values(
      parsed.learnerIds.map((userId) => ({
        organisationId: session.organisationId,
        notificationId: notification.id,
        userId,
      })),
    );

    await recordAudit(tx, {
      organisationId: session.organisationId,
      actorId: session.userId,
      action: "statutory.notification_drafted",
      entityType: "statutory_notification",
      entityId: notification.id,
      after: { title: parsed.title, dueOn, learners: parsed.learnerIds.length },
    });

    return notification;
  });
}

/** Records that the submission went, and when. */
export async function markSubmitted(
  session: AuthenticatedSession,
  notificationId: string,
) {
  assertSessionCan(session, "report:statutory");

  return withTenant(session.organisationId, async (tx) => {
    const [updated] = await tx
      .update(statutoryNotifications)
      .set({
        status: "submitted",
        submittedAt: new Date(),
        submittedById: session.userId,
        updatedAt: new Date(),
      })
      .where(eq(statutoryNotifications.id, notificationId))
      .returning();

    if (!updated) throw new NotificationError("No such submission.", "not_found");

    await recordAudit(tx, {
      organisationId: session.organisationId,
      actorId: session.userId,
      action: "statutory.notification_submitted",
      entityType: "statutory_notification",
      entityId: notificationId,
      after: { submittedAt: updated.submittedAt },
    });

    return updated;
  });
}

/**
 * Records what came back.
 *
 * A reference and a date, because a submission nobody confirmed receiving is
 * not evidence of anything - and the acknowledgement is what a QCTO monitor
 * asks to see.
 */
export async function recordAcknowledgement(
  session: AuthenticatedSession,
  notificationId: string,
  input: { reference: string; acknowledgedOn: string },
) {
  assertSessionCan(session, "report:statutory");

  if (!input.reference.trim()) {
    throw new NotificationError(
      "An acknowledgement needs the reference the QCTO issued.",
      "invalid",
    );
  }

  return withTenant(session.organisationId, async (tx) => {
    const [updated] = await tx
      .update(statutoryNotifications)
      .set({
        status: "acknowledged",
        acknowledgementReference: input.reference.trim(),
        acknowledgedAt: new Date(`${input.acknowledgedOn}T00:00:00Z`),
        updatedAt: new Date(),
      })
      .where(eq(statutoryNotifications.id, notificationId))
      .returning();

    if (!updated) throw new NotificationError("No such submission.", "not_found");

    await recordAudit(tx, {
      organisationId: session.organisationId,
      actorId: session.userId,
      action: "statutory.notification_acknowledged",
      entityType: "statutory_notification",
      entityId: notificationId,
      after: { reference: input.reference },
    });

    return updated;
  });
}

/** Every submission, newest first. */
export async function listNotifications(session: AuthenticatedSession) {
  assertSessionCan(session, "report:statutory");

  return withTenant(session.organisationId, async (tx) => {
    const rows = await tx
      .select({
        id: statutoryNotifications.id,
        title: statutoryNotifications.title,
        inductionOn: statutoryNotifications.inductionOn,
        dueOn: statutoryNotifications.dueOn,
        status: statutoryNotifications.status,
        submittedAt: statutoryNotifications.submittedAt,
        acknowledgedAt: statutoryNotifications.acknowledgedAt,
        acknowledgementReference:
          statutoryNotifications.acknowledgementReference,
        cohortName: cohorts.name,
        cohortId: statutoryNotifications.cohortId,
      })
      .from(statutoryNotifications)
      .leftJoin(cohorts, eq(cohorts.id, statutoryNotifications.cohortId))
      .orderBy(desc(statutoryNotifications.createdAt));

    const counts = await tx
      .select({
        notificationId: statutoryNotificationLearners.notificationId,
        userId: statutoryNotificationLearners.userId,
      })
      .from(statutoryNotificationLearners);

    /**
     * Which kinds of programme each submission covers, so the screen can name
     * the address it goes to. A submission covering both a skills programme and
     * a qualification has two addresses and has to be split - see
     * lib/qcto-recipients.ts.
     */
    const kinds = await tx
      .select({
        notificationId: statutoryNotificationLearners.notificationId,
        kind: qualifications.kind,
      })
      .from(statutoryNotificationLearners)
      .leftJoin(
        enrolments,
        eq(enrolments.userId, statutoryNotificationLearners.userId),
      )
      .leftJoin(
        qualifications,
        eq(qualifications.id, enrolments.qualificationId),
      );

    return rows.map((row) => ({
      ...row,
      learners: counts.filter((c) => c.notificationId === row.id).length,
      kinds: [
        ...new Set(
          kinds
            .filter((k) => k.notificationId === row.id)
            .map((k) => k.kind as "full" | "part" | "skills_programme" | null),
        ),
      ],
    }));
  });
}

// ---------------------------------------------------------------------------
// The LEISA workbook
// ---------------------------------------------------------------------------

/** The forty-three columns, in the QCTO's own order. */
export const LEISA_COLUMNS = [
  "SDPCode", "QualificationId", "NationalId", "LearnerAlternateID",
  "AlternativeIdType", "EquityCode", "NationalityCode", "HomeLanguageCode",
  "GenderCode", "CitizenResidentStatusCode", "SocioeconomicStatusCode",
  "DisabilityStatusCode", "DisabilityRating", "ImmigrantStatus",
  "LearnerLastName", "LearnerFirstName", "LearnerMiddleName", "LearnerTitle",
  "LearnerBirthDate", "LearnerHomeAddress1", "LearnerHomeAddress2",
  "LearnerHomeAddress3", "LearnerPostalAddress1", "LearnerPostalAddress2",
  "LearnerPostalAddress3", "LearnerHomeAddressPostalCode",
  "LearnerPostalAddressPostCode", "LearnerPhoneNumber",
  "LearnerCellPhoneNumber", "LearnerFaxNumber", "LearnerEmailAddress",
  "ProvinceCode", "STATSSAAreaCode", "POPIActAgree", "POPIActDate",
  "ExpectedTrainingCompletionDate", "StatementofResultsStatus",
  "StatementofResultsIssueDate", "AssessmentCentreCode",
  "LearnerReadinessforEISATypeId", "FLC", "FLCStatementofresultnumber",
  "DateStamp",
] as const;

export type LeisaRow = Record<(typeof LEISA_COLUMNS)[number], string>;

export type LeisaWorkbook = {
  rows: LeisaRow[];
  /** What would be rejected, said plainly, before it is sent. */
  problems: { learner: string; field: string; why: string }[];
  /** The provider's legal name, as on its accreditation letter: the file is named with it. */
  providerName: string;
};

/**
 * Builds the workbook for one submission.
 *
 * Every value is written as the specification wants it, not as it reads best:
 * the QCTO's *Learner Enrolments Guideline* (July 2022) rejects a file that
 * does not comply "100%" (job sheet D118, 8 December 2026). Dates are
 * `yyyymmdd`, "not a date format field"; POPIA is `Yes` or `No`; the
 * alternative ID type is the QCTO's code. Codes such as `01` keep their zero
 * because the workbook (`leisaXlsx`) holds every cell as text, which is what
 * the guideline asks for and what Heidi named on 9 September: Excel turns `01`
 * into `1` the moment a cell is not text, and the loader rejects the file.
 *
 * Problems are reported rather than thrown. A workbook ten learners short is
 * still worth looking at, and the coordinator needs to see every gap at once
 * rather than discovering them one upload at a time.
 */
export async function buildLeisa(
  session: AuthenticatedSession,
  notificationId: string,
): Promise<LeisaWorkbook> {
  assertSessionCan(session, "report:statutory");

  return withTenant(session.organisationId, async (tx) => {
    const [notification] = await tx
      .select()
      .from(statutoryNotifications)
      .where(eq(statutoryNotifications.id, notificationId));

    if (!notification) {
      throw new NotificationError("No such submission.", "not_found");
    }

    const [provider] = await tx
      .select({
        sdpCode: organisations.accreditationNumber,
        name: organisations.legalName,
      })
      .from(organisations)
      .where(eq(organisations.id, session.organisationId));

    const covered = await tx
      .select({ userId: statutoryNotificationLearners.userId })
      .from(statutoryNotificationLearners)
      .where(eq(statutoryNotificationLearners.notificationId, notificationId));

    return leisaRows(tx, provider ?? null, covered.map((c) => c.userId));
  });
}

/**
 * The LEISA for a cohort's current learners, before anything is drafted (job
 * sheet D19, Heidi and Roland, 8 October 2026: the LEISA "must be explicitly
 * utilised as the starting point for building a new cohort"). What each
 * learner still lacks, and where each stands against the deadline.
 */
export async function cohortLeisa(session: AuthenticatedSession, cohortId: string) {
  assertSessionCan(session, "report:statutory");
  const today = new Date().toISOString().slice(0, 10);
  const due = (await dueWithin(session.organisationId, today)).filter((row) => row.cohortId === cohortId);
  const workbook = await withTenant(session.organisationId, async (tx) => {
    const [provider] = await tx
      .select({ sdpCode: organisations.accreditationNumber, name: organisations.legalName })
      .from(organisations)
      .where(eq(organisations.id, session.organisationId));
    const members = await tx
      .select({ userId: cohortMembers.userId })
      .from(cohortMembers)
      .where(and(eq(cohortMembers.cohortId, cohortId), isNull(cohortMembers.leftAt)));
    return leisaRows(tx, provider ?? null, members.map((member) => member.userId));
  });
  return { ...workbook, due };
}

async function leisaRows(
  tx: TenantDatabase,
  provider: { sdpCode: string | null; name: string } | null,
  ids: string[],
): Promise<LeisaWorkbook> {
    const providerName = provider?.name ?? "";
    if (ids.length === 0) return { rows: [], problems: [], providerName };

    const people = await tx
      .select({
        id: users.id,
        firstName: users.firstName,
        lastName: users.lastName,
        email: users.email,
        nationalId: users.nationalId,
        dateOfBirth: users.dateOfBirth,
        gender: users.gender,
        equityCode: users.equityCode,
        disabilityCode: users.disabilityCode,
        nationality: users.nationality,
        consentGivenAt: users.consentGivenAt,
      })
      .from(users)
      .where(inArray(users.id, ids));

    const profiles = await tx
      .select()
      .from(learnerProfiles)
      .where(inArray(learnerProfiles.userId, ids));

    const enrolled = await tx
      .select({
        userId: enrolments.userId,
        qualificationId: enrolments.qualificationId,
        saqaId: qualifications.saqaId,
        nqfLevel: qualifications.nqfLevel,
        // The accreditation period the data must fall within (D121).
        accreditationStart: qualifications.accreditationStart,
        accreditationEnd: qualifications.accreditationEnd,
        // The date training is expected to finish, which the return asks for.
        completionDate: enrolments.dueDate,
      })
      .from(enrolments)
      .leftJoin(qualifications, eq(qualifications.id, enrolments.qualificationId))
      .where(inArray(enrolments.userId, ids));

    // The second submission's sources (D114): the whole-qualification
    // Statement of Results, the cohort's EISA centre and preparation, and any
    // RPL decision. Latest first, so the first match is the current one.
    const statements = await tx
      .select({ userId: statementsOfResults.userId, qualificationId: statementsOfResults.qualificationId, issuedAt: statementsOfResults.issuedAt })
      .from(statementsOfResults)
      .where(
        and(
          inArray(statementsOfResults.userId, ids),
          isNull(statementsOfResults.studyUnitId),
          isNull(statementsOfResults.revokedAt),
          // Issued means released: checked and signed (D108).
          eq(statementsOfResults.pendingRelease, false),
        ),
      )
      .orderBy(desc(statementsOfResults.issuedAt));
    const placements = await tx
      .select({
        userId: cohortMembers.userId,
        qualificationId: cohorts.qualificationId,
        eisaDate: cohorts.eisaDate,
        centre: cohorts.assessmentCentreCode,
        preparation: cohorts.eisaPreparation,
      })
      .from(cohortMembers)
      .innerJoin(cohorts, eq(cohorts.id, cohortMembers.cohortId))
      .where(and(inArray(cohortMembers.userId, ids), isNull(cohortMembers.leftAt)))
      .orderBy(desc(cohorts.startDate));
    const recognised = await tx
      .select({
        userId: rplApplications.learnerId,
        qualificationId: rplApplications.qualificationId,
        outcome: rplApplications.outcome,
        assessedBy: rplApplications.assessedBy,
      })
      .from(rplApplications)
      .where(inArray(rplApplications.learnerId, ids))
      .orderBy(desc(rplApplications.appliedOn));

    const problems: LeisaWorkbook["problems"] = [];
    const stamp = leisaYmd(new Date());

    const rows = people.map((person) => {
      const profile = profiles.find((p) => p.userId === person.id);
      const enrolment = enrolled.find((e) => e.userId === person.id);
      const who = `${person.firstName} ${person.lastName}`;
      // The LEISA as the provider last submitted it for this qualification
      // (D72), for what the platform's own record does not hold: chiefly the
      // second submission's columns, which nothing else records.
      const records = profile?.leisaRecords ?? null;
      const submitted = records ? (records[enrolment?.saqaId ?? ""] ?? Object.values(records)[0]) : undefined;
      const asSubmitted = (column: (typeof LEISA_COLUMNS)[number]) => submitted?.columns[column] ?? "";

      const need = (value: string | null | undefined, field: string, why: string) => {
        if (!value || !String(value).trim()) problems.push({ learner: who, field, why });
        return value ?? "";
      };

      const disability = person.disabilityCode ?? "";

      const forQualification = <T extends { userId: string; qualificationId: string | null }>(list: T[]) =>
        list.find((item) => item.userId === person.id && item.qualificationId === enrolment?.qualificationId) ??
        list.find((item) => item.userId === person.id);
      const placement = forQualification(placements);
      const rpl = enrolment?.qualificationId
        ? recognised.find((r) => r.userId === person.id && r.qualificationId === enrolment.qualificationId)
        : undefined;
      const readiness = readinessColumns({
        statementIssuedOn: enrolment?.qualificationId
          ? (statements.find((s) => s.userId === person.id && s.qualificationId === enrolment.qualificationId)?.issuedAt ?? null)
          : null,
        eisaDate: placement?.eisaDate ?? null,
        assessmentCentreCode: placement?.centre ?? null,
        preparation: placement?.preparation ?? null,
        rplOutcome: rpl?.outcome ?? null,
        rplAssessedBy: rpl?.assessedBy ?? null,
        nqfLevel: enrolment?.nqfLevel ?? null,
        flc: profile?.flc ?? null,
        flcNumber: profile?.flcStatementNumber ?? null,
        imported: {
          status: asSubmitted("StatementofResultsStatus"),
          issueDate: leisaYmdFrom(asSubmitted("StatementofResultsIssueDate")),
          centre: asSubmitted("AssessmentCentreCode"),
          readiness: asSubmitted("LearnerReadinessforEISATypeId"),
        },
      });
      for (const problem of readiness.problems) problems.push({ learner: who, ...problem });

      // Within the provider's accreditation period for the programme (D121).
      const outside = enrolment
        ? leisaAccreditationProblem(
            { start: enrolment.accreditationStart, end: enrolment.accreditationEnd },
            new Date().toISOString().slice(0, 10),
            enrolment.completionDate ? enrolment.completionDate.toISOString().slice(0, 10) : null,
          )
        : null;
      if (outside) problems.push({ learner: who, field: "Accreditation period", why: outside });

      const row = {
        SDPCode: need(provider?.sdpCode, "SDP code", "The provider's own accreditation number, from the tenant's settings."),
        QualificationId: need(enrolment?.saqaId, "Qualification", "The SAQA identifier of what the learner is enrolled on."),
        NationalId: person.nationalId ?? "",
        LearnerAlternateID: profile?.alternateId ?? "",
        // The QCTO's code, never our label: 533 when the national ID is the
        // identifier, 527, 538 or 565 for the alternative document.
        AlternativeIdType:
          qctoAlternateIdType(profile?.alternateIdType ?? null, Boolean(person.nationalId?.trim())) ??
          asSubmitted("AlternativeIdType"),
        EquityCode: need(person.equityCode, "Equity code", "Required on every learner record."),
        NationalityCode: need(person.nationality, "Nationality", "Required on every learner record."),
        HomeLanguageCode: need(profile?.homeLanguageCode, "Home language", "From the learner's enrolment form."),
        GenderCode: need(person.gender, "Gender", "Required and must match the identity number."),
        CitizenResidentStatusCode: need(profile?.citizenResidentStatusCode, "Citizenship", "From the learner's enrolment form."),
        SocioeconomicStatusCode: need(profile?.socioeconomicStatusCode, "Employment status", "From the learner's enrolment form."),
        DisabilityStatusCode: disability,
        DisabilityRating:
          disability && disability !== "N"
            ? need(profile?.disabilityRating, "Disability rating", "A disability is recorded, so the QCTO requires how much difficulty it causes.")
            : "",
        ImmigrantStatus: need(profile?.immigrantStatus, "Immigrant status", "From the learner's enrolment form."),
        LearnerLastName: person.lastName,
        LearnerFirstName: person.firstName,
        LearnerMiddleName: profile?.middleName ?? "",
        LearnerTitle: profile?.title ?? "",
        LearnerBirthDate: person.dateOfBirth
          ? leisaYmd(person.dateOfBirth)
          : need(null, "Date of birth", "Required. It is contained in the identity number."),
        LearnerHomeAddress1: need(profile?.homeAddress1, "Home address", "From the learner's enrolment form."),
        LearnerHomeAddress2: profile?.homeAddress2 ?? "",
        LearnerHomeAddress3: profile?.homeAddress3 ?? "",
        LearnerPostalAddress1: profile?.postalAddress1 ?? "",
        LearnerPostalAddress2: profile?.postalAddress2 ?? "",
        LearnerPostalAddress3: profile?.postalAddress3 ?? "",
        LearnerHomeAddressPostalCode: need(profile?.homeAddressPostalCode, "Home postal code", "From the learner's enrolment form."),
        LearnerPostalAddressPostCode: profile?.postalAddressPostalCode ?? "",
        // Digits only, as the guideline allows for every number column.
        LearnerPhoneNumber: leisaPhone(profile?.phoneNumber),
        LearnerCellPhoneNumber: leisaPhone(need(profile?.cellPhoneNumber, "Cell phone", "From the learner's enrolment form.")),
        LearnerFaxNumber: leisaPhone(profile?.faxNumber),
        LearnerEmailAddress: person.email,
        ProvinceCode: need(profile?.provinceCode, "Province", "The province the learner works in."),
        STATSSAAreaCode: need(profile?.statssaAreaCode, "STATSSA area code", "From the STATSSA area code list the QCTO publishes."),
        /**
         * POPIA. `Yes` and the date, because the return asks for both and
         * consent without a date is not evidence of anything. `No` leaves
         * the date blank, as the guideline says, and is reported.
         */
        POPIActAgree: person.consentGivenAt
          ? "Yes"
          : (need(null, "POPIA agreement", "The learner has not agreed on the enrolment form."), "No"),
        POPIActDate: person.consentGivenAt ? leisaYmd(person.consentGivenAt) : "",
        ExpectedTrainingCompletionDate: enrolment?.completionDate
          ? leisaYmd(enrolment.completionDate)
          : need(null, "Expected completion date", "Required. The date training is expected to finish, from the cohort."),
        // The second submission, from the platform's own records (D114).
        ...readiness.columns,
        DateStamp: stamp,
      } as LeisaRow;

      return row;
    });

    return { rows, problems, providerName };
}

/** A date as the QCTO writes it: `yyyymmdd`, "not a date format field". */
export function leisaYmd(date: Date): string {
  return date.toISOString().slice(0, 10).replace(/-/g, "");
}

/** A date somebody else wrote (an imported LEISA), put into `yyyymmdd`, or left as it was if it is not a date. */
export function leisaYmdFrom(value: string): string {
  if (!value.trim()) return "";
  // Not leisaDate from leisa-import: that module reads LEISA_COLUMNS from this
  // one as it loads, so importing back would be circular.
  const digits = value.replace(/\D/g, "");
  if (digits.length !== 8) return value;
  const [year, month, day] = [digits.slice(0, 4), digits.slice(4, 6), digits.slice(6, 8)].map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  const real = date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  return real ? digits : value;
}

/**
 * A telephone number as the guideline allows it: digits only. A South African
 * number written internationally (+27 82 ...) becomes the local 082 ...
 */
export function leisaPhone(value: string | null | undefined): string {
  const digits = (value ?? "").replace(/\D/g, "");
  if (digits.startsWith("27") && digits.length === 11) return `0${digits.slice(2)}`;
  return digits;
}

/** The sheet's name in the QCTO's own template, so the file opens as theirs does. */
export const LEISA_SHEET = "2 - Learner Enrolment and EISA.";

/**
 * The QCTO's file name: `LEISAyyyymmdd-` and the provider's name as on its
 * accreditation letter. Only the characters no file system accepts are taken
 * out.
 */
export function leisaFilename(providerLegalName: string, on = new Date()): string {
  const name = providerLegalName.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim();
  return `LEISA${leisaYmd(on)}-${name}.xlsx`;
}

/**
 * The workbook the QCTO takes: Excel, the forty-three columns in their order,
 * every cell held as text (job sheet D118). The guideline: "All data in the
 * Excel sheet must be entered as TEXT", and the file "should be submitted only
 * in Excel". Text cells are also what keep `01` from becoming `1` when the
 * coordinator opens it to check it (D115), which is where the zero was lost.
 */
export async function leisaXlsx(workbook: LeisaWorkbook): Promise<Uint8Array> {
  return writeXlsx([
    {
      name: LEISA_SHEET,
      asText: true,
      rows: [[...LEISA_COLUMNS], ...workbook.rows.map((row) => LEISA_COLUMNS.map((column) => row[column] ?? ""))],
      widths: LEISA_COLUMNS.map((column) => Math.max(12, Math.min(column.length + 2, 34))),
    },
  ]);
}
