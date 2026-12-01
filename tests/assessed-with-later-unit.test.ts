/**
 * A unit the alignment assesses with a later unit's papers does not hold the
 * programme back as "without assessments" (job sheet D65, 1 December 2026).
 *
 * The RPL Advisor (SP-260508) could not go live: its alignment lists
 * Workbook 2 and Summative 2 for SU3 and SU4, both filed with SU4 and begun
 * in SU3 (D57), and the check said SU3 had none. Tested with its real
 * alignment document.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { withPlatformScope } from "@/db/client";
import {
  assessments,
  courses,
  curriculumModules,
  organisations,
  programmeDocuments,
  qualifications,
  studyUnitModules,
  studyUnits,
  userRoles,
  users,
} from "@/db/schema";
import { readDocxText } from "@/lib/office";
import { verificationOf } from "@/lib/qualification-build";
import { permissionsFor, type Role } from "@/lib/rbac";
import type { AuthenticatedSession } from "@/lib/session";

let organisationId: string;
let qualificationId: string;
let adminId: string;
const ids: Record<string, string> = {};
const admin = (): AuthenticatedSession => ({
  sessionId: "0",
  userId: adminId,
  organisationId,
  email: "admin@later.test",
  firstName: "Admin",
  lastName: "Test",
  roles: ["tenant_admin"] as Role[],
  permissions: permissionsFor({ roles: ["tenant_admin"] }),
  mustChangePassword: false,
  aiOn: false,
});

beforeAll(async () => {
  await withPlatformScope("assessed with a later unit fixture: the RPL Advisor's SU3 and SU4", async (tx) => {
    const [org] = await tx.insert(organisations).values({ slug: `later-${Date.now()}`, legalName: "Later Ltd", displayName: "Later", status: "active" }).returning({ id: organisations.id });
    organisationId = org.id;
    const [user] = await tx.insert(users).values({ organisationId, email: "admin@later.test", firstName: "Admin", lastName: "Test", status: "active" }).returning({ id: users.id });
    adminId = user.id;
    await tx.insert(userRoles).values({ organisationId, userId: user.id, role: "tenant_admin" });
    const [qualification] = await tx.insert(qualifications).values({ organisationId, title: "RPL Advisor", curriculumCode: "900537-000-00-00", saqaId: "SP-260508" }).returning({ id: qualifications.id });
    qualificationId = qualification.id;
    for (const [index, code] of ["SU3", "SU4"].entries()) {
      const [unit] = await tx.insert(studyUnits).values({ organisationId, qualificationId, code, title: code, sortOrder: index }).returning({ id: studyUnits.id });
      const [course] = await tx.insert(courses).values({ organisationId, title: code, studyUnitId: unit.id }).returning({ id: courses.id });
      const [module] = await tx
        .insert(curriculumModules)
        .values({ organisationId, qualificationId, component: "knowledge", code: `KM-0${index + 2}`, title: `Module for ${code}` })
        .returning({ id: curriculumModules.id });
      await tx.insert(studyUnitModules).values({ organisationId, studyUnitId: unit.id, curriculumModuleId: module.id });
      ids[code] = unit.id;
      ids[`${code}-course`] = course.id;
    }
    // Both papers filed with SU4, as the RPL Advisor's are on live.
    await tx.insert(assessments).values([
      { organisationId, courseId: ids["SU4-course"], title: "Formative Workbook 2 Part2 Operational Lifecycle", purpose: "formative", status: "draft" },
      { organisationId, courseId: ids["SU4-course"], title: "Summative Assessment 2 Implementation Evidence Execution", purpose: "summative", status: "draft" },
    ]);
  });
});

afterAll(async () => {
  await withPlatformScope("assessed with a later unit teardown", async (tx) => {
    await tx.delete(organisations).where(eq(organisations.id, organisationId));
  });
});

const su3 = async () => (await verificationOf(admin(), qualificationId)).units.find((unit) => unit.code === "SU3")!;

describe("a unit assessed with a later unit's papers", () => {
  it("is held back as having none while nothing says otherwise", async () => {
    expect((await su3()).blocking.map((one) => one.key)).toContain(`no-papers:${ids.SU3}`);
  });

  it("is not held back once the alignment lists those papers for it, and says what it is assessed with", async () => {
    const text = readDocxText(new Uint8Array(readFileSync(join(__dirname, "fixtures", "SP260508-alignment-2.docx"))));
    await withPlatformScope("assessed with a later unit: file the RPL Advisor's real alignment", (tx) =>
      tx.insert(programmeDocuments).values({
        organisationId,
        qualificationId,
        kind: "alignment_matrix",
        title: "Rollout Schedule & Module Alignment - RPL Advisor (SP-260508)",
        filename: "Rollout Schedule & Module Alignment - RPL Advisor (SP-260508).docx",
        storageKey: "test/alignment.docx",
        mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        sizeBytes: 1,
        sha256: `alignment-${Date.now()}`,
        extractedText: text,
      }),
    );
    const unit = await su3();
    expect(unit.blocking.map((one) => one.key)).not.toContain(`no-papers:${ids.SU3}`);
    expect(unit.assessedWith.map((one) => one.title)).toEqual([
      "Formative Workbook 2 Part2 Operational Lifecycle",
      "Summative Assessment 2 Implementation Evidence Execution",
    ]);
  });
});
