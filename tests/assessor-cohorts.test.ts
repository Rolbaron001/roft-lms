/**
 * The assessor's cohorts on Home (job sheet D137): each cohort the assessor
 * looks after, with what waits and where its summatives stand. Against a
 * live database.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { withPlatformScope } from "@/db/client";
import { assessmentSubmissions, assessments, cohortMembers, cohorts, courses, organisations, programmeStaff, userRoles, users } from "@/db/schema";
import { listAssessorQueue } from "@/lib/assessment";
import { assessorCohorts } from "@/lib/assessor-cohorts";
import { permissionsFor, type Role } from "@/lib/rbac";
import type { AuthenticatedSession } from "@/lib/session";

const ids: Record<string, string> = {};
let organisationId: string;

const sessionFor = (roles: Role[], userId: string): AuthenticatedSession => ({
  sessionId: "00000000-0000-0000-0000-000000000000",
  userId,
  organisationId,
  email: "assessor-cohorts@example.test",
  firstName: "Assessor",
  lastName: "Tester",
  roles,
  permissions: permissionsFor({ roles }),
  mustChangePassword: false,
  aiOn: false,
});

beforeAll(async () => {
  const slug = `assessor-cohorts-${Date.now()}`;
  await withPlatformScope("assessor cohorts fixture", async (tx) => {
    const [org] = await tx.insert(organisations).values({ slug, legalName: "Cards Ltd", displayName: "Cards", status: "active" }).returning({ id: organisations.id });
    organisationId = org.id;
    for (const [name, role] of [["assessor", "assessor"], ["anna", "learner"], ["ben", "learner"]] as [string, Role][]) {
      const [user] = await tx.insert(users).values({ organisationId, email: `${name}-${slug}@example.test`, firstName: name, lastName: "Tester", status: "active" }).returning({ id: users.id });
      await tx.insert(userRoles).values({ organisationId, userId: user.id, role });
      ids[name] = user.id;
    }
    for (const key of ["mine", "theirs"]) {
      const [course] = await tx.insert(courses).values({ organisationId, title: key, status: "published" }).returning({ id: courses.id });
      ids[`course_${key}`] = course.id;
      const [cohort] = await tx.insert(cohorts).values({ organisationId, name: `Cohort ${key}`, startDate: "2026-11-01", status: "running", courseId: course.id }).returning({ id: cohorts.id });
      ids[`cohort_${key}`] = cohort.id;
      const [assessment] = await tx.insert(assessments).values({ organisationId, courseId: course.id, title: `Summative ${key}`, purpose: "summative" }).returning({ id: assessments.id });
      ids[`assessment_${key}`] = assessment.id;
    }
    // The assessor is named on one course only.
    await tx.insert(programmeStaff).values({ organisationId, userId: ids.assessor, capacity: "assessor", courseId: ids.course_mine });
    await tx.insert(cohortMembers).values([
      { organisationId, cohortId: ids.cohort_mine, userId: ids.anna },
      { organisationId, cohortId: ids.cohort_theirs, userId: ids.ben },
    ]);
    const [waiting] = await tx
      .insert(assessmentSubmissions)
      .values({ organisationId, assessmentId: ids.assessment_mine, userId: ids.anna, status: "submitted", submittedAt: new Date() })
      .returning({ id: assessmentSubmissions.id });
    ids.waiting = waiting.id;
    await tx.insert(assessmentSubmissions).values({ organisationId, assessmentId: ids.assessment_theirs, userId: ids.ben, status: "submitted", submittedAt: new Date() });
  });
});

afterAll(async () => {
  await withPlatformScope("assessor cohorts teardown", (tx) => tx.delete(organisations).where(eq(organisations.id, organisationId)));
});

describe("the assessor's cohorts", () => {
  it("shows the cohort on the assessor's own course, its work waiting and its summative", async () => {
    const session = sessionFor(["assessor"], ids.assessor);
    const queue = (await listAssessorQueue(session)).map((row) => ({ submissionId: row.submissionId, href: `/assess/${row.submissionId}` }));
    const cards = await assessorCohorts(session, queue);
    expect(cards.map((card) => card.cohortId)).toEqual([ids.cohort_mine]);
    expect(cards[0]).toMatchObject({ waiting: 1, firstSubmissionId: ids.waiting, firstHref: `/assess/${ids.waiting}` });
    expect(cards[0].summatives).toEqual([expect.objectContaining({ assessmentId: ids.assessment_mine, handedIn: 1, settled: 0, releasedAt: null })]);
  });

  it("gives a moderator named on the other course that cohort, its sampled work linked to the sample", async () => {
    await withPlatformScope("name a moderator on the other course", (tx) =>
      tx.insert(programmeStaff).values({ organisationId, userId: ids.assessor, capacity: "moderator", courseId: ids.course_theirs }),
    );
    const session = sessionFor(["moderator"], ids.assessor);
    const [theirs] = await withPlatformScope("read the other cohort's hand-in", (tx) =>
      tx.select({ id: assessmentSubmissions.id }).from(assessmentSubmissions).where(eq(assessmentSubmissions.assessmentId, ids.assessment_theirs)),
    );
    const cards = await assessorCohorts(session, [{ submissionId: theirs.id, href: "/moderate#decision-x" }], new Date(), "moderator");
    expect(cards.map((card) => card.cohortId)).toEqual([ids.cohort_theirs]);
    expect(cards[0]).toMatchObject({ waiting: 1, firstHref: "/moderate#decision-x" });
  });
});
