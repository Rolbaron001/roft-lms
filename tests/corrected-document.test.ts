/**
 * A corrected version of one document, taken in without reloading the whole
 * programme (job sheet D67, 1 December 2026). With 121151's real SU1 Workbook
 * 2 and its assessor guide: built, then corrected under another name, then
 * built again, which must read the corrected paper in place of the earlier
 * one rather than beside it.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, isNotNull } from "drizzle-orm";
import { strToU8, unzipSync, zipSync } from "fflate";
import { withPlatformScope, withTenant } from "@/db/client";
import { assessmentPapers, assessments, captureJobs, organisations, programmeDocuments, studyUnitModules, studyUnits, userRoles, users } from "@/db/schema";
import { addAssessmentCriterion, addCurriculumModule, createQualification } from "@/lib/authoring";
import { addTopic } from "@/lib/curriculum-editor";
import { capturableDocuments } from "@/lib/capture-from-documents";
import { uploadCorrectedVersion } from "@/lib/document-correction";
import { uploadProgrammeDocument } from "@/lib/programme-documents";
import { buildQualification } from "@/lib/qualification-build";
import { permissionsFor, type Role } from "@/lib/rbac";
import type { AuthenticatedSession } from "@/lib/session";

let organisationId: string;
let admin: AuthenticatedSession;
let qualificationId: string;
let workbookId: string;
let guideId: string;

const fixture = (name: string) => new Uint8Array(readFileSync(join(process.cwd(), "tests/fixtures", name)));

function wordFile(text: string): Uint8Array {
  const paragraphs = text
    .split(/\n/)
    .map((line) => `<w:p><w:r><w:t>${line}</w:t></w:r></w:p>`)
    .join("");
  return zipSync({
    "[Content_Types].xml": strToU8("<Types/>"),
    "word/document.xml": strToU8(`<?xml version="1.0"?><w:document><w:body>${paragraphs}</w:body></w:document>`),
  });
}

/** The same Word file with one line added at the end: a correction. */
function corrected(bytes: Uint8Array): Uint8Array {
  const files = unzipSync(bytes);
  const xml = new TextDecoder().decode(files["word/document.xml"]);
  files["word/document.xml"] = strToU8(xml.replace("</w:body>", "<w:p><w:r><w:t>Corrected on 1 December 2026.</w:t></w:r></w:p></w:body>"));
  return zipSync(files);
}

beforeAll(async () => {
  const slug = `corrected-${Date.now()}`;
  const made = await withPlatformScope("corrected document fixture", async (tx) => {
    const [organisation] = await tx
      .insert(organisations)
      .values({ slug, legalName: `${slug} Ltd`, displayName: "Corrected Provider", status: "active" })
      .returning({ id: organisations.id });
    const [person] = await tx
      .insert(users)
      .values({ organisationId: organisation.id, email: `admin@${slug}.test`, firstName: "Cor", lastName: "Rected", status: "active" })
      .returning({ id: users.id });
    await tx.insert(userRoles).values({ organisationId: organisation.id, userId: person.id, role: "tenant_admin" });
    return { orgId: organisation.id, userId: person.id };
  });
  organisationId = made.orgId;
  admin = {
    sessionId: "00000000-0000-0000-0000-000000000000",
    userId: made.userId,
    organisationId,
    email: "admin@corrected.test",
    firstName: "Cor",
    lastName: "Rected",
    roles: ["tenant_admin"] as Role[],
    permissions: permissionsFor({ roles: ["tenant_admin"] as Role[] }),
    mustChangePassword: false,
    aiOn: false,
  };

  qualificationId = (await createQualification(admin, { title: "HRM Officer" })).id;
  const km = await addCurriculumModule(admin, { qualificationId, component: "knowledge", code: "242303-001-00-KM-01", title: "Organisational architecture" });
  let n = 0;
  for (const [topic, count] of [["KM0101", 2], ["KM0102", 2], ["KM0103", 6], ["KM0104", 3]] as const) {
    const created = await addTopic(admin, { curriculumModuleId: km.id, code: topic, title: topic });
    for (let i = 0; i < count; i++) {
      n += 1;
      const code = `242303-001-00-KM-01-IAC${n}`;
      await addAssessmentCriterion(admin, { curriculumModuleId: km.id, topicId: created.id, code, description: code });
    }
  }
  // The base documents first: material is refused until they are filed.
  for (const kind of ["qualification_document", "curriculum_document", "assessment_specification"]) {
    await uploadProgrammeDocument(admin, { kind: kind as never, title: kind, qualificationId }, { filename: `${kind}.docx`, bytes: wordFile(`The ${kind}.`) });
  }
  const [unit] = await withTenant(organisationId, (tx) =>
    tx.insert(studyUnits).values({ organisationId, qualificationId, code: "SU1", title: "Organisational Architecture" }).returning({ id: studyUnits.id }),
  );
  await withTenant(organisationId, (tx) => tx.insert(studyUnitModules).values({ organisationId, studyUnitId: unit.id, curriculumModuleId: km.id }));

  const file = (filename: string, kind: string, bytes: Uint8Array) =>
    uploadProgrammeDocument(admin, { kind: kind as never, title: filename.replace(/\.docx$/, ""), studyUnitId: unit.id }, { filename, bytes });
  workbookId = (await file("CA 121151 SU1 WB2.docx", "workbook", fixture("121151-su1-wb2.docx"))).id;
  guideId = (await file("CA 121151 SU1 WB2 AG.docx", "workbook_memorandum", fixture("121151-su1-wb2-ag.docx"))).id;
  await buildQualification(admin, qualificationId);
}, 300_000);

afterAll(async () => {
  await withPlatformScope("corrected document teardown", (tx) => tx.delete(organisations).where(eq(organisations.id, organisationId)));
});

/** The workbook's papers, and which file each was read from. */
async function papers() {
  return withTenant(organisationId, async (tx) => {
    const rows = await tx
      .select({ paperId: assessmentPapers.id, code: assessmentPapers.code, assessmentId: assessments.id, sha: captureJobs.paperSha256 })
      .from(assessmentPapers)
      .innerJoin(assessments, eq(assessments.id, assessmentPapers.assessmentId))
      .innerJoin(captureJobs, and(eq(captureJobs.paperId, assessmentPapers.id), isNotNull(captureJobs.committedAt)))
      .where(eq(assessments.title, "CA 121151 SU1 WB2"));
    return rows;
  });
}

const shaOf = async (id: string) =>
  (await withTenant(organisationId, (tx) => tx.select({ sha: programmeDocuments.sha256 }).from(programmeDocuments).where(eq(programmeDocuments.id, id))))[0].sha;

describe("a corrected version of a workbook", () => {
  let correctedId: string;
  let before: Awaited<ReturnType<typeof papers>>;

  it("is filed in place of the earlier one, in the same unit, keeping its guide, whatever it is called", async () => {
    before = await papers();
    expect(before).toHaveLength(1);
    const result = await uploadCorrectedVersion(admin, workbookId, { filename: "Workbook 2 corrected.docx", bytes: corrected(fixture("121151-su1-wb2.docx")) });
    expect(result.unchanged).toBe(false);
    correctedId = result.id;
    const [row] = await withTenant(organisationId, (tx) => tx.select().from(programmeDocuments).where(eq(programmeDocuments.id, correctedId)));
    const [earlier] = await withTenant(organisationId, (tx) => tx.select().from(programmeDocuments).where(eq(programmeDocuments.id, workbookId)));
    expect(row.supersedesId).toBe(workbookId);
    expect([row.kind, row.studyUnitId]).toEqual([earlier.kind, earlier.studyUnitId]);
  });

  it("leaves the earlier version out of what the build reads", async () => {
    const listed = await capturableDocuments(admin, qualificationId);
    expect(listed.map((one) => one.documentId)).toEqual([correctedId]);
    expect(listed[0].replaces).toBe(workbookId);
    expect(listed[0].guide?.documentId).toBe(guideId);
  });

  it("is read in place of the earlier paper when the programme is built again, keeping its place and code", async () => {
    const report = await buildQualification(admin, qualificationId);
    expect(report.toCheck.map((one) => one.what)).toContain("Workbook 2 corrected.docx was read in place of its earlier version.");
    const after = await papers();
    expect(after).toHaveLength(1);
    expect(after[0].assessmentId).toBe(before[0].assessmentId);
    expect(after[0].code).toBe(before[0].code);
    expect(after[0].sha).toBe(await shaOf(correctedId));
  });

  it("refuses a second correction of the version already replaced", async () => {
    await expect(uploadCorrectedVersion(admin, workbookId, { filename: "again.docx", bytes: corrected(corrected(fixture("121151-su1-wb2.docx"))) })).rejects.toThrow(
      /later version of this document/,
    );
  });
});
