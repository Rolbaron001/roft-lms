/**
 * Cohorts and the schedule that hangs off them, against a live database.
 *
 * The test that carries the design is the reschedule: a rollout is written as
 * "workbook 3 in week four", so moving the intake has to move everything for
 * everyone in one write. Storing dates instead of offsets would make that
 * forty edits nobody finishes, and the drift would be invisible.
 */
import { beforeAll, afterAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { withPlatformScope, withTenant } from "@/db/client";
import {
  attendanceRecords,
  auditLog,
  cohortMembers,
  cohorts as cohortsTable,
  competencies,
  competencyFrameworks,
  courses,
  organisations,
  qualifications,
  studyUnits,
  userRoles,
  users,
} from "@/db/schema";
import { enrolUser } from "@/lib/enrolment";
import {
  addLesson,
  addSection,
  createCourse,
  publishCourse,
  tagCourseCompetency,
} from "@/lib/authoring";
import { addStep, stepsForLearner } from "@/lib/spine";
import {
  addMember,
  CohortError,
  createCohort,
  dayFrom,
  getCohort,
  removeMember,
  rescheduleCohort,
  setEisaDates,
  setSchedule,
  setStepReleased,
} from "@/lib/cohorts";
import { autoPlan, cohortPlan, setStepDates } from "@/lib/cohort-plan";
import { cohortJourney } from "@/lib/cohort-journey";
import { cohortLifecycle } from "@/lib/cohort-lifecycle";
import { commitEisaResults, proposeEisaResults } from "@/lib/eisa-results-import";
import { activateCohort, recordCandidateNumber, recordEisaEntries, recordMock, recordOutcome, setExpectedLearners } from "@/lib/cohort-lifecycle-records";
import { recordCohortPayment } from "@/lib/enrolment-documents";
import { monitoringVisit } from "@/lib/monitoring-visit";
import { recordMonitoringVisit, respondToMonitoringVisit } from "@/lib/monitoring-records";
import { learnerCalendar } from "@/lib/learner-calendar";
import { draftFromTemplate, saveTemplateForQualification, saveTemplateFromCohort, templateForCohort, templateForQualification } from "@/lib/rollout-templates";
import { scheduleSession, sessionChoices } from "@/lib/scheduling";
import { addAssessmentItem, createAssessment, publishAssessment } from "@/lib/assessment";
import { permissionsFor, type Role } from "@/lib/rbac";
import type { AuthenticatedSession } from "@/lib/session";

let organisationId: string;
let competencyId: string;
let admin: AuthenticatedSession;
let learner: AuthenticatedSession;
let other: AuthenticatedSession;

function sessionFor(roles: Role[], userId: string): AuthenticatedSession {
  return {
    sessionId: "00000000-0000-0000-0000-000000000000",
    userId,
    organisationId,
    email: "test@example.test",
    firstName: "Test",
    lastName: "User",
    roles,
    permissions: permissionsFor({ roles }),
    mustChangePassword: false,
    aiOn: false,
  };
}

async function createPerson(email: string, roles: Role[]) {
  return withPlatformScope("cohort test fixture", async (tx) => {
    const [user] = await tx
      .insert(users)
      .values({
        organisationId,
        email,
        firstName: email.split("@")[0],
        lastName: "Tester",
        status: "active",
      })
      .returning({ id: users.id });
    for (const role of roles) {
      await tx.insert(userRoles).values({ organisationId, userId: user.id, role });
    }
    return user.id;
  });
}

function suffix() {
  return Math.random().toString(36).slice(2, 8);
}

/** Activates a cohort directly, so its material can open to its learners (D99). */
async function activate<T extends { id: string }>(cohort: T): Promise<T> {
  await withTenant(organisationId, (tx) => tx.update(cohortsTable).set({ activatedAt: new Date() }).where(eq(cohortsTable.id, cohort.id)));
  return cohort;
}

/** A published course with four steps, ready to be scheduled. */
async function buildCourse() {
  const course = await createCourse(admin, { title: `Cohort ${suffix()}` });
  const section = await addSection(admin, {
    courseId: course.id,
    title: "Study Unit 1",
  });

  const stepIds: string[] = [];
  for (let index = 1; index <= 4; index += 1) {
    const lesson = await addLesson(admin, {
      sectionId: section.id,
      title: `Workbook ${index}`,
    });
    const step = await addStep(admin, {
      courseId: course.id,
      kind: "lesson",
      lessonId: lesson.id,
      release: "open",
    });
    stepIds.push(step.id);
  }

  await tagCourseCompetency(admin, course.id, competencyId);
  const published = await publishCourse(admin, course.id);
  if (!published.ok) throw new Error(published.reasons.join(" "));

  return { courseId: course.id, stepIds };
}

beforeAll(async () => {
  const slug = `cohort-${Date.now()}`;

  const created = await withPlatformScope("cohort test setup", async (tx) => {
    const [organisation] = await tx
      .insert(organisations)
      .values({
        slug,
        legalName: `${slug} Ltd`,
        displayName: "Cohort Test Co",
        status: "active",
      })
      .returning({ id: organisations.id });

    const [framework] = await tx
      .insert(competencyFrameworks)
      .values({ organisationId: organisation.id, name: "Framework" })
      .returning({ id: competencyFrameworks.id });

    const [competency] = await tx
      .insert(competencies)
      .values({
        organisationId: organisation.id,
        frameworkId: framework.id,
        code: "COH-01",
        name: "Demonstrated capability",
      })
      .returning({ id: competencies.id });

    return { organisationId: organisation.id, competencyId: competency.id };
  });

  organisationId = created.organisationId;
  competencyId = created.competencyId;

  admin = sessionFor(
    ["tenant_admin"],
    await createPerson("admin@cohort.test", ["tenant_admin"]),
  );
  learner = sessionFor(
    ["learner"],
    await createPerson("learner@cohort.test", ["learner"]),
  );
  other = sessionFor(
    ["learner"],
    await createPerson("other@cohort.test", ["learner"]),
  );
});

afterAll(async () => {
  await withPlatformScope("cohort test teardown", (tx) =>
    tx.delete(organisations).where(eq(organisations.id, organisationId)),
  );
});

describe("a cohort", () => {
  it("enrols a member on its course as well as listing them", async () => {
    const { courseId } = await buildCourse();
    const cohort = await createCohort(admin, {
      courseId,
      name: "Intake 1",
      startDate: "2026-02-02",
    });

    await addMember(admin, cohort.id, learner.userId);

    // A name on a register who cannot open anything is the half-state this
    // avoids: the spine answers for them, which means they are enrolled.
    const steps = await stepsForLearner(learner, courseId, learner.userId);
    expect(steps).toHaveLength(4);

    const detail = await getCohort(admin, cohort.id);
    expect(detail.members.map((m) => m.userId)).toContain(learner.userId);
  });

  it("keeps a departure on the record rather than deleting it", async () => {
    const { courseId } = await buildCourse();
    const cohort = await createCohort(admin, {
      courseId,
      name: "Intake 2",
      startDate: "2026-02-02",
    });

    await addMember(admin, cohort.id, learner.userId);
    await removeMember(admin, cohort.id, learner.userId);

    const rows = await withTenant(organisationId, (tx) =>
      tx
        .select()
        .from(cohortMembers)
        .where(eq(cohortMembers.cohortId, cohort.id)),
    );

    expect(rows).toHaveLength(1);
    expect(rows[0].leftAt).not.toBeNull();
  });

  it("does not list someone twice when they re-join", async () => {
    const { courseId } = await buildCourse();
    const cohort = await createCohort(admin, {
      courseId,
      name: "Intake 3",
      startDate: "2026-02-02",
    });

    await addMember(admin, cohort.id, learner.userId);
    await removeMember(admin, cohort.id, learner.userId);
    await addMember(admin, cohort.id, learner.userId);

    const detail = await getCohort(admin, cohort.id);
    const appearances = detail.members.filter(
      (m) => m.userId === learner.userId,
    );
    expect(appearances).toHaveLength(1);
    expect(appearances[0].leftAt).toBeNull();
  });

  it("refuses to add anyone to a cohort that has finished", async () => {
    const { courseId } = await buildCourse();
    const cohort = await createCohort(admin, {
      courseId,
      name: "Done",
      startDate: "2025-01-06",
    });

    await withTenant(organisationId, (tx) =>
      tx
        .update(cohortsTable)
        .set({ status: "finished" })
        .where(eq(cohortsTable.id, cohort.id)),
    );

    await expect(
      addMember(admin, cohort.id, learner.userId),
    ).rejects.toThrow(/finished/);
  });
});

describe("the schedule", () => {
  it("holds a step shut until the week it is taught", async () => {
    const { courseId, stepIds } = await buildCourse();

    // Starts a fortnight ago, so week one is open and week four is not.
    const start = new Date(Date.now() - 14 * 86_400_000)
      .toISOString()
      .slice(0, 10);

    const cohort = await activate(await createCohort(admin, {
      courseId,
      name: "Scheduled",
      startDate: start,
    }));
    await addMember(admin, cohort.id, learner.userId);

    await setSchedule(admin, cohort.id, [
      { stepId: stepIds[0], opensAfterDays: 0, dueAfterDays: 7 },
      { stepId: stepIds[1], opensAfterDays: 7, dueAfterDays: 14 },
      { stepId: stepIds[2], opensAfterDays: 21, dueAfterDays: 28 },
      { stepId: stepIds[3], opensAfterDays: 28, dueAfterDays: 35 },
    ]);

    const steps = await stepsForLearner(learner, courseId, learner.userId);

    expect(steps[0].open).toBe(true);
    expect(steps[1].open).toBe(true);
    expect(steps[2].open).toBe(false);
    expect(steps[2].blockedBy[0]).toMatch(/^Opens on .+\.$/);
    expect(steps[3].open).toBe(false);

    // And the learner is told when it is due, not merely that it is shut.
    expect(steps[0].dueAt).not.toBeNull();
  });

  /** The reason offsets are stored rather than dates. */
  it("moves every date when the intake moves", async () => {
    const { courseId, stepIds } = await buildCourse();

    const cohort = await createCohort(admin, {
      courseId,
      name: "Delayed",
      startDate: "2026-03-02",
    });
    await addMember(admin, cohort.id, learner.userId);
    await setSchedule(admin, cohort.id, [
      { stepId: stepIds[0], opensAfterDays: 0, dueAfterDays: 7 },
      { stepId: stepIds[3], opensAfterDays: 28, dueAfterDays: 35 },
    ]);

    const before = await getCohort(admin, cohort.id);
    const lastBefore = before.steps.find((s) => s.id === stepIds[3])!;
    expect(lastBefore.opensAt!.toISOString().slice(0, 10)).toBe("2026-03-30");

    // One write.
    await rescheduleCohort(admin, cohort.id, "2026-03-09");

    const after = await getCohort(admin, cohort.id);
    const lastAfter = after.steps.find((s) => s.id === stepIds[3])!;
    expect(lastAfter.opensAt!.toISOString().slice(0, 10)).toBe("2026-04-06");
    expect(
      after.steps.find((s) => s.id === stepIds[0])!.opensAt!.toISOString().slice(0, 10),
    ).toBe("2026-03-09");

    // The expected end (D112): set when given, moved with the start when not.
    await rescheduleCohort(admin, cohort.id, "2026-03-09", "2026-11-30");
    expect((await getCohort(admin, cohort.id)).cohort.endDate).toBe("2026-11-30");
    await rescheduleCohort(admin, cohort.id, "2026-03-16");
    expect((await getCohort(admin, cohort.id)).cohort.endDate).toBe("2026-12-07");
    await expect(rescheduleCohort(admin, cohort.id, "2026-03-16", "2026-01-01")).rejects.toThrow(/ends before it starts/);
  });

  it("refuses a step due before it opens", async () => {
    const { courseId, stepIds } = await buildCourse();
    const cohort = await createCohort(admin, {
      courseId,
      name: "Backwards",
      startDate: "2026-02-02",
    });

    await expect(
      setSchedule(admin, cohort.id, [
        { stepId: stepIds[0], opensAfterDays: 14, dueAfterDays: 7 },
      ]),
    ).rejects.toThrow(/due before it opens/);
  });

  it("refuses a schedule naming a step from another course", async () => {
    const first = await buildCourse();
    const second = await buildCourse();
    const cohort = await createCohort(admin, {
      courseId: first.courseId,
      name: "Mixed",
      startDate: "2026-02-02",
    });

    await expect(
      setSchedule(admin, cohort.id, [
        { stepId: second.stepIds[0], opensAfterDays: 0 },
      ]),
    ).rejects.toThrow(/not on this cohort/);
  });

  it("replaces the schedule rather than merging into it", async () => {
    const { courseId, stepIds } = await buildCourse();
    const cohort = await createCohort(admin, {
      courseId,
      name: "Rewritten",
      startDate: "2026-02-02",
    });

    await setSchedule(admin, cohort.id, [
      { stepId: stepIds[0], opensAfterDays: 0 },
      { stepId: stepIds[1], opensAfterDays: 7 },
    ]);
    await setSchedule(admin, cohort.id, [
      { stepId: stepIds[0], opensAfterDays: 0 },
    ]);

    const detail = await getCohort(admin, cohort.id);
    const scheduled = detail.steps.filter((s) => s.opensAfterDays !== null);
    expect(scheduled).toHaveLength(1);
  });

  /** Somebody on no cohort is governed by the course, not by nothing. */
  it("leaves a learner who is on no cohort ungated by dates", async () => {
    const { courseId, stepIds } = await buildCourse();
    const cohort = await createCohort(admin, {
      courseId,
      name: "Not theirs",
      // Far enough ahead that every step would be shut.
      startDate: "2030-01-07",
    });
    await addMember(admin, cohort.id, learner.userId);
    await setSchedule(admin, cohort.id, [
      { stepId: stepIds[0], opensAfterDays: 0 },
      { stepId: stepIds[1], opensAfterDays: 7 },
    ]);

    // The learner on the cohort waits.
    const theirs = await stepsForLearner(learner, courseId, learner.userId);
    expect(theirs[0].open).toBe(false);

    // Somebody simply assigned the course does not.
    const { enrolUser } = await import("@/lib/enrolment");
    await enrolUser(admin, { userId: other.userId, courseId });
    const mine = await stepsForLearner(other, courseId, other.userId);
    expect(mine[0].open).toBe(true);
    expect(mine[0].dueAt).toBeNull();
  });
});

/**
 * What the cohort screen reads, edits and writes back.
 *
 * setSchedule replaces a cohort's whole schedule rather than merging into it,
 * so a screen that cannot read a field back will silently delete it on the
 * next save. That is the failure these cover: not an exception, but a closing
 * time that quietly stops existing and is noticed weeks later by a step that
 * should have closed and did not.
 */
describe("editing a schedule through the screen", () => {
  it("reads back the closing grace period, not only opens and due", async () => {
    const { courseId, stepIds } = await buildCourse();
    const cohort = await createCohort(admin, {
      courseId,
      name: "Round trip",
      startDate: "2026-02-02",
    });

    await setSchedule(admin, cohort.id, [
      {
        stepId: stepIds[0],
        opensAfterDays: 0,
        dueAfterDays: 7,
        closesAfterDays: 3,
      },
    ]);

    const detail = await getCohort(admin, cohort.id);
    const step = detail.steps.find((entry) => entry.id === stepIds[0]);

    expect(step?.closesAfterDays).toBe(3);
    // Closing is counted from the due date, so day 7 plus 3 is day 10.
    expect(step?.closesAt?.toISOString().slice(0, 10)).toBe("2026-02-12");
  });

  it("preserves the whole schedule when the screen saves it back unchanged", async () => {
    const { courseId, stepIds } = await buildCourse();
    const cohort = await createCohort(admin, {
      courseId,
      name: "Saved again",
      startDate: "2026-02-02",
    });

    await setSchedule(admin, cohort.id, [
      {
        stepId: stepIds[0],
        opensAfterDays: 0,
        dueAfterDays: 7,
        closesAfterDays: 3,
      },
      { stepId: stepIds[1], opensAfterDays: 7, dueAfterDays: 14 },
    ]);

    // Exactly what the screen posts: every step it was given, straight back.
    const before = await getCohort(admin, cohort.id);
    await setSchedule(
      admin,
      cohort.id,
      before.steps
        .filter(
          (step) =>
            step.opensAfterDays !== null ||
            step.dueAfterDays !== null ||
            step.closesAfterDays !== null,
        )
        .map((step) => ({
          stepId: step.id,
          opensAfterDays: step.opensAfterDays,
          dueAfterDays: step.dueAfterDays,
          closesAfterDays: step.closesAfterDays,
        })),
    );

    const after = await getCohort(admin, cohort.id);

    expect(
      after.steps.map((step) => [
        step.opensAfterDays,
        step.dueAfterDays,
        step.closesAfterDays,
      ]),
    ).toEqual(
      before.steps.map((step) => [
        step.opensAfterDays,
        step.dueAfterDays,
        step.closesAfterDays,
      ]),
    );
  });

  /**
   * A cleared row means no dates at all, which is not the same as day zero:
   * day zero opens on the start date, no dates opens as soon as whatever
   * comes before it is done.
   */
  it("clears a step's dates when its row is emptied", async () => {
    const { courseId, stepIds } = await buildCourse();
    const cohort = await createCohort(admin, {
      courseId,
      name: "Cleared",
      startDate: "2026-02-02",
    });

    await setSchedule(admin, cohort.id, [
      { stepId: stepIds[0], opensAfterDays: 0 },
      { stepId: stepIds[1], opensAfterDays: 7 },
    ]);
    await setSchedule(admin, cohort.id, [
      { stepId: stepIds[0], opensAfterDays: 0 },
    ]);

    const detail = await getCohort(admin, cohort.id);
    const cleared = detail.steps.find((step) => step.id === stepIds[1]);

    expect(cleared?.opensAfterDays).toBeNull();
    expect(cleared?.opensAt).toBeNull();
  });
});

describe("dates", () => {
  it("counts days from the start without drifting", () => {
    expect(dayFrom("2026-03-02", 0).toISOString().slice(0, 10)).toBe(
      "2026-03-02",
    );
    expect(dayFrom("2026-03-02", 28).toISOString().slice(0, 10)).toBe(
      "2026-03-30",
    );
    // Across a month boundary, and across a leap day.
    expect(dayFrom("2028-02-28", 2).toISOString().slice(0, 10)).toBe(
      "2028-03-01",
    );
  });

  it("refuses a start date that is not a date", async () => {
    const { courseId } = await buildCourse();
    await expect(
      createCohort(admin, {
        courseId,
        name: "Bad",
        startDate: "next Monday",
      }),
    ).rejects.toThrow(CohortError);
  });
});

describe("the record", () => {
  it("writes a reschedule to the audit log, with both dates", async () => {
    const { courseId } = await buildCourse();
    const cohort = await createCohort(admin, {
      courseId,
      name: "Audited",
      startDate: "2026-02-02",
    });
    await rescheduleCohort(admin, cohort.id, "2026-02-09");

    const entries = await withTenant(organisationId, (tx) =>
      tx.select().from(auditLog).where(eq(auditLog.entityId, cohort.id)),
    );

    const move = entries.find((e) => e.action === "cohort.rescheduled");
    expect(move).toBeDefined();
    expect((move!.before as { startDate: string }).startDate).toBe("2026-02-02");
    expect((move!.after as { startDate: string }).startDate).toBe("2026-02-09");
  });
});

describe("a study unit released through its cohort (Heidi, 5 October 2026)", () => {
  it("shows nothing until placed in a cohort, then only what is released, by date or by hand", async () => {
    const { courseId, stepIds } = await buildCourse();
    await withTenant(organisationId, async (tx) => {
      const [qualification] = await tx.insert(qualifications).values({ organisationId, title: "Released Qual" }).returning({ id: qualifications.id });
      const [unit] = await tx.insert(studyUnits).values({ organisationId, qualificationId: qualification.id, code: "SU1", title: "Unit" }).returning({ id: studyUnits.id });
      await tx.update(courses).set({ studyUnitId: unit.id }).where(eq(courses.id, courseId));
    });
    const cohort = await activate(await createCohort(admin, { courseId, name: "Released intake", startDate: "2026-01-05" }));

    // Enrolled outside any cohort: the introduction only.
    await addMember(admin, cohort.id, other.userId);
    await removeMember(admin, cohort.id, other.userId);
    const outside = await stepsForLearner(other, courseId, other.userId);
    expect(outside.every((step) => !step.open)).toBe(true);
    expect(outside[0].blockedBy.join(" ")).toMatch(/placed in a cohort/);

    // On the cohort, nothing released yet.
    await addMember(admin, cohort.id, learner.userId);
    let steps = await stepsForLearner(learner, courseId, learner.userId);
    expect(steps.every((step) => !step.open)).toBe(true);
    expect(steps[0].blockedBy.join(" ")).toMatch(/facilitator releases it/);

    // The schedule opens the first; the facilitator releases the third by hand.
    await setSchedule(admin, cohort.id, [{ stepId: stepIds[0], opensAfterDays: 0 }]);
    await setStepReleased(admin, cohort.id, stepIds[2], true);
    steps = await stepsForLearner(learner, courseId, learner.userId);
    expect(steps.map((step) => step.open)).toEqual([true, false, true, false]);

    // A new schedule keeps the hand release.
    await setSchedule(admin, cohort.id, [{ stepId: stepIds[1], opensAfterDays: 0 }]);
    steps = await stepsForLearner(learner, courseId, learner.userId);
    expect(steps.map((step) => step.open)).toEqual([false, true, true, false]);

    // Taken back, it waits again.
    await setStepReleased(admin, cohort.id, stepIds[2], false);
    steps = await stepsForLearner(learner, courseId, learner.userId);
    expect(steps[2].open).toBe(false);
  });

  it("runs a whole qualification on one schedule, enrolling on every live study unit", async () => {
    const first = await buildCourse();
    const second = await buildCourse();
    const qualificationId = await withTenant(organisationId, async (tx) => {
      const [qualification] = await tx.insert(qualifications).values({ organisationId, title: "Whole Qual" }).returning({ id: qualifications.id });
      for (const [index, built] of [first, second].entries()) {
        const [unit] = await tx.insert(studyUnits).values({ organisationId, qualificationId: qualification.id, code: `SU${index + 1}`, title: `Unit ${index + 1}`, sortOrder: index }).returning({ id: studyUnits.id });
        await tx.update(courses).set({ studyUnitId: unit.id }).where(eq(courses.id, built.courseId));
      }
      return qualification.id;
    });
    const cohort = await activate(await createCohort(admin, { qualificationId, name: "Whole intake", startDate: "2026-01-05" }));
    const joiner = sessionFor(["learner"], await createPerson(`whole-${suffix()}@cohort.test`, ["learner"]));
    await addMember(admin, cohort.id, joiner.userId);

    // Enrolled on both units; nothing released yet in either.
    for (const built of [first, second]) {
      const steps = await stepsForLearner(joiner, built.courseId, joiner.userId);
      expect(steps.every((step) => !step.open)).toBe(true);
    }
    // One schedule across the units; a step from SU2 opens on its day.
    await setSchedule(admin, cohort.id, [{ stepId: second.stepIds[0], opensAfterDays: 0 }]);
    const su2 = await stepsForLearner(joiner, second.courseId, joiner.userId);
    expect(su2[0].open).toBe(true);
    const detail = await getCohort(admin, cohort.id);
    expect(detail.steps).toHaveLength(8);
    expect(detail.steps[0].title).toMatch(/^SU1 · /);
  });

  it("opens everything to a cohort of independent learners", async () => {
    const { courseId } = await buildCourse();
    await withTenant(organisationId, async (tx) => {
      const [qualification] = await tx.insert(qualifications).values({ organisationId, title: "Open Qual" }).returning({ id: qualifications.id });
      const [unit] = await tx.insert(studyUnits).values({ organisationId, qualificationId: qualification.id, code: "SU1", title: "Unit" }).returning({ id: studyUnits.id });
      await tx.update(courses).set({ studyUnitId: unit.id }).where(eq(courses.id, courseId));
    });
    const cohort = await createCohort(admin, { courseId, name: "Independent", startDate: "2026-01-05", releaseMode: "open" });
    const joiner = sessionFor(["learner"], await createPerson(`open-${suffix()}@cohort.test`, ["learner"]));
    await addMember(admin, cohort.id, joiner.userId);

    // Nothing opens until the cohort is activated (Heidi's life cycle, D99).
    const shut = await stepsForLearner(joiner, courseId, joiner.userId);
    expect(shut.every((step) => !step.open && step.blockedBy.includes("Opens when your cohort is activated."))).toBe(true);

    await activate(cohort);
    const steps = await stepsForLearner(joiner, courseId, joiner.userId);
    expect(steps.every((step) => step.open)).toBe(true);
  });

  it("drafts a plan from the qualification, and changes one item without touching the rest (Roland, 7 October 2026)", async () => {
    const first = await buildCourse();
    const second = await buildCourse();
    const qualificationId = await withTenant(organisationId, async (tx) => {
      const [qualification] = await tx.insert(qualifications).values({ organisationId, title: "Planned Qual" }).returning({ id: qualifications.id });
      for (const [index, built] of [first, second].entries()) {
        const [unit] = await tx.insert(studyUnits).values({ organisationId, qualificationId: qualification.id, code: `SU${index + 1}`, title: `Unit ${index + 1}`, sortOrder: index }).returning({ id: studyUnits.id });
        await tx.update(courses).set({ studyUnitId: unit.id }).where(eq(courses.id, built.courseId));
      }
      return qualification.id;
    });
    const cohort = await createCohort(admin, { qualificationId, name: "Planned intake", startDate: "2026-01-05" });

    // Nothing planned yet: every step is listed, none dated.
    let plan = await cohortPlan(admin, cohort.id);
    expect(plan.units.map((unit) => unit.code)).toEqual(["SU1", "SU2"]);
    expect(plan.steps).toHaveLength(8);
    expect(plan.steps.every((step) => step.opens === null)).toBe(true);

    // With no class sessions, the first unit starts a week in and the next
    // after the first one's sitting week.
    expect(await autoPlan(admin, cohort.id)).toBe(8);
    plan = await cohortPlan(admin, cohort.id);
    const su1 = plan.steps.filter((step) => step.unitCode === "SU1");
    const su2 = plan.steps.filter((step) => step.unitCode === "SU2");
    expect(su1.every((step) => step.opens === "2026-01-12")).toBe(true);
    expect(su2.every((step) => step.opens === "2026-01-26")).toBe(true);

    // One item moved; the others keep their dates.
    await setStepDates(admin, cohort.id, first.stepIds[1], { opens: "2026-02-02", due: "2026-02-09" });
    plan = await cohortPlan(admin, cohort.id);
    const moved = plan.steps.find((step) => step.id === first.stepIds[1])!;
    expect([moved.opens, moved.due]).toEqual(["2026-02-02", "2026-02-09"]);
    expect(plan.steps.find((step) => step.id === first.stepIds[0])!.opens).toBe("2026-01-12");

    // Undated, it waits for a hand release again.
    await setStepDates(admin, cohort.id, first.stepIds[1], { opens: null, due: null });
    plan = await cohortPlan(admin, cohort.id);
    expect(plan.steps.find((step) => step.id === first.stepIds[1])!.opens).toBeNull();

    // Due before it opens is refused, as is a step from another course.
    await expect(setStepDates(admin, cohort.id, first.stepIds[0], { opens: "2026-02-09", due: "2026-02-02" })).rejects.toThrow(/due before it opens/);
    const stranger = await buildCourse();
    await expect(setStepDates(admin, cohort.id, stranger.stepIds[0], { opens: "2026-02-02", due: null })).rejects.toThrow(/not on this cohort/);

    // A learner cannot plan.
    await expect(autoPlan(learner, cohort.id)).rejects.toThrow();
  });

  it("ticks each step of setting up a cohort from what is held, and says what comes next (Roland, 8 October 2026)", async () => {
    const { courseId, stepIds } = await buildCourse();
    const cohort = await createCohort(admin, { courseId, name: "Guided intake", startDate: "2026-01-05" });

    let journey = await cohortJourney(admin, cohort.id);
    expect([journey.done.learners, journey.done.plan, journey.done.sessions, journey.done.induction]).toEqual([false, false, false, false]);
    expect(journey.next).toBe("learners");

    await addMember(admin, cohort.id, other.userId);
    journey = await cohortJourney(admin, cohort.id);
    expect(journey.done.learners).toBe(true);
    expect(journey.next).toBe("plan");

    await setSchedule(admin, cohort.id, [{ stepId: stepIds[0], opensAfterDays: 7 }]);
    journey = await cohortJourney(admin, cohort.id);
    expect(journey.done.plan).toBe(true);
    expect(journey.next).toBe("sessions");

    // The induction on the calendar; the cohort is still a draft, unpaid.
    const induction = await scheduleSession(admin, { cohortId: cohort.id, kind: "induction", scheduledDate: "2026-01-05" });
    journey = await cohortJourney(admin, cohort.id);
    expect(journey.done.sessions).toBe(true);
    expect(journey.next).toBe("induction");
    expect(journey.running).toBe(false);
    let life = await cohortLifecycle(admin, cohort.id);
    expect(life.stage).toBe("draft");
    expect(life.canActivate).toBe(false);
    await expect(activateCohort(admin, cohort.id)).rejects.toThrow(/payment/);

    // Paid: ready for induction (a course outside any qualification has no QCTO gate).
    await recordCohortPayment(admin, cohort.id, { receivedOn: "2026-01-02", clientName: "Acme Client" });
    life = await cohortLifecycle(admin, cohort.id);
    expect(life.facts.qctoRequired).toBe(false);
    expect(life.stage).toBe("ready_for_induction");

    // Expecting two learners holds it back until both are on it.
    await setExpectedLearners(admin, cohort.id, 2);
    expect((await cohortLifecycle(admin, cohort.id)).stage).toBe("pending_setup");
    await setExpectedLearners(admin, cohort.id, null);

    // Activated: the learners are told; it is running; a learner cannot activate.
    await expect(activateCohort(learner, cohort.id)).rejects.toThrow();
    const sent = await activateCohort(admin, cohort.id);
    expect(sent.welcomed + sent.told).toBe(1);
    life = await cohortLifecycle(admin, cohort.id);
    expect(life.stage).toBe("active");
    expect(life.cohort.clientName).toBe("Acme Client");
    journey = await cohortJourney(admin, cohort.id);
    expect(journey.running).toBe(true);
    expect(journey.done.induction).toBe(false);
    await expect(activateCohort(admin, cohort.id)).rejects.toThrow(/already active/);

    // The induction held, with the learner present.
    await withTenant(organisationId, (tx) => tx.insert(attendanceRecords).values({ organisationId, sessionId: induction.id, userId: other.userId, status: "present" }));
    journey = await cohortJourney(admin, cohort.id);
    expect(journey.done.induction).toBe(true);
    life = await cohortLifecycle(admin, cohort.id);
    expect(life.learners[0].flags.induction).toBe("attended");
    expect(life.attendance.induction).toBe(100);

    // The EISA within its 90 days: put forward, and the entries not yet confirmed.
    const soon = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
    await setEisaDates(admin, cohort.id, { registrationCloses: null, eisaDate: soon, note: null });
    journey = await cohortJourney(admin, cohort.id);
    expect(journey.next).toBe("eisa");
    life = await cohortLifecycle(admin, cohort.id);
    expect(life.eisa.due).toBe(true);
    expect(life.alert).not.toBeNull();

    // Entered and confirmed: preparing for the EISA; a mock below the mark needs remediation.
    // The candidate number needs an entry first (D124).
    await expect(recordCandidateNumber(admin, cohort.id, { userId: other.userId, number: "AQP-0001" })).rejects.toThrow(/Enter the learner/);
    expect(await recordEisaEntries(admin, cohort.id, { userIds: [other.userId], status: "confirmed" })).toBe(1);
    await recordCandidateNumber(admin, cohort.id, { userId: other.userId, number: " AQP-0001 " });
    expect((await cohortLifecycle(admin, cohort.id)).learners[0].eisaCandidateNumber).toBe("AQP-0001");
    expect((await cohortLifecycle(admin, cohort.id)).stage).toBe("eisa_prep");
    expect(await recordMock(admin, cohort.id, { userId: other.userId, score: 40, note: "Revise SU2" })).toBe("needs_remediation");
    life = await cohortLifecycle(admin, cohort.id);
    expect(life.learners[0].flags.mock).toBe("needs_remediation");
    expect(life.stage).toBe("awaiting_eisa");
    await expect(recordMock(admin, cohort.id, { userId: other.userId, score: 140 })).rejects.toThrow(/percentage/);

    // The outcome from the partner's spreadsheet (D113): matched by candidate
    // number, a stranger left unmatched, nothing recorded until confirmed.
    const sheet = new TextEncoder().encode(
      "Results for the sitting\nCandidate No,Surname,Result,Date\nAQP-0001,Whoever,C,2026-12-01\nAQP-9999,Stranger,NYC,2026-12-01\n",
    );
    const proposal = await proposeEisaResults(admin, cohort.id, "results.csv", sheet);
    expect(proposal.lines.map((line) => [line.line, line.userId, line.outcome, line.on])).toEqual([
      [3, other.userId, "competent", "2026-12-01"],
      [4, null, null, "2026-12-01"],
    ]);
    expect((await cohortLifecycle(admin, cohort.id)).learners[0].finalOutcome).toBeNull();
    await expect(proposeEisaResults(learner, cohort.id, "results.csv", sheet)).rejects.toThrow();
    expect(await commitEisaResults(admin, cohort.id, [{ userId: other.userId, outcome: "competent", on: "2026-12-01" }])).toBe(1);

    // The outcome recorded: completed, and the EISA step done.
    await recordOutcome(admin, cohort.id, { userId: other.userId, outcome: "competent" });
    life = await cohortLifecycle(admin, cohort.id);
    expect(life.stage).toBe("completed");
    expect(life.learners[0].flags.outcome).toBe("competent");
    journey = await cohortJourney(admin, cohort.id);
    expect(journey.done.eisa).toBe(true);

    // The monitoring visit (D86, D122): the instrument's questions, in its order, gaps named.
    const visit = await monitoringVisit(admin, cohort.id);
    expect(visit.answers.map((answer) => answer.key)).toEqual([
      "provider", "learners", "timetable", "plans", "material", "enrolment", "documents", "registers",
      "induction", "workplace", "records", "meetings", "assessment", "eisa", "reports", "followUp",
    ]);
    expect(visit.answers.find((answer) => answer.key === "eisa")!.holds[0].values).toMatchObject({ entered: 1, confirmed: 1 });
    expect(visit.gaps).toBe(visit.answers.reduce((sum, answer) => sum + answer.gaps.length, 0));
    expect(visit.answers.every((answer) => answer.state !== "gap" || answer.gaps.length > 0)).toBe(true);
    expect(visit.answers.every((answer) => answer.gaps.every((gap) => gap.href || gap.code === "mon.gap.leisaLate"))).toBe(true);

    // A visit recorded afterwards: its recommendations stay a gap until answered.
    await expect(recordMonitoringVisit(admin, cohort.id, { visitedOn: "2099-01-01" })).rejects.toThrow(/once it has taken place/);
    await expect(recordMonitoringVisit(learner, cohort.id, { visitedOn: "2026-11-02" })).rejects.toThrow();
    const recorded = await recordMonitoringVisit(admin, cohort.id, {
      visitedOn: "2026-11-02",
      monitorName: "A Monitor",
      ratings: { implementation: 3, people: 4, assessment: null },
      overall: 3,
      recommendations: "File the staff meeting minutes.",
    });
    let followUp = (await monitoringVisit(admin, cohort.id)).answers.find((answer) => answer.key === "followUp")!;
    expect(followUp.gaps.map((gap) => gap.code)).toEqual(["mon.gap.followUp"]);
    expect(followUp.gaps[0].href).toContain(`#visit-${recorded.id}`);
    await respondToMonitoringVisit(admin, cohort.id, recorded.id, "Minutes filed from November.");
    const after = await monitoringVisit(admin, cohort.id);
    followUp = after.answers.find((answer) => answer.key === "followUp")!;
    expect(followUp.state).toBe("answered");
    expect(after.visits[0]).toMatchObject({ monitorName: "A Monitor", overall: 3, ratings: { implementation: 3, people: 4 }, response: "Minutes filed from November." });

    await expect(setEisaDates(admin, cohort.id, { registrationCloses: "2027-02-01", eisaDate: "2027-01-30", note: null })).rejects.toThrow(/before the EISA/);
    await expect(setEisaDates(learner, cohort.id, { registrationCloses: null, eisaDate: null, note: null })).rejects.toThrow();
  });

  it("dates a workbook from the class session that hands it out (job sheet D17)", async () => {
    const course = await createCourse(admin, { title: `Sessions ${suffix()}` });
    const section = await addSection(admin, { courseId: course.id, title: "Study Unit 1" });
    const lesson = await addLesson(admin, { sectionId: section.id, title: "Theory" });
    await addStep(admin, { courseId: course.id, kind: "lesson", lessonId: lesson.id, release: "open" });
    const workbook = await createAssessment(admin, { courseId: course.id, title: "SU1 WB1", purpose: "formative" });
    await addAssessmentItem(admin, { assessmentId: workbook.id, stem: "Question", options: ["Right", "Wrong"], correctIndexes: [0] });
    await publishAssessment(admin, workbook.id);
    const step = await addStep(admin, { courseId: course.id, kind: "assessment", assessmentId: workbook.id });
    await tagCourseCompetency(admin, course.id, competencyId);
    const published = await publishCourse(admin, course.id);
    if (!published.ok) throw new Error(published.reasons.join(" "));
    const cohort = await createCohort(admin, { courseId: course.id, name: "Session-dated intake", startDate: "2026-01-05" });

    // Handed out at the lecture on 12 January, handed in at the one on 19 January.
    await scheduleSession(admin, { cohortId: cohort.id, kind: "lecture", scheduledDate: "2026-01-12", meetingUrl: "meet.google.com/abc-defg-hij", handoutAssessmentId: workbook.id });
    await scheduleSession(admin, { cohortId: cohort.id, kind: "lecture", scheduledDate: "2026-01-19", handinAssessmentId: workbook.id });

    const plan = await cohortPlan(admin, cohort.id);
    const dated = plan.steps.find((one) => one.id === step.id)!;
    expect([dated.opens, dated.due]).toEqual(["2026-01-12", "2026-01-19"]);

    const choices = await sessionChoices(admin, cohort.id);
    expect(choices.workbooks.map((book) => book.assessmentId)).toContain(workbook.id);
    expect(choices.nextLecture).toBe(1);

    // A workbook from another cohort's course is refused.
    const stranger = await buildCourse();
    const other = await createCohort(admin, { courseId: stranger.courseId, name: "Other intake", startDate: "2026-01-05" });
    await expect(scheduleSession(admin, { cohortId: other.id, scheduledDate: "2026-01-12", handoutAssessmentId: workbook.id })).rejects.toThrow(/not on this cohort/);
  });

  it("keeps a roll-out as the programme's template and drafts the next cohort from it (D95)", async () => {
    const { courseId } = await buildCourse();
    const first = await createCohort(admin, { courseId, name: `Template intake ${suffix()}`, startDate: "2026-01-05" });
    const parsed = {
      rows: [
        { date: "2026-01-06", startTime: "09:00", endTime: "12:00", kind: "lecture" as const, title: "Study Unit 1" },
        { date: "2026-01-13", startTime: "09:00", endTime: "12:00", kind: "lecture" as const, title: "Study Unit 1" },
      ],
      handouts: new Map([["SU1 WB1", "2026-01-06"]]),
      submissions: new Map([["SU1 WB1", "2026-01-13"]]),
      unitStarts: new Map([[1, "2026-01-06"]]),
      summatives: new Map<number, { opens: string; due: string }>(),
      unused: [],
    };
    const kept = await saveTemplateFromCohort(admin, first.id, parsed, "roll-out.xlsx");
    expect(kept.gaps.some((gap) => /No summative sittings/.test(gap))).toBe(true);

    // The next cohort of the same course starts eight weeks later, on a Tuesday.
    const next = await createCohort(admin, { courseId, name: `Template intake ${suffix()}`, startDate: "2026-03-03" });
    const template = await templateForCohort(admin, next.id);
    expect(template?.filename).toBe("roll-out.xlsx");
    const drafted = await draftFromTemplate(admin, next.id);
    expect(drafted.rows.map((row) => row.date)).toEqual(["2026-03-03", "2026-03-10"]);
    expect(drafted.submissions.get("SU1 WB1")).toBe("2026-03-10");

    // A cohort of another course has no template.
    const other = await buildCourse();
    const elsewhere = await createCohort(admin, { courseId: other.courseId, name: `No template ${suffix()}`, startDate: "2026-03-03" });
    expect(await templateForCohort(admin, elsewhere.id)).toBeNull();
    await expect(draftFromTemplate(admin, elsewhere.id)).rejects.toThrow(/no roll-out template/);
  });

  it("keeps a template uploaded on the qualification, and drafts the qualification's cohorts from it (D95)", async () => {
    const built = await buildCourse();
    const qualificationId = await withTenant(organisationId, async (tx) => {
      const [qualification] = await tx.insert(qualifications).values({ organisationId, title: `Template Qual ${suffix()}` }).returning({ id: qualifications.id });
      const [unit] = await tx.insert(studyUnits).values({ organisationId, qualificationId: qualification.id, code: "SU1", title: "Unit 1", sortOrder: 0 }).returning({ id: studyUnits.id });
      await tx.update(courses).set({ studyUnitId: unit.id }).where(eq(courses.id, built.courseId));
      return qualification.id;
    });
    const parsed = {
      rows: [{ date: "2026-02-03", startTime: "09:00", endTime: "12:00", kind: "lecture" as const, title: "Study Unit 1" }],
      handouts: new Map([["SU1 WB1", "2026-02-03"]]),
      submissions: new Map<string, string>(),
      unitStarts: new Map([[1, "2026-02-03"]]),
      summatives: new Map<number, { opens: string; due: string }>(),
      unused: [],
    };

    // A learner may not keep one.
    await expect(saveTemplateForQualification(learner, qualificationId, parsed, "roll-out.xlsx")).rejects.toThrow();

    const kept = await saveTemplateForQualification(admin, qualificationId, parsed, "roll-out.xlsx");
    expect(kept.gaps.some((gap) => /No submission dates/.test(gap))).toBe(true);
    expect((await templateForQualification(admin, qualificationId))?.classes).toBe(1);

    const cohort = await createCohort(admin, { qualificationId, name: `Qual template intake ${suffix()}`, startDate: "2026-04-07" });
    expect((await templateForCohort(admin, cohort.id))?.filename).toBe("roll-out.xlsx");
    expect((await draftFromTemplate(admin, cohort.id)).rows.map((row) => row.date)).toEqual(["2026-04-07"]);
  });

  it("gives a learner their own calendar: classes, due dates and the external assessment (D94)", async () => {
    const course = await createCourse(admin, { title: `Calendar ${suffix()}` });
    const section = await addSection(admin, { courseId: course.id, title: "Study Unit 1" });
    const lesson = await addLesson(admin, { sectionId: section.id, title: "Theory" });
    await addStep(admin, { courseId: course.id, kind: "lesson", lessonId: lesson.id, release: "open" });
    const workbook = await createAssessment(admin, { courseId: course.id, title: "Calendar WB1", purpose: "formative" });
    await addAssessmentItem(admin, { assessmentId: workbook.id, stem: "Question", options: ["Right", "Wrong"], correctIndexes: [0] });
    await publishAssessment(admin, workbook.id);
    await addStep(admin, { courseId: course.id, kind: "assessment", assessmentId: workbook.id });
    await tagCourseCompetency(admin, course.id, competencyId);
    const published = await publishCourse(admin, course.id);
    if (!published.ok) throw new Error(published.reasons.join(" "));
    const cohort = await createCohort(admin, { courseId: course.id, name: `Calendar intake ${suffix()}`, startDate: "2026-01-05" });
    await addMember(admin, cohort.id, learner.userId);
    await withTenant(organisationId, (tx) => tx.update(cohortsTable).set({ eisaDate: "2026-06-10" }).where(eq(cohortsTable.id, cohort.id)));

    await scheduleSession(admin, { cohortId: cohort.id, kind: "lecture", scheduledDate: "2026-01-12", handoutAssessmentId: workbook.id });
    await scheduleSession(admin, { cohortId: cohort.id, kind: "lecture", scheduledDate: "2026-01-19", handinAssessmentId: workbook.id });
    await scheduleSession(admin, { cohortId: cohort.id, kind: "walk_in", scheduledDate: "2026-01-14" });

    const calendar = await learnerCalendar(learner);
    const mine = calendar.entries.filter((entry) => entry.cohortName === cohort.name || entry.title === "Calendar WB1");
    expect(mine.map((entry) => [entry.date, entry.type])).toEqual([
      ["2026-01-12", "session"],
      ["2026-01-19", "session"],
      ["2026-01-19", "due"],
      ["2026-06-10", "eisa"],
    ]);

    // Somebody not on the cohort sees none of it.
    const outsider = await learnerCalendar(other);
    expect(outsider.entries.some((entry) => entry.cohortName === cohort.name)).toBe(false);
  });

  it("leaves a course nobody walks in a cohort as it was", async () => {
    const { courseId } = await buildCourse();
    await withTenant(organisationId, async (tx) => {
      const [qualification] = await tx.insert(qualifications).values({ organisationId, title: "Self-paced Qual" }).returning({ id: qualifications.id });
      const [unit] = await tx.insert(studyUnits).values({ organisationId, qualificationId: qualification.id, code: "SU1", title: "Unit" }).returning({ id: studyUnits.id });
      await tx.update(courses).set({ studyUnitId: unit.id }).where(eq(courses.id, courseId));
    });
    await enrolUser(admin, { userId: learner.userId, courseId });
    const steps = await stepsForLearner(learner, courseId, learner.userId);
    expect(steps.every((step) => step.open)).toBe(true);
  });
});
