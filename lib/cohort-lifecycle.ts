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
import { cohortLeisa } from "./statutory-notification";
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
  mockScore: number | null;
  mockOn: string | null;
  mockNote: string | null;
  finalOutcome: string | null;
  finalOutcomeOn: string | null;
};

export type Milestone =
  | { key: "payment" | "learners" | "qcto" | "plan" | "sessions" | "activate" | "induction" | "eisaDates" | "register" | "mock" | "outcomes" | "archive" | "none" }
  | { key: "eisa"; days: number; date: string };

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
};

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

  return {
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
  return assemble(facts, grid, dataMissing);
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
