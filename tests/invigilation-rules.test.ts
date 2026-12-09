/**
 * The final assessment's people and papers (job sheet D123, Assessment
 * Policy Rev Aug 2022):
 *
 * - 6.2.9(c): nobody involved in the learners' training invigilates their
 *   final assessment;
 * - 6.3.7: each candidate's identity is checked;
 * - 6.2.11: printed papers are destroyed within 24 hours of the sitting.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { withPlatformScope, withTenant } from "@/db/client";
import {
  assessments,
  cohortMembers,
  cohortSessions,
  cohorts,
  courses,
  invigilatedSittings,
  organisations,
  sittingCandidates,
  userRoles,
  users,
} from "@/db/schema";
import {
  confirmIdentity,
  createSitting,
  papersState,
  recordPaperDisposal,
  setSittingInvigilator,
  setSittingStatus,
} from "@/lib/invigilation";
import { permissionsFor } from "@/lib/rbac";
import type { AuthenticatedSession } from "@/lib/session";

let organisationId: string;
let admin: AuthenticatedSession;
const ids = { trainer: "", sessionTrainer: "", outsider: "", learner: "", session: "", paper: "" };

beforeAll(async () => {
  const slug = `invig-${Date.now()}`;
  const made = await withPlatformScope("invigilation rules fixture", async (tx) => {
    const [organisation] = await tx
      .insert(organisations)
      .values({ slug, legalName: `${slug} Ltd`, displayName: "Invigilation Test Provider", status: "active" })
      .returning({ id: organisations.id });
    const org = organisation.id;
    const person = async (email: string, firstName: string, role: "tenant_admin" | "instructor" | "learner") => {
      const [row] = await tx
        .insert(users)
        .values({ organisationId: org, email, firstName, lastName: "Test", status: "active" })
        .returning({ id: users.id });
      await tx.insert(userRoles).values({ organisationId: org, userId: row.id, role });
      return row.id;
    };
    const staff = await person(`admin@${slug}.test`, "Ada", "tenant_admin");
    const trainer = await person(`trainer@${slug}.test`, "Thandi", "instructor");
    const sessionTrainer = await person(`guest@${slug}.test`, "Sipho", "instructor");
    const outsider = await person(`invigilator@${slug}.test`, "Olga", "instructor");
    const learner = await person(`learner@${slug}.test`, "Lerato", "learner");

    const [course] = await tx.insert(courses).values({ organisationId: org, title: "SU1", status: "published" }).returning({ id: courses.id });
    const [cohort] = await tx
      .insert(cohorts)
      .values({ organisationId: org, courseId: course.id, name: "March", startDate: "2027-03-01", status: "running", facilitatorId: trainer })
      .returning({ id: cohorts.id });
    await tx.insert(cohortMembers).values({ organisationId: org, cohortId: cohort.id, userId: learner });
    // A lecture given by somebody other than the cohort's facilitator.
    await tx
      .insert(cohortSessions)
      .values({ organisationId: org, cohortId: cohort.id, kind: "lecture", scheduledDate: "2027-03-02", facilitatorId: sessionTrainer });
    const [sitting] = await tx
      .insert(cohortSessions)
      .values({ organisationId: org, cohortId: cohort.id, kind: "summative", scheduledDate: "2027-04-01", startTime: "09:00" })
      .returning({ id: cohortSessions.id });
    const [paper] = await tx
      .insert(assessments)
      .values({ organisationId: org, courseId: course.id, title: "Summative 1", purpose: "summative", status: "published" })
      .returning({ id: assessments.id });
    return { org, staff, trainer, sessionTrainer, outsider, learner, session: sitting.id, paper: paper.id };
  });
  organisationId = made.org;
  Object.assign(ids, made);
  admin = {
    sessionId: "00000000-0000-0000-0000-000000000000",
    userId: made.staff,
    organisationId,
    email: "admin@invig.test",
    firstName: "Ada",
    lastName: "Test",
    roles: ["tenant_admin"],
    permissions: permissionsFor({ roles: ["tenant_admin"] }),
    mustChangePassword: false,
    aiOn: false,
  };
});

afterAll(async () => {
  await withPlatformScope("invigilation rules teardown", async (tx) => {
    await tx.delete(organisations).where(eq(organisations.id, organisationId));
  });
});

describe("who may invigilate (6.2.9)", () => {
  it("refuses the cohort's facilitator", async () => {
    await expect(
      createSitting(admin, { sessionId: ids.session, assessmentId: ids.paper, invigilatorId: ids.trainer }),
    ).rejects.toThrow(/Thandi Test facilitated this cohort/);
  });

  it("refuses somebody who facilitated one of its sessions", async () => {
    await expect(
      createSitting(admin, { sessionId: ids.session, assessmentId: ids.paper, invigilatorId: ids.sessionTrainer }),
    ).rejects.toThrow(/facilitated this cohort/);
  });

  it("accepts somebody outside the training, and refuses a trainer afterwards too", async () => {
    const sitting = await createSitting(admin, { sessionId: ids.session, assessmentId: ids.paper, invigilatorId: ids.outsider });
    expect(sitting.invigilatorId).toBe(ids.outsider);
    await expect(setSittingInvigilator(admin, sitting.id, ids.trainer)).rejects.toThrow(/facilitated this cohort/);
    await setSittingInvigilator(admin, sitting.id, null);
  });
});

describe("identity (6.3.7) and printed papers (6.2.11)", () => {
  it("records the identity check before admission, and the papers only after closing", async () => {
    const [sitting] = await withTenant(organisationId, (tx) =>
      tx.select({ id: invigilatedSittings.id }).from(invigilatedSittings).where(eq(invigilatedSittings.sessionId, ids.session)),
    );

    await confirmIdentity(admin, sitting.id, ids.learner);
    const [row] = await withTenant(organisationId, (tx) =>
      tx.select().from(sittingCandidates).where(eq(sittingCandidates.sittingId, sitting.id)),
    );
    expect(row.identityCheckedAt).toBeInstanceOf(Date);
    expect(row.identityCheckedById).toBe(admin.userId);
    expect(row.outcome).toBeNull();

    await expect(confirmIdentity(admin, sitting.id, ids.outsider)).rejects.toThrow(/not on this cohort/);
    await expect(recordPaperDisposal(admin, sitting.id, "destroyed")).rejects.toThrow(/Close the sitting first/);

    await setSittingStatus(admin, sitting.id, "closed");
    await expect(recordPaperDisposal(admin, sitting.id, "shredded")).rejects.toThrow(/destroyed or none were printed/);
    await recordPaperDisposal(admin, sitting.id, "destroyed");

    const [after] = await withTenant(organisationId, (tx) =>
      tx.select().from(invigilatedSittings).where(eq(invigilatedSittings.id, sitting.id)),
    );
    expect(after.papersDisposal).toBe("destroyed");
    expect(papersState({ status: after.status, closedAt: after.closedAt, disposedAt: after.papersDisposedAt, now: new Date() })).toBe("recorded");
    await expect(confirmIdentity(admin, sitting.id, ids.learner)).rejects.toThrow(/over/);
  });
});

describe("the 24 hours", () => {
  const closedAt = new Date("2027-04-01T10:00:00Z");
  const at = (iso: string) => new Date(iso);

  it("is not due before the sitting closes", () => {
    expect(papersState({ status: "in_progress", closedAt: null, disposedAt: null, now: at("2027-04-05T00:00:00Z") })).toBe("not_yet");
  });

  it("is due for 24 hours, then overdue", () => {
    expect(papersState({ status: "closed", closedAt, disposedAt: null, now: at("2027-04-02T10:00:00Z") })).toBe("due");
    expect(papersState({ status: "closed", closedAt, disposedAt: null, now: at("2027-04-02T10:00:01Z") })).toBe("overdue");
  });

  it("says when the record was made late", () => {
    expect(papersState({ status: "closed", closedAt, disposedAt: at("2027-04-01T15:00:00Z"), now: at("2027-04-09T00:00:00Z") })).toBe("recorded");
    expect(papersState({ status: "closed", closedAt, disposedAt: at("2027-04-03T09:00:00Z"), now: at("2027-04-09T00:00:00Z") })).toBe("recorded_late");
  });
});
