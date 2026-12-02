import { and, count, desc, eq, inArray, isNotNull, isNull, ne } from "drizzle-orm";
import { withTenant, type TenantDatabase } from "@/db/client";
import {
  appeals,
  assessmentSubmissions,
  attendanceRecords,
  auditLog,
  certificates,
  classroomRecords,
  cohortArchives,
  cohortFiles,
  cohortMembers,
  cohortSessions,
  cohortTasks,
  cohorts,
  enrolments,
  feedbackRequests,
  moderationReports,
  progressRecords,
  statutoryNotifications,
  stepReleases,
} from "@/db/schema";
import { recordAudit } from "./audit";
import { cohortCourseIds } from "./schedule";
import { assertSessionCan, type AuthenticatedSession } from "./session";
import { inReach, reachWithin } from "./staff-scope";

/**
 * Deleting a cohort, cancelling it, and refusing to delete it.
 *
 * Roland, 2 December 2026: "There needs to be a way to delete a Cohort,
 * particularly while its being planned. If a mistake is made in planning,
 * there must be a way to rectify it, sometimes it might just be better to
 * delete what was done and start over."
 *
 * The same rule as a programme (D79): delete outright only where no learner
 * has done anything on it, with the reason kept in the audit trail; otherwise
 * Cancel, which stops it and keeps every record. What holds a cohort is a
 * record of something that happened: a register taken, a class held, a lesson
 * done, work handed in, a certificate, an appeal, a moderation report, a LEISA
 * sent to the QCTO, an archive. Everything set up while planning goes with it,
 * counted first: the learners' places, the enrolments it made for them, class
 * sessions, calendar items, filed documents, announcements, feedback forms and
 * LEISA drafts.
 */

export class CohortInUseError extends Error {
  constructor(
    message: string,
    readonly holds: { what: string; count: number }[],
  ) {
    super(message);
    this.name = "CohortInUseError";
  }
}

export type CohortUsage = {
  holds: { what: string; count: number }[];
  removes: { what: string; one: string; count: number }[];
  cancelled: boolean;
};

type Tx = TenantDatabase;

function checkedReason(reason: string): string {
  const why = reason.trim();
  if (why.length < 10) throw new CohortInUseError("Say why, in a sentence, so the audit trail records it.", []);
  return why;
}

async function first(rows: Promise<{ n: number }[]>): Promise<number> {
  return (await rows)[0]?.n ?? 0;
}

/**
 * The enrolments the cohort made for its learners: on its courses, for its
 * members, and not needed by another cohort the learner is still on.
 */
async function cohortEnrolmentIds(tx: Tx, cohort: { id: string; courseId: string | null; qualificationId: string | null }): Promise<string[]> {
  const courseIds = await cohortCourseIds(tx, cohort);
  const members = await tx.select({ userId: cohortMembers.userId }).from(cohortMembers).where(eq(cohortMembers.cohortId, cohort.id));
  if (courseIds.length === 0 || members.length === 0) return [];
  const userIds = members.map((row) => row.userId);

  // Courses still needed by each learner through another cohort.
  const elsewhere = await tx
    .select({ userId: cohortMembers.userId, courseId: cohorts.courseId, qualificationId: cohorts.qualificationId })
    .from(cohortMembers)
    .innerJoin(cohorts, eq(cohorts.id, cohortMembers.cohortId))
    .where(and(inArray(cohortMembers.userId, userIds), ne(cohortMembers.cohortId, cohort.id), isNull(cohortMembers.leftAt), ne(cohorts.status, "cancelled")));
  const needed = new Set<string>();
  for (const row of elsewhere) {
    for (const courseId of await cohortCourseIds(tx, row)) needed.add(`${row.userId}:${courseId}`);
  }

  const rows = await tx
    .select({ id: enrolments.id, userId: enrolments.userId, courseId: enrolments.courseId })
    .from(enrolments)
    .where(and(inArray(enrolments.userId, userIds), inArray(enrolments.courseId, courseIds)));
  return rows.filter((row) => !needed.has(`${row.userId}:${row.courseId}`)).map((row) => row.id);
}

/** What holds the cohort, and what would go with it, read inside one transaction. */
export async function cohortUsageWithin(tx: Tx, cohortId: string): Promise<CohortUsage & { enrolmentIds: string[] }> {
  const [cohort] = await tx
    .select({ id: cohorts.id, courseId: cohorts.courseId, qualificationId: cohorts.qualificationId, status: cohorts.status })
    .from(cohorts)
    .where(eq(cohorts.id, cohortId));
  if (!cohort) throw new CohortInUseError("That cohort was not found.", []);

  const enrolmentIds = await cohortEnrolmentIds(tx, cohort);
  const sessionIds = (await tx.select({ id: cohortSessions.id }).from(cohortSessions).where(eq(cohortSessions.cohortId, cohortId))).map((row) => row.id);
  const onEnrolments = enrolmentIds.length > 0;
  const onSessions = sessionIds.length > 0;

  const counted: [string, number][] = [
    ["attendance marks recorded", onSessions ? await first(tx.select({ n: count() }).from(attendanceRecords).where(inArray(attendanceRecords.sessionId, sessionIds))) : 0],
    ["classes held in the classroom", onSessions ? await first(tx.select({ n: count() }).from(classroomRecords).where(inArray(classroomRecords.sessionId, sessionIds))) : 0],
    ["lessons done by learners", onEnrolments ? await first(tx.select({ n: count() }).from(progressRecords).where(inArray(progressRecords.enrolmentId, enrolmentIds))) : 0],
    ["pieces of work handed in or started", onEnrolments ? await first(tx.select({ n: count() }).from(assessmentSubmissions).where(inArray(assessmentSubmissions.enrolmentId, enrolmentIds))) : 0],
    ["certificates awarded", onEnrolments ? await first(tx.select({ n: count() }).from(certificates).where(inArray(certificates.enrolmentId, enrolmentIds))) : 0],
    ["appeals", await first(tx.select({ n: count() }).from(appeals).where(eq(appeals.cohortId, cohortId)))],
    ["moderation reports", await first(tx.select({ n: count() }).from(moderationReports).where(eq(moderationReports.cohortId, cohortId)))],
    ["LEISA notifications sent to the QCTO", await first(tx.select({ n: count() }).from(statutoryNotifications).where(and(eq(statutoryNotifications.cohortId, cohortId), isNotNull(statutoryNotifications.submittedAt))))],
    ["archives of the cohort", await first(tx.select({ n: count() }).from(cohortArchives).where(eq(cohortArchives.cohortId, cohortId)))],
  ];
  const holds = counted.filter(([, n]) => n > 0).map(([what, n]) => ({ what, count: n }));

  const removing: [string, string, number][] = [
    ["learners on it", "learner on it", await first(tx.select({ n: count() }).from(cohortMembers).where(eq(cohortMembers.cohortId, cohortId)))],
    ["enrolments made for them", "enrolment made for them", enrolmentIds.length],
    ["class sessions", "class session", sessionIds.length],
    ["calendar items", "calendar item", (await first(tx.select({ n: count() }).from(cohortTasks).where(eq(cohortTasks.cohortId, cohortId)))) + (await first(tx.select({ n: count() }).from(stepReleases).where(eq(stepReleases.cohortId, cohortId))))],
    ["documents filed", "document filed", await first(tx.select({ n: count() }).from(cohortFiles).where(eq(cohortFiles.cohortId, cohortId)))],
    ["feedback forms", "feedback form", await first(tx.select({ n: count() }).from(feedbackRequests).where(eq(feedbackRequests.cohortId, cohortId)))],
    ["LEISA drafts", "LEISA draft", await first(tx.select({ n: count() }).from(statutoryNotifications).where(and(eq(statutoryNotifications.cohortId, cohortId), isNull(statutoryNotifications.submittedAt))))],
  ];
  const removes = removing.filter(([, , n]) => n > 0).map(([what, one, n]) => ({ what, one, count: n }));

  return { holds, removes, cancelled: cohort.status === "cancelled", enrolmentIds };
}

async function assertInReach(tx: Tx, session: AuthenticatedSession, cohortId: string) {
  if (!inReach(await reachWithin(tx, session), { cohortId })) {
    throw new CohortInUseError("This is not one of the cohorts you are assigned to.", []);
  }
}

export async function cohortUsage(session: AuthenticatedSession, cohortId: string): Promise<CohortUsage> {
  assertSessionCan(session, "enrolment:manage");
  return withTenant(session.organisationId, async (tx) => {
    const { holds, removes, cancelled } = await cohortUsageWithin(tx, cohortId);
    return { holds, removes, cancelled };
  });
}

/**
 * Deletes a cohort nothing has happened on, with the reason in the audit
 * trail. The check and the deletion share one transaction, so nobody can mark
 * a register in between.
 */
export async function deleteCohort(session: AuthenticatedSession, cohortId: string, reason: string): Promise<{ name: string }> {
  assertSessionCan(session, "enrolment:manage");
  const why = checkedReason(reason);
  return withTenant(session.organisationId, async (tx) => {
    await assertInReach(tx, session, cohortId);
    const [held] = await tx.select({ name: cohorts.name, startDate: cohorts.startDate }).from(cohorts).where(eq(cohorts.id, cohortId));
    if (!held) throw new CohortInUseError("That cohort was not found.", []);
    const usage = await cohortUsageWithin(tx, cohortId);
    if (usage.holds.length > 0) {
      throw new CohortInUseError(
        `This cohort cannot be deleted: ${usage.holds.map((hold) => `${hold.count} ${hold.what}`).join(", ")}. Cancel it instead.`,
        usage.holds,
      );
    }
    // Enrolments do not point at the cohort, so they would outlive it and
    // leave its learners able to open the programme.
    if (usage.enrolmentIds.length > 0) await tx.delete(enrolments).where(inArray(enrolments.id, usage.enrolmentIds));
    // Members, sessions, calendar, files, announcements, feedback forms and
    // LEISA drafts are ON DELETE CASCADE from the cohort.
    await tx.delete(cohorts).where(eq(cohorts.id, cohortId));
    await recordAudit(tx, {
      organisationId: session.organisationId,
      actorId: session.userId,
      actorRole: session.roles[0],
      action: "cohort.deleted",
      entityType: "cohort",
      entityId: cohortId,
      before: { name: held.name, startDate: held.startDate, removed: usage.removes },
      after: { reason: why },
    });
    return { name: held.name };
  });
}

/** Cancels a cohort: no one else may join, it leaves the running lists, every record stays. */
export async function cancelCohort(session: AuthenticatedSession, cohortId: string, reason: string): Promise<void> {
  assertSessionCan(session, "enrolment:manage");
  const why = checkedReason(reason);
  await withTenant(session.organisationId, async (tx) => {
    await assertInReach(tx, session, cohortId);
    const [held] = await tx.select({ name: cohorts.name, status: cohorts.status }).from(cohorts).where(eq(cohorts.id, cohortId));
    if (!held) throw new CohortInUseError("That cohort was not found.", []);
    if (held.status === "cancelled") return;
    await tx.update(cohorts).set({ status: "cancelled", updatedAt: new Date() }).where(eq(cohorts.id, cohortId));
    await recordAudit(tx, {
      organisationId: session.organisationId,
      actorId: session.userId,
      actorRole: session.roles[0],
      action: "cohort.cancelled",
      entityType: "cohort",
      entityId: cohortId,
      before: { name: held.name, status: held.status },
      after: { status: "cancelled", reason: why },
    });
  });
}

/** Puts a cancelled cohort back as it was before. */
export async function restoreCohort(session: AuthenticatedSession, cohortId: string): Promise<void> {
  assertSessionCan(session, "enrolment:manage");
  await withTenant(session.organisationId, async (tx) => {
    await assertInReach(tx, session, cohortId);
    const [held] = await tx.select({ status: cohorts.status }).from(cohorts).where(eq(cohorts.id, cohortId));
    if (!held || held.status !== "cancelled") return;
    const [last] = await tx
      .select({ before: auditLog.before })
      .from(auditLog)
      .where(and(eq(auditLog.entityId, cohortId), eq(auditLog.action, "cohort.cancelled")))
      .orderBy(desc(auditLog.occurredAt))
      .limit(1);
    const was = (last?.before as { status?: string } | null)?.status;
    const status = was === "running" || was === "finished" ? was : "planned";
    await tx.update(cohorts).set({ status, updatedAt: new Date() }).where(eq(cohorts.id, cohortId));
    await recordAudit(tx, {
      organisationId: session.organisationId,
      actorId: session.userId,
      actorRole: session.roles[0],
      action: "cohort.restored",
      entityType: "cohort",
      entityId: cohortId,
      before: { status: "cancelled" },
      after: { status },
    });
  });
}
