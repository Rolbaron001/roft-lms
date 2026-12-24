/**
 * A cohort's summative results are held for internal moderation and released
 * together with the feedback form (job sheet D136, meeting of 15 December
 * 2026). Against a live database.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { withPlatformScope, withTenant } from "@/db/client";
import {
  assessmentDecisions,
  assessmentSubmissions,
  assessments,
  cohortMembers,
  cohorts,
  courses,
  feedbackRequests,
  notifications,
  organisations,
  userRoles,
  users,
} from "@/db/schema";
import { permissionsFor, PermissionDeniedError, type Role } from "@/lib/rbac";
import type { AuthenticatedSession } from "@/lib/session";
import { getAssessmentForLearner } from "@/lib/assessment";
import { getSitting } from "@/lib/papers";
import { cohortReleaseList, MODERATION_DAYS, releaseResultsNow, releaseSweep, resultReleased } from "@/lib/summative-release";

const DAY = 24 * 60 * 60 * 1000;
const ids: Record<string, string> = {};
let organisationId: string;

const sessionFor = (roles: Role[], userId: string): AuthenticatedSession => ({
  sessionId: "00000000-0000-0000-0000-000000000000",
  userId,
  organisationId,
  email: "release@example.test",
  firstName: "Release",
  lastName: "Tester",
  roles,
  permissions: permissionsFor({ roles }),
  mustChangePassword: false,
  aiOn: false,
});

const released = (userId: string, assessmentId: string, purpose = "summative") =>
  withTenant(organisationId, (tx) => resultReleased(tx, userId, assessmentId, purpose));

beforeAll(async () => {
  const slug = `release-${Date.now()}`;
  await withPlatformScope("summative release fixture", async (tx) => {
    const [org] = await tx.insert(organisations).values({ slug, legalName: "Release Ltd", displayName: "Release", status: "active" }).returning({ id: organisations.id });
    organisationId = org.id;
    for (const [name, role] of [["admin", "tenant_admin"], ["assessor", "assessor"], ["anna", "learner"], ["ben", "learner"], ["cara", "learner"]] as [string, Role][]) {
      const [user] = await tx.insert(users).values({ organisationId, email: `${name}-${slug}@example.test`, firstName: name, lastName: "Tester", status: "active" }).returning({ id: users.id });
      await tx.insert(userRoles).values({ organisationId, userId: user.id, role });
      ids[name] = user.id;
    }
    const [cohort] = await tx.insert(cohorts).values({ organisationId, name: "Marketing 2027", startDate: "2027-01-11", status: "running" }).returning({ id: cohorts.id });
    ids.cohort = cohort.id;
    // Anna and Ben are on the cohort; Cara is an individual enrolment.
    await tx.insert(cohortMembers).values([
      { organisationId, cohortId: cohort.id, userId: ids.anna },
      { organisationId, cohortId: cohort.id, userId: ids.ben },
    ]);
    const [course] = await tx.insert(courses).values({ organisationId, title: "SU1", status: "published" }).returning({ id: courses.id });
    for (const [key, purpose] of [["summative", "summative"], ["second", "summative"], ["workbook", "formative"]] as const) {
      const [assessment] = await tx.insert(assessments).values({ organisationId, courseId: course.id, title: key, purpose }).returning({ id: assessments.id });
      ids[key] = assessment.id;
    }
    // Anna's result is settled; Ben's is still with the moderator.
    for (const [learner, status] of [["anna", "finalised"], ["ben", "assessed"], ["cara", "finalised"]] as const) {
      const [submission] = await tx
        .insert(assessmentSubmissions)
        .values({ organisationId, assessmentId: ids.summative, userId: ids[learner], status, submittedAt: new Date() })
        .returning({ id: assessmentSubmissions.id });
      ids[`s_${learner}`] = submission.id;
      await tx.insert(assessmentDecisions).values({ organisationId, submissionId: submission.id, assessorId: ids.assessor, outcome: "competent", comments: `Well done, ${learner}.`, signedAt: new Date() });
    }
    await tx.insert(assessmentSubmissions).values({ organisationId, assessmentId: ids.second, userId: ids.anna, status: "finalised", submittedAt: new Date() });
  });
});

afterAll(async () => {
  await withPlatformScope("summative release teardown", (tx) => tx.delete(organisations).where(eq(organisations.id, organisationId)));
});

describe("holding a cohort's summative results", () => {
  it("holds a learner's summative on a cohort, not a workbook and not a learner on no cohort", async () => {
    expect(await released(ids.anna, ids.summative)).toBe(false);
    expect(await released(ids.anna, ids.workbook, "formative")).toBe(true);
    expect(await released(ids.cara, ids.summative)).toBe(true);
  });

  // D131, checked 24 December 2026: the quiz and evidence page told a learner
  // "found competent" before the release, and the assessor's comments on a
  // summative never reached the learner at all.
  it("keeps the result off every page until then, and brings the assessor's comments with it", async () => {
    await withTenant(organisationId, (tx) => tx.update(assessments).set({ status: "published" }).where(eq(assessments.id, ids.summative)));
    const page = (who: string) => getAssessmentForLearner(sessionFor(["learner"], ids[who]), ids.summative);
    expect((await page("anna")).held).toBe(true);
    expect((await page("cara")).held).toBe(false);
    expect((await getSitting(sessionFor(["learner"], ids.anna), ids.s_anna)).returned).toBeNull();
    expect((await getSitting(sessionFor(["learner"], ids.cara), ids.s_cara)).returned).toMatchObject({ outcome: "competent", comments: "Well done, cara." });
  });

  it("shows the cohort what waits, and when it goes", async () => {
    const list = await cohortReleaseList(sessionFor(["tenant_admin"], ids.admin), ids.cohort);
    const first = list.find((row) => row.assessmentId === ids.summative)!;
    expect(first).toMatchObject({ handedIn: 2, settled: 1, releasedAt: null });
    expect(first.due!.getTime() - Date.now()).toBeGreaterThan((MODERATION_DAYS - 1) * DAY);
  });

  it("releases nothing during the moderation period, nor while a decision is unsettled", async () => {
    expect((await releaseSweep(organisationId)).released).toBe(0);
    const later = new Date(Date.now() + (MODERATION_DAYS + 1) * DAY);
    const result = await releaseSweep(organisationId, later);
    // The second summative has only Anna's settled result, so it goes; the first waits for Ben.
    expect(result.released).toBe(1);
    expect(await released(ids.anna, ids.summative)).toBe(false);
    expect(await released(ids.anna, ids.second)).toBe(true);
  });

  it("releases once all are settled, tells each learner and sends the feedback form once", async () => {
    await withPlatformScope("settle Ben", (tx) => tx.update(assessmentSubmissions).set({ status: "moderated" }).where(eq(assessmentSubmissions.id, ids.s_ben)));
    const later = new Date(Date.now() + (MODERATION_DAYS + 1) * DAY);
    expect((await releaseSweep(organisationId, later)).released).toBe(1);
    expect(await released(ids.anna, ids.summative)).toBe(true);
    expect(await released(ids.ben, ids.summative)).toBe(true);

    const requests = await withPlatformScope("summative release test reads the feedback requests", (tx) =>
      tx.select().from(feedbackRequests).where(and(eq(feedbackRequests.cohortId, ids.cohort), eq(feedbackRequests.assessmentId, ids.summative))),
    );
    expect(requests).toHaveLength(1);
    const told = await withPlatformScope("summative release test reads the notifications", (tx) =>
      tx.select().from(notifications).where(and(eq(notifications.organisationId, organisationId), eq(notifications.kind, "assessment.decided"), eq(notifications.channel, "email"))),
    );
    const aboutFirst = told.filter((row) => row.linkPath === `/feedback/${requests[0].id}`);
    expect(aboutFirst.map((row) => row.userId).sort()).toEqual([ids.anna, ids.ben].sort());

    // The next hour's run does nothing more.
    expect((await releaseSweep(organisationId, later)).released).toBe(0);
  });

  it("lets a person who manages sessions release early, and nobody else", async () => {
    await withPlatformScope("a fresh summative", async (tx) => {
      const [course] = await tx.select({ id: courses.id }).from(courses).where(eq(courses.organisationId, organisationId));
      const [assessment] = await tx.insert(assessments).values({ organisationId, courseId: course.id, title: "third", purpose: "summative" }).returning({ id: assessments.id });
      ids.third = assessment.id;
      await tx.insert(assessmentSubmissions).values({ organisationId, assessmentId: assessment.id, userId: ids.ben, status: "finalised", submittedAt: new Date() });
    });
    await expect(releaseResultsNow(sessionFor(["learner"], ids.ben), ids.cohort, ids.third)).rejects.toBeInstanceOf(PermissionDeniedError);
    expect(await releaseResultsNow(sessionFor(["tenant_admin"], ids.admin), ids.cohort, ids.third)).toBe(true);
    expect(await released(ids.ben, ids.third)).toBe(true);
    const list = await cohortReleaseList(sessionFor(["tenant_admin"], ids.admin), ids.cohort);
    expect(list.find((row) => row.assessmentId === ids.third)).toMatchObject({ automatic: false });
    expect(await releaseResultsNow(sessionFor(["tenant_admin"], ids.admin), ids.cohort, ids.third)).toBe(false);
  });
});
