import { and, count, eq, inArray, isNotNull, ne } from "drizzle-orm";
import { withTenant } from "@/db/client";
import {
  attendanceRecords,
  cohortFiles,
  cohortSessions,
  cohorts,
  enrolmentDocuments,
  enrolments,
  feedbackRequests,
  invigilatedSittings,
  workplaceLogbooks,
} from "@/db/schema";
import { assertSessionCan, type AuthenticatedSession } from "./session";
import { getCohort } from "./cohorts";
import { papersState } from "./invigilation";
import { cohortLifecycle } from "./cohort-lifecycle";
import { cohortLeisa } from "./statutory-notification";
import { requiredDocuments } from "./enrolment-document-shape";

/**
 * The monitoring-visit view (job sheet D86, COHORT-FOLDER-REVIEW.md): the
 * questions a QCTO monitor asks of a cohort, in the monitor's order, each
 * answered from what the platform holds, with where the evidence is and each
 * gap named. Nothing is typed in for it; it is a reading of the records.
 *
 * Words are left to the page: each answer carries a code and its numbers.
 */

export type MonitoringState = "answered" | "gap" | "check";

export type MonitoringAnswer = {
  key:
    | "timetable"
    | "plans"
    | "material"
    | "enrolment"
    | "documents"
    | "registers"
    | "induction"
    | "workplace"
    | "records"
    | "assessment"
    | "eisa"
    | "reports";
  state: MonitoringState;
  /** What the platform holds: a phrase code and its numbers. */
  holds: { code: string; values?: Record<string, number | string> }[];
  /** What is missing: a phrase code and its numbers. */
  gaps: { code: string; values?: Record<string, number | string>; /** Where it is put right (D102). */ href?: string }[];
  /** Where the evidence is. */
  href: string;
};

const REGISTER_KINDS = ["induction", "lecture", "revision", "summative", "mock_eisa", "workplace_induction"] as const;

export async function monitoringVisit(session: AuthenticatedSession, cohortId: string, today = new Date().toISOString().slice(0, 10)) {
  assertSessionCan(session, "enrolment:read_all");
  const detail = await getCohort(session, cohortId);
  const life = await cohortLifecycle(session, cohortId, today);
  const ids = life.learners.filter((learner) => !learner.left).map((learner) => learner.userId);

  const held = await withTenant(session.organisationId, async (tx) => {
    const sessions = await tx
      .select({
        id: cohortSessions.id,
        kind: cohortSessions.kind,
        date: cohortSessions.scheduledDate,
        status: cohortSessions.status,
        facilitatorId: cohortSessions.facilitatorId,
      })
      .from(cohortSessions)
      .where(and(eq(cohortSessions.cohortId, cohortId), ne(cohortSessions.status, "cancelled")));
    const sessionIds = sessions.map((one) => one.id);
    const registered = sessionIds.length
      ? await tx.selectDistinct({ sessionId: attendanceRecords.sessionId }).from(attendanceRecords).where(inArray(attendanceRecords.sessionId, sessionIds))
      : [];
    const sittings = sessionIds.length
      ? await tx
          .select({
            sessionId: invigilatedSittings.sessionId,
            invigilatorId: invigilatedSittings.invigilatorId,
            status: invigilatedSittings.status,
            closedAt: invigilatedSittings.closedAt,
            papersDisposedAt: invigilatedSittings.papersDisposedAt,
          })
          .from(invigilatedSittings)
          .where(inArray(invigilatedSittings.sessionId, sessionIds))
      : [];
    const files = await tx
      .select({ kind: cohortFiles.kind, n: count() })
      .from(cohortFiles)
      .where(eq(cohortFiles.cohortId, cohortId))
      .groupBy(cohortFiles.kind);
    const [feedback] = await tx.select({ n: count() }).from(feedbackRequests).where(eq(feedbackRequests.cohortId, cohortId));
    const [logbooks] = ids.length
      ? await tx.select({ n: count() }).from(workplaceLogbooks).where(inArray(workplaceLogbooks.learnerId, ids))
      : [{ n: 0 }];
    const routes = ids.length
      ? await tx
          .select({ userId: enrolments.userId, route: enrolments.route })
          .from(enrolments)
          .where(and(inArray(enrolments.userId, ids), isNotNull(enrolments.route)))
      : [];
    const documents = ids.length
      ? await tx
          .selectDistinct({ userId: enrolmentDocuments.userId, kind: enrolmentDocuments.kind })
          .from(enrolmentDocuments)
          .where(inArray(enrolmentDocuments.userId, ids))
      : [];
    const [cohort] = await tx.select({ facilitatorId: cohorts.facilitatorId }).from(cohorts).where(eq(cohorts.id, cohortId));
    // The cohort's facilitators, to compare with the invigilators.
    const facilitators = new Set([cohort?.facilitatorId, ...sessions.map((one) => one.facilitatorId)].filter((id): id is string => Boolean(id)));
    return {
      sessions,
      registered: new Set(registered.map((row) => row.sessionId)),
      sittings,
      files,
      feedback: feedback.n,
      logbooks: logbooks.n,
      routes,
      documents,
      facilitators,
      assigned: Boolean(cohort?.facilitatorId),
    };
  });

  const fileCount = (kind: string) => held.files.find((row) => row.kind === kind)?.n ?? 0;
  const past = held.sessions.filter((one) => one.date < today && (REGISTER_KINDS as readonly string[]).includes(one.kind));
  const noRegister = past.filter((one) => !held.registered.has(one.id));
  const summatives = held.sessions.filter((one) => one.kind === "summative" || one.kind === "mock_eisa");
  const inductions = held.sessions.filter((one) => one.kind === "induction");
  const inductionHeld = inductions.some((one) => held.registered.has(one.id));
  const answers: MonitoringAnswer[] = [];
  const base = `/cohorts/${cohortId}`;
  const answer = (
    key: MonitoringAnswer["key"],
    href: string,
    holds: MonitoringAnswer["holds"],
    gaps: MonitoringAnswer["gaps"],
    check = false,
  ) => answers.push({ key, href, holds, gaps, state: gaps.length > 0 ? "gap" : check ? "check" : "answered" });

  // 1. Timetables, with the summative assessments planned.
  answer(
    "timetable",
    `/cohorts/${cohortId}/sessions`,
    [{ code: "mon.hold.sessions", values: { count: held.sessions.length, summatives: summatives.length } }],
    [
      ...(held.sessions.length === 0 ? [{ code: "mon.gap.noSessions", href: `${base}/sessions?kind=lecture#add-session` }] : []),
      ...(held.sessions.length > 0 && summatives.length === 0 ? [{ code: "mon.gap.noSummatives", href: `${base}/sessions?kind=summative#add-session` }] : []),
    ],
  );

  // 2. Facilitators' lesson plans, one per lecture.
  answer(
    "plans",
    `/cohorts/${cohortId}/file`,
    [{ code: "mon.hold.plans", values: { with: life.facilitation.withPlan, total: life.facilitation.lectures } }],
    life.facilitation.missing.length > 0 ? [{ code: "mon.gap.plans", values: { count: life.facilitation.missing.length }, href: `${base}/file#facilitationPlans` }] : [],
  );

  // 3. Learning material available to the learners.
  answer(
    "material",
    `/cohorts/${cohortId}/plan`,
    [{ code: "mon.hold.material", values: { count: detail.steps.length } }],
    detail.steps.length === 0 ? [{ code: "mon.gap.material", href: `${base}/plan` }] : [],
  );

  // 4. The enrolled learners in the QCTO's template, within 21 working days.
  const leisa = life.facts.qctoRequired && session.permissions.includes("report:statutory") ? await cohortLeisa(session, cohortId).catch(() => null) : null;
  if (!life.facts.qctoRequired) {
    answer("enrolment", `/cohorts/${cohortId}/learners`, [{ code: "mon.hold.notQcto" }], []);
  } else if (!leisa) {
    answer("enrolment", `/cohorts/${cohortId}/learners`, [{ code: "mon.hold.leisaSubmitted", values: { submitted: life.counts.qctoSubmitted, total: life.counts.enrolled } }], [], true);
  } else {
    const late = leisa.due.filter((row) => row.notifiedOn && row.dueOn && row.notifiedOn > row.dueOn).length;
    const overdue = leisa.due.filter((row) => row.state === "overdue").length;
    const noInduction = leisa.due.filter((row) => row.state === "no_induction").length;
    answer(
      "enrolment",
      `/cohorts/${cohortId}/learners#leisa`,
      [{ code: "mon.hold.leisaSubmitted", values: { submitted: life.counts.qctoSubmitted, total: life.counts.enrolled } }],
      [
        ...(late > 0 ? [{ code: "mon.gap.leisaLate", values: { count: late } }] : []),
        ...(overdue > 0 ? [{ code: "mon.gap.leisaOverdue", values: { count: overdue }, href: "/statutory/notify#draft" }] : []),
        ...(noInduction > 0 ? [{ code: "mon.gap.leisaNoInduction", values: { count: noInduction }, href: `${base}/sessions?kind=induction#add-session` }] : []),
        ...(life.counts.pendingData > 0 ? [{ code: "mon.gap.leisaData", values: { count: life.counts.pendingData }, href: `${base}/learners#leisa` }] : []),
      ],
    );
  }

  // 5. Signed enrolment form, certified ID and highest qualification.
  const missingDocs = ids.filter((userId) => {
    const needed = new Set(held.routes.filter((row) => row.userId === userId && row.route).flatMap((row) => requiredDocuments(row.route!)));
    return [...needed].some((kind) => !held.documents.some((row) => row.userId === userId && row.kind === kind));
  }).length;
  const withRoute = new Set(held.routes.map((row) => row.userId)).size;
  answer(
    "documents",
    `/cohorts/${cohortId}/learners`,
    [{ code: "mon.hold.documents", values: { complete: withRoute - missingDocs, total: ids.length } }],
    missingDocs > 0 ? [{ code: "mon.gap.documents", values: { count: missingDocs }, href: `${base}/file#learnerDocs` }] : [],
    withRoute < ids.length,
  );

  // 6. Attendance registers for every module.
  answer(
    "registers",
    `/cohorts/${cohortId}/sessions`,
    [{ code: "mon.hold.registers", values: { with: past.length - noRegister.length, total: past.length } }],
    noRegister.length > 0 ? [{ code: "mon.gap.registers", values: { count: noRegister.length }, href: `${base}/file#attendance` }] : [],
  );

  // 7. The orientation, with its attendance.
  answer(
    "induction",
    `/cohorts/${cohortId}/induction`,
    inductionHeld ? [{ code: "mon.hold.induction", values: { percent: life.attendance.induction ?? 0 } }] : [],
    inductions.length === 0
      ? [{ code: "mon.gap.noInduction", href: `${base}/sessions?kind=induction#add-session` }]
      : !inductionHeld && inductions.some((one) => one.date < today)
        ? [{ code: "mon.gap.inductionRegister", href: `${base}/sessions/${inductions[0].id}` }]
        : [],
    !inductionHeld,
  );

  // 8. Workplace modules: agreement, mentor, logbooks. Not every programme has them.
  answer("workplace", `/cohorts/${cohortId}/results#wem`, [{ code: "mon.hold.logbooks", values: { count: held.logbooks } }], [], held.logbooks === 0);

  // 9. Who captures the learner records and results.
  answer(
    "records",
    `/cohorts/${cohortId}`,
    held.assigned ? [{ code: "mon.hold.facilitator" }] : [],
    held.assigned ? [] : [{ code: "mon.gap.facilitator", href: `${base}#facilitator` }],
  );

  // 10. Ongoing assessment; summatives assessed and recorded.
  answer(
    "assessment",
    `/cohorts/${cohortId}/results`,
    [
      { code: "mon.hold.assessment", values: { progress: life.progress ?? 0 } },
      ...(life.awaitingMarking > 0 ? [{ code: "mon.hold.awaiting", values: { count: life.awaitingMarking } }] : []),
    ],
    life.missedWork > 0 ? [{ code: "mon.gap.missedWork", values: { count: life.missedWork }, href: `${base}/today` }] : [],
  );

  // 11. EISA readiness: the entries, and invigilators who are not the facilitators.
  const selfInvigilated = held.sittings.filter((row) => row.invigilatorId && held.facilitators.has(row.invigilatorId)).length;
  const noInvigilator = held.sittings.filter((row) => !row.invigilatorId).length;
  // Printed papers not recorded as destroyed within 24 hours (D123).
  const papersOverdue = held.sittings.filter(
    (row) => papersState({ status: row.status, closedAt: row.closedAt, disposedAt: row.papersDisposedAt, now: new Date() }) === "overdue",
  );
  // Each links to the first sitting it names, where the invigilator is recorded.
  const sittingHref = (rows: typeof held.sittings) => (rows[0] ? `${base}/sessions/${rows[0].sessionId}#sitting` : undefined);
  answer(
    "eisa",
    `/cohorts/${cohortId}/eisa`,
    [{ code: "mon.hold.eisa", values: { entered: life.counts.entered, confirmed: life.counts.confirmed, eligible: life.counts.eligible } }],
    [
      ...(selfInvigilated > 0
        ? [{ code: "mon.gap.invigilator", values: { count: selfInvigilated }, href: sittingHref(held.sittings.filter((row) => row.invigilatorId && held.facilitators.has(row.invigilatorId))) }]
        : []),
      ...(noInvigilator > 0 ? [{ code: "mon.gap.noInvigilator", values: { count: noInvigilator }, href: sittingHref(held.sittings.filter((row) => !row.invigilatorId)) }] : []),
      ...(papersOverdue.length > 0 ? [{ code: "mon.gap.papers", values: { count: papersOverdue.length }, href: sittingHref(papersOverdue) }] : []),
    ],
    !life.cohort.eisaDate,
  );

  // 12. Assessor reports and learner feedback.
  answer(
    "reports",
    `/cohorts/${cohortId}/file`,
    [{ code: "mon.hold.reports", values: { reports: fileCount("assessor_report"), feedback: held.feedback + fileCount("programme_feedback") } }],
    [],
    fileCount("assessor_report") === 0 || held.feedback + fileCount("programme_feedback") === 0,
  );

  return {
    cohort: { id: cohortId, name: detail.cohort.name, qualificationTitle: detail.qualificationTitle, startDate: detail.cohort.startDate },
    answers,
    gaps: answers.reduce((sum, one) => sum + one.gaps.length, 0),
    monitoringReports: fileCount("monitoring_report"),
  };
}
