import { and, asc, eq, inArray, isNull, notInArray } from "drizzle-orm";
import { withTenant } from "@/db/client";
import { cohortMembers, cohortSessions, cohorts } from "@/db/schema";
import { classroomSettingsWithin, joinHref } from "./classroom";
import { myEnrolments } from "./enrolment";
import type { AuthenticatedSession } from "./session";
import { stepsForLearner } from "./spine";

/**
 * The learner's own calendar (meeting of 3 December 2026, job sheet D94):
 * learners need to know each day's lectures, workplace sessions and
 * assessment dates, and to print the roll-out schedule. Everything is read
 * from the record: the class sessions of every cohort the learner is on, the
 * due dates of their workbooks and summatives, and the cohort's external
 * assessment date. Nothing here is the learner's to change.
 */

export type CalendarEntry = {
  date: string;
  time: string | null;
  /** A class session (with its kind), work falling due, or the external assessment. */
  type: "session" | "due" | "eisa";
  sessionKind: string | null;
  title: string | null;
  sequence: number | null;
  where: string | null;
  join: { href: string; external: boolean } | null;
  cohortName: string;
  /** On the EISA line: the assessment partner's candidate number (D124). */
  candidateNumber?: string | null;
};

export type LearnerCalendar = {
  cohorts: { id: string; name: string; startDate: string; endDate: string | null }[];
  entries: CalendarEntry[];
};

const iso = (at: Date) => at.toISOString().slice(0, 10);

export async function learnerCalendar(session: AuthenticatedSession): Promise<LearnerCalendar> {
  const data = await withTenant(session.organisationId, async (tx) => {
    const mine = await tx
      .select({
        id: cohorts.id,
        name: cohorts.name,
        startDate: cohorts.startDate,
        endDate: cohorts.endDate,
        eisaDate: cohorts.eisaDate,
        candidateNumber: cohortMembers.eisaCandidateNumber,
      })
      .from(cohorts)
      .innerJoin(cohortMembers, and(eq(cohortMembers.cohortId, cohorts.id), eq(cohortMembers.userId, session.userId), isNull(cohortMembers.leftAt)))
      .where(notInArray(cohorts.status, ["cancelled"]))
      .orderBy(asc(cohorts.startDate));
    const classroom = (await classroomSettingsWithin(tx, session.organisationId)).method;
    const sessions = mine.length
      ? await tx
          .select({
            id: cohortSessions.id,
            cohortId: cohortSessions.cohortId,
            date: cohortSessions.scheduledDate,
            startTime: cohortSessions.startTime,
            title: cohortSessions.title,
            kind: cohortSessions.kind,
            sequence: cohortSessions.sequence,
            venue: cohortSessions.venue,
            meetingUrl: cohortSessions.meetingUrl,
            liveClassMethod: cohortSessions.liveClassMethod,
            deliveryMode: cohortSessions.deliveryMode,
          })
          .from(cohortSessions)
          .where(and(inArray(cohortSessions.cohortId, mine.map((row) => row.id)), notInArray(cohortSessions.status, ["cancelled", "postponed"])))
          .orderBy(asc(cohortSessions.scheduledDate), asc(cohortSessions.startTime))
      : [];
    return { mine, sessions, classroom };
  });

  const nameOf = (cohortId: string) => data.mine.find((row) => row.id === cohortId)?.name ?? "";
  const entries: CalendarEntry[] = data.sessions
    // Walk-in sessions are drop-in help, not part of the schedule.
    .filter((row) => row.kind !== "walk_in")
    .map((row) => ({
      date: row.date,
      time: row.startTime,
      type: "session" as const,
      sessionKind: row.kind,
      title: row.title,
      sequence: row.sequence,
      where: row.venue,
      join: joinHref(data.classroom, row),
      cohortName: nameOf(row.cohortId),
    }));

  for (const cohort of data.mine) {
    if (cohort.eisaDate) {
      entries.push({ date: cohort.eisaDate, time: null, type: "eisa", sessionKind: null, title: null, sequence: null, where: null, join: null, cohortName: cohort.name, candidateNumber: cohort.candidateNumber });
    }
  }

  // Due dates, from the learner's own steps: one line a workbook or summative.
  const single = data.mine.length === 1 ? data.mine[0].name : "";
  for (const enrolment of (await myEnrolments(session)).filter((row) => row.status !== "completed")) {
    const steps = await stepsForLearner(session, enrolment.courseId, session.userId).catch(() => []);
    for (const step of steps) {
      if (!step.dueAt || (step.category !== "workbook" && step.category !== "summative")) continue;
      entries.push({ date: iso(step.dueAt), time: null, type: "due", sessionKind: step.category, title: step.title, sequence: null, where: null, join: null, cohortName: single || enrolment.courseTitle });
    }
  }

  entries.sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? "").localeCompare(b.time ?? ""));
  return { cohorts: data.mine.map((row) => ({ id: row.id, name: row.name, startDate: row.startDate, endDate: row.endDate })), entries };
}
