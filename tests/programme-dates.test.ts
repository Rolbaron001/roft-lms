/**
 * A programme's registration dates, enforced and updated from the QCTO's
 * circulars (job sheet D120).
 *
 * The test programme has an invented number (SP-999901) so the real circulars
 * on the Regulator shelf never name it, and a circular of its own is loaded
 * for the test and removed after.
 */
import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { withPlatformScope } from "@/db/client";
import { organisations, qualifications, regulatorDocuments, userRoles, users } from "@/db/schema";
import { createCohort } from "@/lib/cohorts";
import { applyCircular, dateNotices, enrolmentClosedReason, programmeDates } from "@/lib/programme-dates";
import { permissionsFor } from "@/lib/rbac";
import type { AuthenticatedSession } from "@/lib/session";

let organisationId: string;
let qualificationId: string;
let circularId: string;
let admin: AuthenticatedSession;

const CIRCULAR_TEXT = [
  "QCTO CIRCULAR 9 of 2026",
  "1. The QCTO has extended the life span of one (1) Skills Programmes.",
  "No. Skills Programme ID Assigned Quality Partner Skills Programme Descriptor NQF Level Credits Start Date End Date",
  "1 SP-999901 SERVICES",
  "SETA",
  "Test Cleaning Practice 2 30 2026/01/15 2029/01/15 2030/01/15 2033/01/15",
].join("\n");

beforeAll(async () => {
  const slug = `dates-${Date.now()}`;
  const made = await withPlatformScope("programme dates fixture", async (tx) => {
    const [organisation] = await tx
      .insert(organisations)
      .values({ slug, legalName: `${slug} Ltd`, displayName: "Dates Test Provider", status: "active" })
      .returning({ id: organisations.id });
    const [programme] = await tx
      .insert(qualifications)
      .values({
        organisationId: organisation.id,
        saqaId: "SP-999901",
        title: "Test Cleaning Practice",
        kind: "skills_programme",
        nqfLevel: 2,
        registrationEndDate: new Date("2023-01-15T00:00:00Z"),
        lastEnrolmentDate: new Date("2024-01-15T00:00:00Z"),
        lastAchievementDate: new Date("2027-01-15T00:00:00Z"),
      })
      .returning({ id: qualifications.id });
    const [staff] = await tx
      .insert(users)
      .values({ organisationId: organisation.id, email: "admin@dates.test", firstName: "Ada", lastName: "Admin", status: "active" })
      .returning({ id: users.id });
    await tx.insert(userRoles).values({ organisationId: organisation.id, userId: staff.id, role: "tenant_admin" });
    const [circular] = await tx
      .insert(regulatorDocuments)
      .values({
        kind: "circular",
        title: "QCTO Circular 9 of 2026 (test)",
        issuedOn: "2026-12-01",
        filename: "test-circular-9.pdf",
        mimeType: "application/pdf",
        sizeBytes: 1,
        storageKey: `test/${randomUUID()}`,
        contentHash: randomBytes(32).toString("hex"),
        searchText: CIRCULAR_TEXT,
      })
      .returning({ id: regulatorDocuments.id });
    return { organisation: organisation.id, programme: programme.id, staff: staff.id, circular: circular.id };
  });
  organisationId = made.organisation;
  qualificationId = made.programme;
  circularId = made.circular;
  admin = {
    sessionId: "00000000-0000-0000-0000-000000000000",
    userId: made.staff,
    organisationId,
    email: "admin@dates.test",
    firstName: "Ada",
    lastName: "Admin",
    roles: ["tenant_admin"],
    permissions: permissionsFor({ roles: ["tenant_admin"] }),
    mustChangePassword: false,
    aiOn: false,
  };
});

afterAll(async () => {
  await withPlatformScope("programme dates teardown", async (tx) => {
    await tx.delete(regulatorDocuments).where(eq(regulatorDocuments.id, circularId));
    await tx.delete(organisations).where(eq(organisations.id, organisationId));
  });
});

describe("the last date for enrolment", () => {
  it("is the cut-off, and registration end is not", () => {
    const programme = { title: "X", lastEnrolmentDate: new Date("2026-06-30T00:00:00Z") };
    expect(enrolmentClosedReason(programme, "2026-06-30")).toBeNull();
    expect(enrolmentClosedReason(programme, "2026-07-01")).toContain("last date for enrolment");
    expect(enrolmentClosedReason({ title: "X", lastEnrolmentDate: null }, "2099-01-01")).toBeNull();
  });

  it("refuses a cohort starting after it", async () => {
    await expect(
      createCohort(admin, { qualificationId, name: "Too late", startDate: "2026-12-14" }),
    ).rejects.toThrow(/last date for enrolment/);
  });
});

describe("what the page says", () => {
  it("warns of a cohort finishing after the last date for achievement", () => {
    const notices = dateNotices(
      { registrationEndDate: null, lastEnrolmentDate: null, lastAchievementDate: new Date("2027-01-15T00:00:00Z") },
      [
        { id: "a", name: "Intake 1", endDate: "2026-11-30" },
        { id: "b", name: "Intake 2", endDate: "2027-03-01" },
      ],
      "2026-12-09",
    );
    expect(notices.map((notice) => [notice.key, notice.cohortId])).toEqual([["cohortTooLate", "b"]]);
  });
});

describe("a circular that extends the programme", () => {
  it("is found, with each date it changes", async () => {
    const dates = await programmeDates(admin, qualificationId);
    const finding = dates.circulars.find((one) => one.documentId === circularId);
    expect(finding?.differences).toEqual([
      { field: "registrationStartDate", now: null, becomes: "2026-01-15" },
      { field: "registrationEndDate", now: "2023-01-15", becomes: "2029-01-15" },
      { field: "lastEnrolmentDate", now: "2024-01-15", becomes: "2030-01-15" },
      { field: "lastAchievementDate", now: "2027-01-15", becomes: "2033-01-15" },
    ]);
    expect(dates.notices.map((notice) => notice.key)).toEqual(["enrolmentClosed", "registrationEnded"]);
  });

  it("once applied, opens enrolment again and has nothing left to apply", async () => {
    expect(await applyCircular(admin, qualificationId, circularId)).toEqual({ changed: 4 });
    const cohort = await createCohort(admin, { qualificationId, name: "Intake 1", startDate: "2026-12-14" });
    expect(cohort.id).toBeTruthy();
    const after = await programmeDates(admin, qualificationId);
    expect(after.circulars.find((one) => one.documentId === circularId)?.differences).toEqual([]);
    expect(await applyCircular(admin, qualificationId, circularId)).toEqual({ changed: 0 });
  });

  it("refuses a circular that does not name the programme", async () => {
    await expect(applyCircular(admin, qualificationId, randomUUID())).rejects.toThrow(/does not name/);
  });
});
