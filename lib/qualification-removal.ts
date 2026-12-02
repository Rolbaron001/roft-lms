import { and, desc, eq, inArray, or, sql } from "drizzle-orm";
import { withTenant, type TenantDatabase } from "@/db/client";
import {
  appeals,
  assessmentSubmissions,
  auditLog,
  certificates,
  cohorts,
  courses,
  creditTransfers,
  curriculumModules,
  eisaSittings,
  enrolments,
  learningPaths,
  moderationReports,
  moduleExemptions,
  qualifications,
  rplApplications,
  statementsOfResults,
  studyUnits,
  workplaceAgreements,
  workplaceLogbooks,
} from "@/db/schema";
import { recordAudit } from "./audit";
import { assertSessionCan, type AuthenticatedSession } from "./session";

/**
 * Removing a qualification, retiring it, and refusing to remove it.
 *
 * Roland, 20 September: "There must be functionality to delete a
 * qualification. I understand that it shouldn't be possible if learners have
 * completed the qualification or if cohorts have been run against the
 * qualification, for record purposes. But, in cases where the qualification
 * has never been used, it should be possible to delete it."
 *
 * Roland, 2 December 2026 (D79), refining it: delete outright only where no
 * learner has handed anything in, with the reason kept in the audit trail;
 * where learners have work, "Retire": hidden from the lists, records kept.
 * A trial cohort enrolled against a programme that turned out to be built
 * wrongly no longer traps the programme for ever.
 *
 * So what holds it is a record of something a learner did, or a decision
 * made about a learner: a submission, a Statement of Results, a certificate,
 * an EISA sitting, recognition of prior learning, workplace evidence, an
 * appeal, a moderation report. Enrolments and cohorts with none of these go
 * with it, counted first so the person can weigh them. Each hold is reported
 * by name rather than as a single refusal.
 *
 * `scripts/scrub-qualifications.ts` still exists and still bypasses all of
 * this. It is the break-glass path for clearing test data, it runs on the
 * server rather than in the product, and it is deliberately not reachable from
 * a browser.
 */

export class QualificationInUseError extends Error {
  constructor(
    message: string,
    /** What is holding it, so a screen can list them. */
    readonly holds: { what: string; count: number }[],
  ) {
    super(message);
    this.name = "QualificationInUseError";
  }
}

export type QualificationUsage = {
  /** Reasons this may not be removed. Empty means it may. */
  holds: { what: string; count: number }[];
  /** What would go with it, for somebody deciding. */
  removes: { what: string; one: string; count: number }[];
  /** Retired: hidden from the lists, every record kept. */
  retired: boolean;
};

/** A removal or retirement says why, so the audit trail can answer later. */
const MIN_REASON = 10;

function checkedReason(reason: string): string {
  const said = reason.trim();
  if (said.length < MIN_REASON) {
    throw new QualificationInUseError(`Give the reason, in at least ${MIN_REASON} characters.`, []);
  }
  return said;
}

type Scope = { moduleIds: string[]; unitIds: string[]; courseIds: string[]; enrolmentIds: string[]; cohortIds: string[] };

type Tx = TenantDatabase;

/** Everything hanging off a qualification, by id. */
async function scopeOf(tx: Tx, qualificationId: string): Promise<Scope> {
  const moduleIds = (
    await tx.select({ id: curriculumModules.id }).from(curriculumModules).where(eq(curriculumModules.qualificationId, qualificationId))
  ).map((row) => row.id);
  const unitIds = (
    await tx.select({ id: studyUnits.id }).from(studyUnits).where(eq(studyUnits.qualificationId, qualificationId))
  ).map((row) => row.id);

  // Courses built against its curriculum or its study units.
  const courseIds =
    moduleIds.length === 0 && unitIds.length === 0
      ? []
      : (
          await tx
            .select({ id: courses.id })
            .from(courses)
            .where(
              or(
                moduleIds.length > 0 ? inArray(courses.curriculumModuleId, moduleIds) : sql`false`,
                unitIds.length > 0 ? inArray(courses.studyUnitId, unitIds) : sql`false`,
              ),
            )
        ).map((row) => row.id);

  // Programmes built for it are deleted with it, and their enrolments cascade.
  const pathIds = (
    await tx.select({ id: learningPaths.id }).from(learningPaths).where(eq(learningPaths.qualificationId, qualificationId))
  ).map((row) => row.id);

  const enrolmentIds = (
    await tx
      .select({ id: enrolments.id })
      .from(enrolments)
      .where(
        or(
          eq(enrolments.qualificationId, qualificationId),
          courseIds.length > 0 ? inArray(enrolments.courseId, courseIds) : sql`false`,
          pathIds.length > 0 ? inArray(enrolments.learningPathId, pathIds) : sql`false`,
        ),
      )
  ).map((row) => row.id);

  const cohortIds = (
    await tx
      .select({ id: cohorts.id })
      .from(cohorts)
      .where(
        or(eq(cohorts.qualificationId, qualificationId), courseIds.length > 0 ? inArray(cohorts.courseId, courseIds) : sql`false`),
      )
  ).map((row) => row.id);

  return { moduleIds, unitIds, courseIds, enrolmentIds, cohortIds };
}

async function usageWithin(tx: Tx, qualificationId: string): Promise<QualificationUsage & { scope: Scope }> {
  const scope = await scopeOf(tx, qualificationId);
  const { moduleIds, enrolmentIds, cohortIds } = scope;
  const count = async (query: Promise<{ n: number }[]>) => Number((await query)[0]?.n ?? 0);
  const n = sql<number>`count(*)::int`;

  const holds: { what: string; count: number }[] = [];
  const add = (what: string, value: number) => {
    if (value > 0) holds.push({ what, count: value });
  };

  if (enrolmentIds.length > 0) {
    add(
      "assessment submissions",
      await count(tx.select({ n }).from(assessmentSubmissions).where(inArray(assessmentSubmissions.enrolmentId, enrolmentIds))),
    );
    add("certificates awarded", await count(tx.select({ n }).from(certificates).where(inArray(certificates.enrolmentId, enrolmentIds))));
  }
  add(
    "Statements of Results issued",
    await count(tx.select({ n }).from(statementsOfResults).where(eq(statementsOfResults.qualificationId, qualificationId))),
  );
  add("EISA sittings registered", await count(tx.select({ n }).from(eisaSittings).where(eq(eisaSittings.qualificationId, qualificationId))));
  add(
    "recognition of prior learning applications",
    await count(tx.select({ n }).from(rplApplications).where(eq(rplApplications.qualificationId, qualificationId))),
  );
  add(
    "workplace agreements",
    await count(tx.select({ n }).from(workplaceAgreements).where(eq(workplaceAgreements.qualificationId, qualificationId))),
  );
  if (moduleIds.length > 0) {
    // These cascade from the modules, so a removal would take them silently.
    add(
      "workplace logbooks",
      await count(tx.select({ n }).from(workplaceLogbooks).where(inArray(workplaceLogbooks.curriculumModuleId, moduleIds))),
    );
    add(
      "credit transfers",
      await count(tx.select({ n }).from(creditTransfers).where(inArray(creditTransfers.curriculumModuleId, moduleIds))),
    );
    add(
      "module exemptions",
      await count(tx.select({ n }).from(moduleExemptions).where(inArray(moduleExemptions.curriculumModuleId, moduleIds))),
    );
  }
  add(
    "moderation reports",
    await count(
      tx
        .select({ n })
        .from(moderationReports)
        .where(
          or(
            eq(moderationReports.qualificationId, qualificationId),
            cohortIds.length > 0 ? inArray(moderationReports.cohortId, cohortIds) : sql`false`,
          ),
        ),
    ),
  );
  if (cohortIds.length > 0) {
    add("appeals", await count(tx.select({ n }).from(appeals).where(inArray(appeals.cohortId, cohortIds))));
  }

  const [row] = await tx.select({ status: qualifications.status }).from(qualifications).where(eq(qualifications.id, qualificationId));

  return {
    holds,
    // `what` is the plural; `one` reads after a count of 1.
    removes: [
      { what: "learners enrolled, with nothing handed in", one: "learner enrolled, with nothing handed in", count: enrolmentIds.length },
      { what: "cohorts, with their classes and registers", one: "cohort, with its classes and registers", count: cohortIds.length },
      { what: "curriculum modules", one: "curriculum module", count: moduleIds.length },
      { what: "study units", one: "study unit", count: scope.unitIds.length },
      { what: "courses built from it", one: "course built from it", count: scope.courseIds.length },
    ].filter((item) => item.count > 0),
    retired: row?.status === "archived",
    scope,
  };
}

/**
 * What has happened against this qualification, and what merely hangs off it.
 *
 * The distinction is the whole feature. A curriculum, its study units, and
 * enrolments and cohorts nobody has handed work in under, go with it; a
 * submission or a Statement of Results is a record of something a person did,
 * and is why the answer has to be no.
 */
export async function qualificationUsage(session: AuthenticatedSession, qualificationId: string): Promise<QualificationUsage> {
  assertSessionCan(session, "qualification:manage");
  return withTenant(session.organisationId, async (tx) => {
    const { holds, removes, retired } = await usageWithin(tx, qualificationId);
    return { holds, removes, retired };
  });
}

/**
 * Removes a qualification no learner has handed anything in under, with the
 * reason in the audit trail.
 *
 * Refuses, by name, where anything holds it. The check and the removal are in
 * the same transaction: checking in one and deleting in another leaves a
 * window in which somebody hands work in between the two.
 */
export async function deleteQualification(
  session: AuthenticatedSession,
  qualificationId: string,
  reason: string,
): Promise<{ title: string }> {
  assertSessionCan(session, "qualification:manage");
  const why = checkedReason(reason);

  return withTenant(session.organisationId, async (tx) => {
    const [held] = await tx
      .select({ title: qualifications.title })
      .from(qualifications)
      .where(eq(qualifications.id, qualificationId));
    if (!held) throw new QualificationInUseError("That qualification was not found.", []);

    const usage = await usageWithin(tx, qualificationId);
    if (usage.holds.length > 0) {
      throw new QualificationInUseError(
        `This qualification cannot be removed: ${usage.holds.map((hold) => `${hold.count} ${hold.what}`).join(", ")}. Retire it instead.`,
        usage.holds,
      );
    }
    const { courseIds, enrolmentIds, cohortIds } = usage.scope;

    // Enrolments point at a qualification with ON DELETE SET NULL and would
    // be left enrolled in nothing; cohorts on its courses would outlive them.
    if (enrolmentIds.length > 0) await tx.delete(enrolments).where(inArray(enrolments.id, enrolmentIds));
    if (cohortIds.length > 0) await tx.delete(cohorts).where(inArray(cohorts.id, cohortIds));
    // Study units set a course's link to null rather than taking the course,
    // so the courses built from it are removed here, not left orphaned.
    if (courseIds.length > 0) await tx.delete(courses).where(inArray(courses.id, courseIds));

    /*
     * Programmes point at a qualification with ON DELETE SET NULL, so deleting
     * the row alone would leave a programme attached to nothing rather than
     * removing it. A programme built for this qualification goes with it; the
     * scrub script takes the same view.
     */
    await tx
      .delete(learningPaths)
      .where(and(eq(learningPaths.organisationId, session.organisationId), eq(learningPaths.qualificationId, qualificationId)));

    // Everything else - modules, topics, elements, criteria, study units,
    // outcomes, documents - is ON DELETE CASCADE from the qualification.
    await tx.delete(qualifications).where(eq(qualifications.id, qualificationId));

    await recordAudit(tx, {
      organisationId: session.organisationId,
      actorId: session.userId,
      actorRole: session.roles[0],
      action: "qualification.deleted",
      entityType: "qualification",
      entityId: qualificationId,
      before: { title: held.title, removed: usage.removes },
      after: { reason: why },
    });

    return { title: held.title };
  });
}

/**
 * Retires a qualification: hidden from the lists, every record kept (D79).
 * The status it had is kept in the audit trail, so Restore puts it back.
 */
export async function retireQualification(session: AuthenticatedSession, qualificationId: string, reason: string): Promise<void> {
  assertSessionCan(session, "qualification:manage");
  const why = checkedReason(reason);
  await withTenant(session.organisationId, async (tx) => {
    const [held] = await tx
      .select({ title: qualifications.title, status: qualifications.status })
      .from(qualifications)
      .where(eq(qualifications.id, qualificationId));
    if (!held) throw new QualificationInUseError("That qualification was not found.", []);
    if (held.status === "archived") return;
    await tx.update(qualifications).set({ status: "archived" }).where(eq(qualifications.id, qualificationId));
    await recordAudit(tx, {
      organisationId: session.organisationId,
      actorId: session.userId,
      actorRole: session.roles[0],
      action: "qualification.retired",
      entityType: "qualification",
      entityId: qualificationId,
      before: { title: held.title, status: held.status },
      after: { status: "archived", reason: why },
    });
  });
}

/** Puts a retired qualification back in the lists, as it was before. */
export async function restoreQualification(session: AuthenticatedSession, qualificationId: string): Promise<void> {
  assertSessionCan(session, "qualification:manage");
  await withTenant(session.organisationId, async (tx) => {
    const [held] = await tx
      .select({ status: qualifications.status })
      .from(qualifications)
      .where(eq(qualifications.id, qualificationId));
    if (!held || held.status !== "archived") return;
    const [last] = await tx
      .select({ before: auditLog.before })
      .from(auditLog)
      .where(and(eq(auditLog.entityId, qualificationId), eq(auditLog.action, "qualification.retired")))
      .orderBy(desc(auditLog.occurredAt))
      .limit(1);
    const was = (last?.before as { status?: string } | null)?.status;
    const status = was === "published" || was === "in_review" ? was : "draft";
    await tx.update(qualifications).set({ status }).where(eq(qualifications.id, qualificationId));
    await recordAudit(tx, {
      organisationId: session.organisationId,
      actorId: session.userId,
      actorRole: session.roles[0],
      action: "qualification.restored",
      entityType: "qualification",
      entityId: qualificationId,
      before: { status: "archived" },
      after: { status },
    });
  });
}
