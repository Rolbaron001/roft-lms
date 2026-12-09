import { and, count, countDistinct, eq, inArray, isNotNull, isNull, or } from "drizzle-orm";
import { withTenant, type TenantDatabase } from "@/db/client";
import {
  attendanceRecords,
  cohortArchives,
  cohortFiles,
  cohortMembers,
  cohortSessions,
  cohorts,
  enrolmentDocuments,
  qualifications,
  statutoryNotificationLearners,
  statutoryNotifications,
  stepReleases,
  users,
} from "@/db/schema";
import { assertSessionCan, type AuthenticatedSession } from "./session";
import { CohortError } from "./cohorts";
import { cohortGrid } from "./tracker";
import { cache } from "react";
import { cohortLeisa, notificationDue } from "./statutory-notification";
import { qualificationOfCohort } from "./schedule";
import { cohortsWithin, inReach, reachWithin } from "./staff-scope";
import {
  activationGates,
  canActivate,
  eisaCountdown,
  eligibilityOf,
  enrolmentOf,
  inductionOf,
  mockOf,
  nextPoint,
  stepsToNext,
  outcomeOf,
  stageOf,
  standingOf,
  type CohortStage,
  type Gate,
  type LearnerFlags,
  type StageFacts,
  type WorkCell,
} from "./cohort-lifecycle-shape";

/**
 * Heidi's learner life cycle for one cohort (job sheet D99): its stage, what
 * stands between it and activation, and each learner's six flags, all worked
 * out from what the platform already holds. The rules are in
 * lib/cohort-lifecycle-shape.ts; this file only gathers the facts.
 *
 * What the platform holds and uses: the payment (Payments), the learners and
 * their LEISA submissions with the QCTO's acknowledgement, the calendar and
 * class sessions with their registers, facilitation plans in the cohort file,
 * the assessment grid, the archive. What a person records here because the
 * platform cannot know it: the activation, the EISA entries, the mock score
 * and the final outcome (on the cohort membership).
 */

export type LifecycleLearner = {
  userId: string;
  name: string;
  left: boolean;
  flags: LearnerFlags;
  overdue: number;
  failed: number;
  eisaRegistration: string | null;
  eisaRegistrationOn: string | null;
  /** The assessment partner's candidate number for this learner (D124). */
  eisaCandidateNumber: string | null;
  mockScore: number | null;
  mockOn: string | null;
  mockNote: string | null;
  finalOutcome: string | null;
  finalOutcomeOn: string | null;
};

export type Milestone =
  | { key: "payment" | "learners" | "qcto" | "plan" | "sessions" | "activate" | "induction" | "eisaDates" | "register" | "mock" | "outcomes" | "archive" | "none" }
  | { key: "eisa"; days: number; date: string };

/**
 * One point on the cohort's tracker (Roland, 6 December 2026, D105): what is
 * supposed to be done, in the order it is done, each with its date from the
 * calendar where it has one, whether it is done, still to do or overdue, and
 * where it is done. Words are left to the page: `key` and `detail` are codes.
 */
export type TrackPoint = {
  key:
    | "payment"
    | "learners"
    | "leisaData"
    | "calendar"
    | "sessions"
    | "inductionDated"
    | "activate"
    | "inductionHeld"
    | "leisaSubmitted"
    | "learning"
    | "eisaDate"
    | "entries"
    | "mock"
    | "eisa"
    | "archive";
  state: "done" | "todo" | "overdue";
  /** The date it falls on, or was done on (YYYY-MM-DD). */
  date: string | null;
  /** A second date, for a span (the learning: start to end). */
  until?: string | null;
  detail?: { code: string; values?: Record<string, string | number> };
  href: string;
};

export type CohortLifecycle = {
  cohort: {
    id: string;
    name: string;
    code: string | null;
    clientName: string | null;
    qualificationTitle: string | null;
    startDate: string;
    eisaDate: string | null;
    eisaRegistrationDate: string | null;
    mockPassMark: number;
    expectedLearners: number | null;
    activatedAt: Date | null;
    paymentReference: string | null;
  };
  stage: CohortStage;
  facts: StageFacts;
  gates: Gate[];
  canActivate: boolean;
  learners: LifecycleLearner[];
  counts: {
    enrolled: number;
    expected: number;
    qctoSubmitted: number;
    qctoRegistered: number;
    pendingData: number;
    inductionAttended: number;
    atRisk: number;
    behind: number;
    eligible: number;
    entered: number;
    confirmed: number;
    mockDone: number;
    needsRemediation: number;
    outcomes: number;
    competent: number;
  };
  /** Share of the cohort's work assessed competent, as a percentage; null with no work. */
  progress: number | null;
  formativePassRate: number | null;
  summativePassRate: number | null;
  awaitingMarking: number;
  attendance: { induction: number | null; lectures: number | null };
  facilitation: { lectures: number; withPlan: number; missing: { id: string; date: string; title: string | null }[] };
  eisa: { due: boolean; sat: boolean; days: number | null };
  /** Amber: the EISA is within 90 days and the entries are not confirmed. Red: something past its date with nothing logged. */
  alert: "red" | "amber" | null;
  overdueSessions: number;
  missedWork: number;
  next: Milestone;
  /** The tracker: every point from payment to archive, in order (D105). */
  track: TrackPoint[];
  /** The one next thing, the same on the tracker, the step bar and the cohorts list. */
  nextPoint: TrackPoint | null;
  /** Everything open up to and including the next point, in the order it is done (6 December 2026). */
  nextSteps: TrackPoint[];
};

/** The LEISA's deadline for a cohort's learners, where the reader may see it. */
type LeisaDue = { dueOn: string | null } | null;

const percent = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : null);
const SESSION_KINDS_WITH_REGISTERS = ["induction", "lecture", "revision", "summative", "mock_eisa", "workplace_induction"] as const;

async function gather(session: AuthenticatedSession, tx: TenantDatabase, cohortId: string, today: string) {
  const [cohort] = await tx
    .select({
      row: cohorts,
      qualificationTitle: qualifications.title,
    })
    .from(cohorts)
    .leftJoin(qualifications, eq(qualifications.id, cohorts.qualificationId))
    .where(eq(cohorts.id, cohortId));
  if (!cohort) throw new CohortError("No such cohort.", "not_found");
  if (!inReach(await reachWithin(tx, session), { cohortId })) {
    throw new CohortError("This is not one of the programmes you are assigned to.", "not_permitted");
  }

  const members = await tx
    .select({
      userId: cohortMembers.userId,
      firstName: users.firstName,
      lastName: users.lastName,
      leftAt: cohortMembers.leftAt,
      eisaRegistration: cohortMembers.eisaRegistration,
      eisaRegistrationOn: cohortMembers.eisaRegistrationOn,
      eisaCandidateNumber: cohortMembers.eisaCandidateNumber,
      mockScore: cohortMembers.mockScore,
      mockOn: cohortMembers.mockOn,
      mockNote: cohortMembers.mockNote,
      finalOutcome: cohortMembers.finalOutcome,
      finalOutcomeOn: cohortMembers.finalOutcomeOn,
    })
    .from(cohortMembers)
    .innerJoin(users, eq(users.id, cohortMembers.userId))
    .where(eq(cohortMembers.cohortId, cohortId))
    .orderBy(users.lastName, users.firstName);
  const active = members.filter((member) => member.leftAt === null);
  const ids = active.map((member) => member.userId);

  // The LEISA: submitted, or acknowledged by the QCTO, for each learner.
  const qcto = new Map<string, "submitted" | "acknowledged">();
  if (ids.length > 0) {
    const sent = await tx
      .select({ userId: statutoryNotificationLearners.userId, status: statutoryNotifications.status })
      .from(statutoryNotificationLearners)
      .innerJoin(statutoryNotifications, eq(statutoryNotifications.id, statutoryNotificationLearners.notificationId))
      .where(
        and(
          inArray(statutoryNotificationLearners.userId, ids),
          inArray(statutoryNotifications.status, ["submitted", "acknowledged"]),
          or(eq(statutoryNotifications.cohortId, cohortId), isNull(statutoryNotifications.cohortId)),
        ),
      );
    for (const row of sent) {
      if (row.status === "acknowledged" || !qcto.has(row.userId)) qcto.set(row.userId, row.status as "submitted" | "acknowledged");
    }
  }

  const [selfPaid] = ids.length
    ? await tx
        .select({ n: countDistinct(enrolmentDocuments.userId) })
        .from(enrolmentDocuments)
        .where(and(inArray(enrolmentDocuments.userId, ids), eq(enrolmentDocuments.kind, "proof_of_payment"), eq(enrolmentDocuments.verification, "accepted")))
    : [{ n: 0 }];

  const [dated] = await tx
    .select({ n: count() })
    .from(stepReleases)
    .where(and(eq(stepReleases.cohortId, cohortId), or(isNotNull(stepReleases.opensAfterDays), isNotNull(stepReleases.releasedAt))));

  const sessions = await tx
    .select({
      id: cohortSessions.id,
      kind: cohortSessions.kind,
      title: cohortSessions.title,
      date: cohortSessions.scheduledDate,
      status: cohortSessions.status,
    })
    .from(cohortSessions)
    .where(eq(cohortSessions.cohortId, cohortId));
  const sessionIds = sessions.map((one) => one.id);
  const marks = sessionIds.length
    ? await tx
        .select({ sessionId: attendanceRecords.sessionId, userId: attendanceRecords.userId, status: attendanceRecords.status })
        .from(attendanceRecords)
        .where(inArray(attendanceRecords.sessionId, sessionIds))
    : [];
  const plans = sessionIds.length
    ? await tx
        .select({ sessionId: cohortFiles.sessionId })
        .from(cohortFiles)
        .where(and(eq(cohortFiles.cohortId, cohortId), eq(cohortFiles.kind, "facilitation_plan"), isNotNull(cohortFiles.sessionId)))
    : [];

  const [archived] = await tx
    .select({ n: count() })
    .from(cohortArchives)
    .where(and(eq(cohortArchives.cohortId, cohortId), inArray(cohortArchives.status, ["verified", "removed"])));

  const qualification = await qualificationOfCohort(tx, cohort.row);
  const qctoRequired = qualification !== null;
  cohort.qualificationTitle = qualification?.title ?? null;

  return { cohort, members, active, qcto, selfPaid: selfPaid.n, dated: dated.n, sessions, marks, plans, archived: archived.n > 0, qctoRequired, today };
}

function assemble(
  facts: Awaited<ReturnType<typeof gather>>,
  grid: Awaited<ReturnType<typeof cohortGrid>> | null,
  dataMissing: Set<string>,
  leisaDue: LeisaDue = null,
): CohortLifecycle {
  const { cohort, members, active, qcto, sessions, marks, plans, today } = facts;
  const row = cohort.row;

  // Each learner's work, as the grid holds it.
  const workOf = new Map<string, WorkCell[]>();
  for (const learner of grid?.learners ?? []) {
    workOf.set(
      learner.userId,
      learner.cells.map((cell) => {
        const column = grid!.assessments.find((one) => one.id === cell.assessmentId);
        return { purpose: column?.purpose ?? "formative", dueOn: column?.dueOn ?? null, status: cell.status };
      }),
    );
  }

  const inductions = sessions.filter((one) => one.kind === "induction" && one.status !== "cancelled");
  const registerTaken = new Set(marks.map((mark) => mark.sessionId));
  const markOf = (sessionId: string, userId: string) => marks.find((mark) => mark.sessionId === sessionId && mark.userId === userId)?.status ?? null;

  const learners: LifecycleLearner[] = members.map((member) => {
    const cells = workOf.get(member.userId) ?? [];
    const standing = standingOf(cells, today);
    const left = member.leftAt !== null;
    return {
      userId: member.userId,
      name: `${member.firstName} ${member.lastName}`,
      left,
      overdue: standing.overdue,
      failed: standing.failed,
      eisaRegistration: member.eisaRegistration,
      eisaRegistrationOn: member.eisaRegistrationOn,
      eisaCandidateNumber: member.eisaCandidateNumber,
      mockScore: member.mockScore,
      mockOn: member.mockOn,
      mockNote: member.mockNote,
      finalOutcome: member.finalOutcome,
      finalOutcomeOn: member.finalOutcomeOn,
      flags: {
        enrolment: enrolmentOf({ dataMissing: dataMissing.has(member.userId), qcto: qcto.get(member.userId) ?? null }),
        induction: inductionOf(
          inductions.map((one) => ({ date: one.date, registerTaken: registerTaken.has(one.id), status: markOf(one.id, member.userId) })),
          today,
        ),
        standing: standing.standing,
        eligibility: eligibilityOf(cells, member.eisaRegistration),
        mock: mockOf(member.mockScore, row.mockPassMark),
        outcome: outcomeOf(member.finalOutcome, left),
      },
    };
  });
  const current = learners.filter((learner) => !learner.left);
  const flagged = (test: (flags: LearnerFlags) => boolean) => current.filter((learner) => test(learner.flags)).length;

  const counts = {
    enrolled: current.length,
    expected: row.expectedLearners ?? current.length,
    qctoSubmitted: flagged((f) => f.enrolment === "qcto_submitted" || f.enrolment === "qcto_registered"),
    qctoRegistered: flagged((f) => f.enrolment === "qcto_registered"),
    pendingData: flagged((f) => f.enrolment === "pending_data"),
    inductionAttended: flagged((f) => f.induction === "attended"),
    atRisk: flagged((f) => f.standing === "at_risk"),
    behind: flagged((f) => f.standing === "behind_schedule"),
    eligible: flagged((f) => f.eligibility !== "not_eligible"),
    entered: current.filter((learner) => learner.eisaRegistration !== null).length,
    confirmed: flagged((f) => f.eligibility === "registered"),
    mockDone: current.filter((learner) => learner.eisaRegistration !== null && learner.mockScore !== null).length,
    needsRemediation: flagged((f) => f.mock === "needs_remediation"),
    outcomes: current.filter((learner) => learner.finalOutcome !== null).length,
    competent: flagged((f) => f.outcome === "competent"),
  };

  const eisa = eisaCountdown(row.eisaDate, today);
  const paid = Boolean(row.paymentReceivedAt) || (active.length > 0 && facts.selfPaid >= active.length);
  const stageFacts: StageFacts = {
    cancelled: row.status === "cancelled",
    archived: facts.archived,
    paid,
    qctoRequired: facts.qctoRequired,
    learners: current.length,
    expected: row.expectedLearners,
    qctoSubmitted: current.length > 0 && counts.qctoSubmitted >= current.length,
    planned: row.releaseMode === "open" || facts.dated > 0,
    sessions: sessions.length > 0,
    activated: row.activatedAt !== null,
    eisaDue: eisa.due,
    eisaSat: eisa.sat,
    eligible: counts.eligible,
    registeredConfirmed: counts.confirmed,
    mockDone: counts.mockDone,
    entered: counts.entered,
    outcomes: counts.outcomes,
  };
  const stage = stageOf(stageFacts);
  const gates = activationGates(stageFacts);

  // The work: how much is competent, the pass rates, what waits for marking.
  const currentIds = new Set(current.map((learner) => learner.userId));
  const cells = [...workOf.entries()].filter(([userId]) => currentIds.has(userId)).flatMap(([, list]) => list);
  const decided = (purpose: string) => cells.filter((cell) => cell.purpose === purpose && (cell.status === "competent" || cell.status === "not_yet_competent" || cell.status === "remediation" || cell.status === "redo"));
  const passRate = (purpose: string) => percent(decided(purpose).filter((cell) => cell.status === "competent").length, decided(purpose).length);
  const missedWork = new Set(
    cells.filter((cell) => cell.dueOn && cell.dueOn < today && ["not_started", "draft"].includes(cell.status)).map((cell) => `${cell.purpose}:${cell.dueOn}`),
  ).size;

  // Attendance at the induction, and at lectures whose register is taken.
  const lectures = sessions.filter((one) => one.kind === "lecture" && one.status !== "cancelled");
  const lectureMarks = marks.filter((mark) => lectures.some((one) => one.id === mark.sessionId) && currentIds.has(mark.userId));
  const withPlan = new Set(plans.map((plan) => plan.sessionId));

  // Past their date with nothing logged (her red row): still "scheduled" and no register taken.
  const overdueSessions = sessions.filter(
    (one) =>
      SESSION_KINDS_WITH_REGISTERS.includes(one.kind as (typeof SESSION_KINDS_WITH_REGISTERS)[number]) &&
      one.status === "scheduled" &&
      one.date < today &&
      !registerTaken.has(one.id),
  ).length;

  const entriesConfirmed = counts.entered > 0 && counts.confirmed >= counts.entered;
  const finished = stage === "completed" || stage === "archived" || stage === "cancelled";
  const alert: CohortLifecycle["alert"] = finished
    ? null
    : stage !== "draft" && stage !== "pending_setup" && stage !== "ready_for_induction" && (overdueSessions > 0 || missedWork > 0)
      ? "red"
      : eisa.due && !entriesConfirmed
        ? "amber"
        : null;

  const next = ((): Milestone => {
    const failing = gates.find((gate) => !gate.ok);
    switch (stage) {
      case "draft":
        return { key: "payment" };
      case "pending_setup":
        return { key: failing?.key ?? "activate" };
      case "ready_for_induction":
        return { key: "activate" };
      case "active":
        if (counts.inductionAttended === 0 && inductions.length === 0) return { key: "induction" };
        if (!row.eisaDate) return { key: "eisaDates" };
        if (eisa.due && !entriesConfirmed) return { key: "register" };
        return { key: "eisa", days: eisa.days ?? 0, date: row.eisaDate };
      case "eisa_prep":
        return { key: "mock" };
      case "awaiting_eisa":
        return row.eisaDate && !eisa.sat ? { key: "eisa", days: eisa.days ?? 0, date: row.eisaDate } : { key: "outcomes" };
      case "completed":
        return { key: "archive" };
      default:
        return { key: "none" };
    }
  })();

  // ---- The tracker (D105): every point in order, its date, its state, where it is done.
  const id = row.id;
  const isoOf = (value: Date | null) => (value ? value.toISOString().slice(0, 10) : null);
  const point = (
    key: TrackPoint["key"],
    done: boolean,
    href: string,
    extra: { date?: string | null; until?: string | null; due?: string | null; attention?: boolean; detail?: TrackPoint["detail"] } = {},
  ): TrackPoint => ({
    key,
    state: done ? "done" : extra.attention || (extra.due && extra.due < today) ? "overdue" : "todo",
    date: extra.date ?? extra.due ?? null,
    until: extra.until,
    detail: extra.detail,
    href,
  });
  const firstInduction = [...inductions].sort((a, b) => a.date.localeCompare(b.date))[0] ?? null;
  const inductionHeld = inductions.some((one) => registerTaken.has(one.id));
  const mocks = sessions.filter((one) => one.kind === "mock_eisa" && one.status !== "cancelled").sort((a, b) => a.date.localeCompare(b.date));
  const ended = Boolean(row.endDate && row.endDate < today) || row.status === "finished";
  const track: TrackPoint[] = [
    point("payment", stageFacts.paid, `/payments?cohort=${id}`, { date: isoOf(row.paymentReceivedAt) }),
    point("learners", stageFacts.learners > 0 && stageFacts.learners >= (row.expectedLearners ?? 0), `/cohorts/${id}/learners#add-learners`, {
      detail: { code: "track.d.enrolled", values: { enrolled: counts.enrolled, expected: counts.expected } },
    }),
    ...(facts.qctoRequired
      ? [
          point("leisaData", current.length > 0 && counts.pendingData === 0, `/cohorts/${id}/learners#leisa`, {
            detail: counts.pendingData > 0 ? { code: "track.d.pendingData", values: { count: counts.pendingData } } : undefined,
          }),
        ]
      : []),
    point("calendar", stageFacts.planned, `/cohorts/${id}/plan`),
    point("sessions", sessions.length > 0, `/cohorts/${id}/sessions?kind=lecture#add-session`, {
      detail: sessions.length > 0 ? { code: "track.d.sessions", values: { count: sessions.length } } : undefined,
    }),
    point("inductionDated", Boolean(firstInduction), `/cohorts/${id}/sessions?kind=induction#add-session`, { date: firstInduction?.date ?? null }),
    point("activate", stageFacts.activated, `/cohorts/${id}/induction#activate`, {
      date: isoOf(row.activatedAt),
      due: stageFacts.activated ? null : (firstInduction?.date ?? row.startDate),
    }),
    point("inductionHeld", inductionHeld, firstInduction ? `/cohorts/${id}/sessions/${firstInduction.id}` : `/cohorts/${id}/induction`, {
      due: firstInduction?.date ?? null,
      detail: inductionHeld && current.length > 0 ? { code: "track.d.attended", values: { count: counts.inductionAttended, total: current.length } } : undefined,
    }),
    ...(facts.qctoRequired
      ? [
          point("leisaSubmitted", current.length > 0 && counts.qctoSubmitted >= current.length, `/statutory/notify#draft`, {
            due: leisaDue?.dueOn ?? null,
            detail: { code: "track.d.submitted", values: { submitted: counts.qctoSubmitted, total: current.length, registered: counts.qctoRegistered } },
          }),
        ]
      : []),
    point("learning", ended, `/cohorts/${id}/today`, {
      date: row.startDate,
      until: row.endDate,
      attention: stageFacts.activated && (overdueSessions > 0 || missedWork > 0 || counts.atRisk > 0),
      detail:
        overdueSessions > 0
          ? { code: "track.d.registers", values: { count: overdueSessions } }
          : missedWork > 0
            ? { code: "track.d.missedWork", values: { count: missedWork } }
            : counts.atRisk + counts.behind > 0
              ? { code: "track.d.standing", values: { atRisk: counts.atRisk, behind: counts.behind } }
              : percent(cells.filter((cell) => cell.status === "competent").length, cells.length) !== null
                ? { code: "track.d.progress", values: { percent: percent(cells.filter((cell) => cell.status === "competent").length, cells.length)! } }
                : undefined,
    }),
    // The EISA's points only where there is one: a qualification, or a date
    // recorded. Training with no external assessment is not held by them.
    ...(facts.qctoRequired || row.eisaDate
      ? [
          point("eisaDate", Boolean(row.eisaDate), `/cohorts/${id}/eisa#eisa-dates`, { date: row.eisaDate }),
          point("entries", entriesConfirmed && counts.entered >= counts.eligible, `/cohorts/${id}/eisa#entries`, {
            due: row.eisaRegistrationDate,
            detail: row.eisaDate ? { code: "track.d.entries", values: { eligible: counts.eligible, entered: counts.entered, confirmed: counts.confirmed } } : undefined,
          }),
          point("mock", counts.entered > 0 && counts.mockDone >= counts.entered, mocks.length > 0 ? `/cohorts/${id}/eisa#mock-outcomes` : `/cohorts/${id}/sessions?kind=mock_eisa#add-session`, {
            date: mocks[0]?.date ?? null,
            detail: counts.needsRemediation > 0 ? { code: "track.d.remediation", values: { count: counts.needsRemediation } } : undefined,
          }),
          point("eisa", current.length > 0 && counts.outcomes >= current.length, `/cohorts/${id}/eisa#mock-outcomes`, {
            date: row.eisaDate,
            attention: eisa.sat && counts.outcomes < current.length,
            detail: counts.outcomes > 0 ? { code: "track.d.outcomes", values: { outcomes: counts.outcomes, competent: counts.competent, total: current.length } } : undefined,
          }),
        ]
      : []),
    point("archive", facts.archived, `/cohorts/${id}/archive`),
  ];

  const upNext = nextPoint(track, { eisaOpen: eisa.due || eisa.sat, ended });
  return {
    track,
    nextPoint: upNext,
    nextSteps: stepsToNext(track, upNext),
    cohort: {
      id: row.id,
      name: row.name,
      code: row.code,
      clientName: row.clientName,
      qualificationTitle: cohort.qualificationTitle,
      startDate: row.startDate,
      eisaDate: row.eisaDate,
      eisaRegistrationDate: row.eisaRegistrationDate,
      mockPassMark: row.mockPassMark,
      expectedLearners: row.expectedLearners,
      activatedAt: row.activatedAt,
      paymentReference: row.paymentReference,
    },
    stage,
    facts: stageFacts,
    gates,
    canActivate: canActivate(stageFacts),
    learners,
    counts,
    progress: percent(cells.filter((cell) => cell.status === "competent").length, cells.length),
    formativePassRate: passRate("formative"),
    summativePassRate: passRate("summative"),
    awaitingMarking: cells.filter((cell) => cell.status === "submitted").length,
    attendance: {
      induction: inductions.some((one) => registerTaken.has(one.id)) ? percent(counts.inductionAttended, current.length) : null,
      lectures: percent(lectureMarks.filter((mark) => mark.status === "present").length, lectureMarks.length),
    },
    facilitation: {
      lectures: lectures.length,
      withPlan: lectures.filter((one) => withPlan.has(one.id)).length,
      missing: lectures.filter((one) => !withPlan.has(one.id)).sort((a, b) => a.date.localeCompare(b.date)).map((one) => ({ id: one.id, date: one.date, title: one.title })),
    },
    eisa,
    alert,
    overdueSessions,
    missedWork,
    next,
  };
}

/**
 * The same, worked out once per page however many parts of it ask (React's
 * `cache`): the step bar and the page body both read it.
 */
export const cohortLifecycleOnce = cache((session: AuthenticatedSession, cohortId: string) => cohortLifecycle(session, cohortId));

/** One cohort's life cycle. */
export async function cohortLifecycle(session: AuthenticatedSession, cohortId: string, today = new Date().toISOString().slice(0, 10)): Promise<CohortLifecycle> {
  assertSessionCan(session, "enrolment:read_all");
  const facts = await withTenant(session.organisationId, (tx) => gather(session, tx, cohortId, today));
  const grid = await cohortGrid(session, cohortId).catch(() => null);
  // Learners whose LEISA still lacks something, where this person may see the LEISA.
  const dataMissing = new Set<string>();
  if (facts.qctoRequired && session.permissions.includes("report:statutory") && facts.active.length > 0) {
    const leisa = await cohortLeisa(session, cohortId).catch(() => null);
    for (const problem of leisa?.problems ?? []) {
      const who = facts.active.find((member) => `${member.firstName} ${member.lastName}` === problem.learner);
      if (who) dataMissing.add(who.userId);
    }
  }
  // The QCTO's deadline: 21 working days from the induction, the earliest still open.
  const leisaDue = facts.qctoRequired
    ? await notificationDue(session, today)
        .then((rows) => {
          const open = rows.filter((one) => one.cohortId === cohortId && one.dueOn && one.state !== "notified").map((one) => one.dueOn!).sort();
          const any = rows.filter((one) => one.cohortId === cohortId && one.dueOn).map((one) => one.dueOn!).sort();
          return { dueOn: open[0] ?? any[0] ?? null };
        })
        .catch(() => null)
    : null;
  return assemble(facts, grid, dataMissing, leisaDue);
}

/**
 * Every cohort's life cycle, for the tracker's overview (her section 4.1):
 * the cohorts not cancelled or archived, in the reach of whoever is looking.
 */
export async function lifecycleOverview(session: AuthenticatedSession, today = new Date().toISOString().slice(0, 10)) {
  assertSessionCan(session, "enrolment:read_all");
  const ids = await withTenant(session.organisationId, async (tx) =>
    tx
      .select({ id: cohorts.id })
      .from(cohorts)
      .where(and(inArray(cohorts.status, ["planned", "running", "finished"]), cohortsWithin(await reachWithin(tx, session), cohorts.id)))
      .orderBy(cohorts.startDate),
  );
  const all = await Promise.all(ids.map((row) => cohortLifecycle(session, row.id, today)));
  const live = all.filter((one) => one.stage !== "archived" && one.stage !== "cancelled");
  const running = live.filter((one) => one.stage === "active" || one.stage === "eisa_prep");
  return {
    cohorts: live,
    kpis: {
      activeCohorts: running.length,
      // Learners enrolled and not yet confirmed by the QCTO.
      pendingQcto: live.reduce((sum, one) => sum + (one.facts.qctoRequired ? one.counts.enrolled - one.counts.qctoRegistered : 0), 0),
      eisaAlerts: live.filter((one) => one.alert === "amber" || (one.eisa.due && !(one.counts.entered > 0 && one.counts.confirmed >= one.counts.entered))).length,
      atRisk: running.reduce((sum, one) => sum + one.counts.atRisk, 0),
    },
  };
}
