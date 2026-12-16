import { and, eq, isNull } from "drizzle-orm";
import { withTenant } from "@/db/client";
import { cohortMembers } from "@/db/schema";
import { listCohorts } from "./cohorts";
import { coursesOf } from "./programme-staff";
import { cohortCourseIds } from "./schedule";
import { cohortReleases, type ReleaseState } from "./summative-release";
import type { AuthenticatedSession } from "./session";

/**
 * The assessor's cohorts, each with what waits for them and where its
 * summatives stand (job sheet D137, the D136 pattern for the assessor:
 * progress shown for each cohort they look after, a button straight to the
 * next piece of work).
 */
export type AssessorCohort = {
  cohortId: string;
  name: string;
  /** Hand-ins waiting for this assessor from the cohort's learners. */
  waiting: number;
  /** The oldest of them, to open directly. */
  firstSubmissionId: string | null;
  summatives: ReleaseState[];
};

type QueueRow = { submissionId: string; learnerId: string; submittedAt: Date | null };

export async function assessorCohorts(session: AuthenticatedSession, queue: QueueRow[], now = new Date()): Promise<AssessorCohort[]> {
  const all = (await listCohorts(session)).filter((row) => row.status !== "cancelled" && row.status !== "finished");
  if (all.length === 0) return [];
  // The programmes this person is named on as assessor; named on none means every cohort (job sheet D27).
  const mine = await coursesOf(session, session.userId, "assessor");
  return withTenant(session.organisationId, async (tx) => {
    const out: AssessorCohort[] = [];
    for (const cohort of all) {
      if (mine.size > 0 && !(await cohortCourseIds(tx, cohort)).some((courseId) => mine.has(courseId))) continue;
      const members = await tx
        .select({ userId: cohortMembers.userId })
        .from(cohortMembers)
        .where(and(eq(cohortMembers.cohortId, cohort.id), isNull(cohortMembers.leftAt)));
      const ids = new Set(members.map((m) => m.userId));
      const waiting = queue.filter((row) => ids.has(row.learnerId) && row.learnerId !== session.userId);
      const summatives = ids.size ? await cohortReleases(tx, cohort.id, now) : [];
      if (waiting.length === 0 && summatives.length === 0) continue;
      out.push({ cohortId: cohort.id, name: cohort.name, waiting: waiting.length, firstSubmissionId: waiting[0]?.submissionId ?? null, summatives });
    }
    return out;
  });
}
