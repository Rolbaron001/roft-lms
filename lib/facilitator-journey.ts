import { and, eq, inArray, isNull, ne } from "drizzle-orm";
import { withTenant } from "@/db/client";
import { assessmentSubmissions, assessments, attendanceRecords, cohortMembers, cohortSessions } from "@/db/schema";
import { classroomSettingsWithin, joinHref } from "./classroom";
import { cohortJourney, isTeachingSession, type CohortJourney } from "./facilitator-journey-shape";
import type { AuthenticatedSession } from "./session";

/**
 * Each of a facilitator's cohorts as a journey (job sheet D136): which
 * lecture they are on and the next of its five steps. The cohorts are the
 * caller's to choose (the facilitator dashboard's, which are only those the
 * facilitator is assigned to); nothing here widens them.
 */
export async function facilitatorJourneys(
  session: AuthenticatedSession,
  cohorts: { id: string; name: string }[],
  now: Date,
): Promise<(CohortJourney & { cohortName: string })[]> {
  if (cohorts.length === 0) return [];
  const ids = cohorts.map((c) => c.id);
  const today = now.toISOString().slice(0, 10);
  const data = await withTenant(session.organisationId, async (tx) => {
    const method = (await classroomSettingsWithin(tx, session.organisationId)).method;
    const sessions = (
      await tx
        .select({
          id: cohortSessions.id,
          cohortId: cohortSessions.cohortId,
          date: cohortSessions.scheduledDate,
          startTime: cohortSessions.startTime,
          kind: cohortSessions.kind,
          sequence: cohortSessions.sequence,
          title: cohortSessions.title,
          status: cohortSessions.status,
          agenda: cohortSessions.agenda,
          proceedings: cohortSessions.proceedings,
          classStartedAt: cohortSessions.classStartedAt,
          meetingUrl: cohortSessions.meetingUrl,
          deliveryMode: cohortSessions.deliveryMode,
          liveClassMethod: cohortSessions.liveClassMethod,
        })
        .from(cohortSessions)
        .where(inArray(cohortSessions.cohortId, ids))
    ).filter((s) => s.status !== "cancelled" && s.status !== "postponed" && isTeachingSession(s.kind));
    const marked = sessions.length
      ? await tx.selectDistinct({ sessionId: attendanceRecords.sessionId }).from(attendanceRecords).where(inArray(attendanceRecords.sessionId, sessions.map((s) => s.id)))
      : [];
    const members = await tx
      .select({ cohortId: cohortMembers.cohortId, userId: cohortMembers.userId })
      .from(cohortMembers)
      .where(and(inArray(cohortMembers.cohortId, ids), isNull(cohortMembers.leftAt)));
    const owed = members.length
      ? await tx
          .select({ userId: assessmentSubmissions.userId })
          .from(assessmentSubmissions)
          .innerJoin(assessments, eq(assessments.id, assessmentSubmissions.assessmentId))
          .where(and(eq(assessmentSubmissions.status, "submitted"), ne(assessments.purpose, "summative"), inArray(assessmentSubmissions.userId, members.map((m) => m.userId))))
      : [];
    return { method, sessions, marked: new Set(marked.map((m) => m.sessionId)), members, owed };
  });

  const marks = session.permissions.includes("assessment:assess" as never);
  return cohorts.map((cohort) => {
    const learners = data.members.filter((m) => m.cohortId === cohort.id);
    const learnerIds = new Set(learners.map((m) => m.userId));
    const rows = data.sessions.filter((s) => s.cohortId === cohort.id);
    const journey = cohortJourney({
      cohortId: cohort.id,
      today,
      sessions: rows.map((s) => ({
        id: s.id,
        date: s.date,
        startTime: s.startTime,
        kind: s.kind,
        sequence: s.sequence,
        title: s.title,
        agenda: s.agenda,
        proceedings: s.proceedings,
        classStartedAt: s.classStartedAt,
        marked: data.marked.has(s.id),
        learners: learners.length,
      })),
      feedbackOwed: data.owed.filter((o) => learnerIds.has(o.userId)).length,
      // Marking is the assessor's list; without the permission, where the results show.
      feedbackHref: marks ? "/assess" : `/cohorts/${cohort.id}/results#results`,
      joinHref: (s) => {
        const row = rows.find((r) => r.id === s.id);
        const join = row ? joinHref(data.method, row) : null;
        // A meeting elsewhere opens from the session page, beside its register.
        return join && !join.external ? join.href : null;
      },
    });
    return { ...journey, cohortName: cohort.name };
  });
}
