import { and, asc, eq, inArray, isNull, notInArray } from "drizzle-orm";
import { withTenant } from "@/db/client";
import { attendanceRecords, cohortMembers, cohortSessions, cohorts, enrolments, qualificationAwards, qualifications } from "@/db/schema";
import { enrolmentReadiness } from "./enrolment-documents";
import { getEnrolmentForm } from "./enrolment-form";
import { learnerJourney, nextUnitStep, stepHref, type LearnerJourney } from "./learner-journey-shape";
import type { LearnerQualification } from "./learner-qualification";
import type { AuthenticatedSession } from "./session";
import { stepsForLearner } from "./spine";
import { listStatementsFor } from "./statement-of-results";

export type LearnerJourneyCard = LearnerJourney & {
  title: string;
  cohortName: string | null;
  skillsProgramme: boolean;
};

/**
 * Each of the signed-in learner's programmes as a journey from enrolment to
 * certificate (job sheet D137). Reads only the learner's own records; the
 * qualifications are the caller's, from learnerQualifications.
 */
export async function learnerJourneys(session: AuthenticatedSession, held: LearnerQualification[], now: Date): Promise<LearnerJourneyCard[]> {
  if (held.length === 0) return [];
  const userId = session.userId;
  const today = now.toISOString().slice(0, 10);
  const enrolmentIds = held.flatMap((one) => one.enrolmentIds);

  const [form, documents, statements] = await Promise.all([
    getEnrolmentForm(session, userId).catch(() => null),
    enrolmentReadiness(session, userId, "standard_qualification", now).catch(() => null),
    listStatementsFor(session, userId).catch(() => []),
  ]);

  const data = await withTenant(session.organisationId, async (tx) => {
    const kinds = await tx.select({ id: qualifications.id, kind: qualifications.kind }).from(qualifications).where(inArray(qualifications.id, held.map((one) => one.id)));
    const courses = enrolmentIds.length ? await tx.select({ id: enrolments.id, courseId: enrolments.courseId }).from(enrolments).where(inArray(enrolments.id, enrolmentIds)) : [];
    const memberships = await tx
      .select({
        cohortId: cohorts.id,
        courseId: cohorts.courseId,
        inductionOn: cohortMembers.inductionOn,
        eisaDate: cohorts.eisaDate,
        candidateNumber: cohortMembers.eisaCandidateNumber,
        finalOutcome: cohortMembers.finalOutcome,
      })
      .from(cohortMembers)
      .innerJoin(cohorts, eq(cohorts.id, cohortMembers.cohortId))
      .where(and(eq(cohortMembers.userId, userId), isNull(cohortMembers.leftAt)));
    const cohortIds = memberships.map((one) => one.cohortId);
    const inductions = cohortIds.length
      ? await tx
          .select({ id: cohortSessions.id, cohortId: cohortSessions.cohortId, date: cohortSessions.scheduledDate })
          .from(cohortSessions)
          .where(and(inArray(cohortSessions.cohortId, cohortIds), eq(cohortSessions.kind, "induction"), notInArray(cohortSessions.status, ["cancelled", "postponed"])))
          .orderBy(asc(cohortSessions.scheduledDate))
      : [];
    const attendance = inductions.length
      ? await tx
          .select({ sessionId: attendanceRecords.sessionId, status: attendanceRecords.status })
          .from(attendanceRecords)
          .where(and(eq(attendanceRecords.userId, userId), inArray(attendanceRecords.sessionId, inductions.map((one) => one.id))))
      : [];
    const awards = await tx
      .select({ qualificationId: qualificationAwards.qualificationId, number: qualificationAwards.certificateNumber, awardedOn: qualificationAwards.awardedOn, handedOverOn: qualificationAwards.handedOverOn })
      .from(qualificationAwards)
      .where(eq(qualificationAwards.userId, userId));
    return { kinds, courses, memberships, inductions, attendance, awards };
  });

  const cards: LearnerJourneyCard[] = [];
  for (const qualification of held) {
    const courseOf = (enrolmentId: string | null) => data.courses.find((row) => row.id === enrolmentId)?.courseId ?? null;
    const courseIds = new Set(qualification.enrolmentIds.map(courseOf).filter(Boolean));
    const member = data.memberships.find((one) => one.courseId && courseIds.has(one.courseId)) ?? null;

    let induction: Parameters<typeof learnerJourney>[0]["induction"] = null;
    if (member) {
      const session_ = data.inductions.find((one) => one.cohortId === member.cohortId) ?? null;
      const status = session_ ? (data.attendance.find((one) => one.sessionId === session_.id)?.status ?? null) : null;
      // A late joiner's own induction date stands in for the cohort's.
      induction = { date: member.inductionOn ?? session_?.date ?? null, attendance: status as "present" | "absent" | "excused" | null };
    }

    // The next open step of the unit in hand.
    const current = qualification.units.find((unit) => unit.state !== "completed" && unit.enrolmentId) ?? null;
    let nextStep: { title: string; href: string } | null = null;
    const currentCourse = current ? courseOf(current.enrolmentId) : null;
    if (current?.enrolmentId && currentCourse) {
      const steps = await stepsForLearner(session, currentCourse, userId).catch(() => []);
      const step = nextUnitStep(steps);
      if (step) nextStep = { title: step.title, href: stepHref(current.enrolmentId, step) };
    }

    const skillsProgramme = data.kinds.find((row) => row.id === qualification.id)?.kind === "skills_programme";
    const award = data.awards.find((row) => row.qualificationId === qualification.id) ?? null;
    const journey = learnerJourney({
      qualificationId: qualification.id,
      skillsProgramme,
      formOutstanding: form?.outstanding.length ?? 0,
      documentsMissing: documents ? documents.documents.filter((row) => !row.satisfied).length : 0,
      induction,
      units: qualification.units.map((unit) => ({ id: unit.id, code: unit.code, title: unit.title, state: unit.state, enrolmentId: unit.enrolmentId })),
      nextStep,
      statementReleased: statements.some((row) => row.qualificationId === qualification.id && row.studyUnitId === null && !row.revokedAt && !row.pendingRelease),
      final: { date: member?.eisaDate ?? null, candidateNumber: member?.candidateNumber ?? null, outcome: member?.finalOutcome ?? null },
      certificate: award ? { number: award.number, awardedOn: award.awardedOn, handedOverOn: award.handedOverOn } : null,
      today,
    });
    cards.push({ ...journey, title: qualification.title, cohortName: qualification.cohortName, skillsProgramme });
  }
  return cards;
}
