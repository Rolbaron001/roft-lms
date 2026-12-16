import { and, desc, eq, inArray, or } from "drizzle-orm";
import { withTenant } from "@/db/client";
import { cohortSessions, cohorts, courses, programmeDocuments, studyUnits } from "@/db/schema";
import { planFromTables, planNumberMatches, type CoursePlan } from "./course-plan-shape";
import { readDocxTables } from "./office";
import { assertSessionCan, type AuthenticatedSession } from "./session";
import { getObject } from "./storage";

/**
 * The course's own facilitation plan for a lecture (D136 (7)): the
 * programme's facilitation plan document whose number is the lecture's
 * number, read into an agenda and resources. Offered on the session's plan
 * form while the facilitator has written nothing; kept only when they save.
 */
export async function coursePlanFor(
  session: AuthenticatedSession,
  sessionId: string,
): Promise<(CoursePlan & { documentTitle: string; lecture: number }) | null> {
  assertSessionCan(session, "attendance:record");
  const found = await withTenant(session.organisationId, async (tx) => {
    const [row] = await tx
      .select({ sequence: cohortSessions.sequence, qualificationId: cohorts.qualificationId, courseId: cohorts.courseId })
      .from(cohortSessions)
      .innerJoin(cohorts, eq(cohorts.id, cohortSessions.cohortId))
      .where(eq(cohortSessions.id, sessionId));
    if (!row?.sequence) return null;

    const scopes = [];
    if (row.qualificationId) {
      const units = await tx.select({ id: studyUnits.id }).from(studyUnits).where(eq(studyUnits.qualificationId, row.qualificationId));
      scopes.push(eq(programmeDocuments.qualificationId, row.qualificationId));
      if (units.length) scopes.push(inArray(programmeDocuments.studyUnitId, units.map((unit) => unit.id)));
    }
    if (row.courseId) {
      scopes.push(eq(programmeDocuments.courseId, row.courseId));
      // A course built for a study unit: the studio files its plans against the unit.
      const [course] = await tx.select({ studyUnitId: courses.studyUnitId }).from(courses).where(eq(courses.id, row.courseId));
      if (course?.studyUnitId) scopes.push(eq(programmeDocuments.studyUnitId, course.studyUnitId));
    }
    if (scopes.length === 0) return null;

    const documents = await tx
      .select({ title: programmeDocuments.title, filename: programmeDocuments.filename, storageKey: programmeDocuments.storageKey })
      .from(programmeDocuments)
      .where(and(eq(programmeDocuments.kind, "facilitation_plan"), or(...scopes)))
      .orderBy(desc(programmeDocuments.createdAt));
    const lecture = row.sequence;
    const document = documents.find((d) => /\.docx$/i.test(d.filename) && (planNumberMatches(d.filename, lecture) || planNumberMatches(d.title, lecture)));
    return document ? { document, lecture } : null;
  });
  if (!found) return null;

  try {
    const plan = planFromTables(readDocxTables(await getObject(found.document.storageKey)).map((sheet) => sheet.rows));
    return plan ? { ...plan, documentTitle: found.document.title, lecture: found.lecture } : null;
  } catch {
    // A document that cannot be read offers nothing; the facilitator writes the plan as before.
    return null;
  }
}
