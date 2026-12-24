/**
 * A part qualification built from its whole qualification's documents (D164,
 * D165). Roland calls it a half-qualification. Heidi, 24 December 2026:
 * "Quality Assurer does not have its own curriculum document - the KMs, PMs
 * and WMs in the part qual are stipulated on pages 7 and 8."
 *
 * Commercial Cleaner is the proof: its documents set out four parts, and two
 * of them have their own SAQA documents to compare the result with.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { and, eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { withPlatformScope, withTenant } from "@/db/client";
import { curriculumModules, exitLevelOutcomes, organisations, qualificationModules, qualifications, userRoles, users } from "@/db/schema";
import { commitPlan } from "@/lib/folder-commit";
import { answerMap, ingestUpload } from "@/lib/folder-import";
import { createQualificationFromDocuments, readQualificationSources } from "@/lib/qualification-from-document";
import { assessmentForPart, partsOffered } from "@/lib/part-qualification-parse";
import { readOfficeText } from "@/lib/office";
import { permissionsFor } from "@/lib/rbac";
import { parseCurriculumText } from "@/lib/curriculum-parse";
import type { AuthenticatedSession } from "@/lib/session";
import { eisaRules } from "@/lib/studio/build";
import { correctFromDocuments } from "@/lib/studio/check";
import { needsPartChoice, programmeKind } from "@/lib/studio/model";
import { requirementsBlock } from "@/lib/studio/requirements";
import { readProgrammeSources } from "@/lib/studio/sources";
import { studioSteps, nextStudioStep } from "@/app/studio/steps";

const file = (filename: string) => ({ filename, bytes: new Uint8Array(readFileSync(join(process.cwd(), "tests/fixtures", filename))) });
const cleaner = () => [file("118709-qualification.pdf"), file("118709-curriculum.pdf"), file("118709-assessment-spec.pdf")];
const assurer = () => [file("118768-qualification.pdf"), file("118768-curriculum.pdf"), file("118768-assessment-spec.pdf")];

describe("the Studio, given a whole qualification's documents", () => {
  it("asks which programme to build, and builds nothing until told", async () => {
    const source = await readProgrammeSources(assurer());
    expect(source.kind).toBe("full");
    expect(source.saqaId).toBe("118768");
    expect(source.parts).toEqual([expect.objectContaining({ number: 1, title: "Occupational Certificate: Quality Assurer", nqfLevel: 5, credits: 106 })]);
    expect(needsPartChoice(source)).toBe(true);
    expect(needsPartChoice({ ...source, partChoice: "whole" })).toBe(false);
    const facts = { status: "units", approvedAt: null, signedOffAt: null, builtCount: 0, working: false, ingestJobId: null, importStatus: null, qualificationId: null, id: "x", hasPlan: false, unitCount: 0 };
    expect(nextStudioStep(studioSteps({ ...facts, hasChoice: true, needsChoice: true })).key).toBe("choose");
    expect(nextStudioStep(studioSteps({ ...facts, hasChoice: true, needsChoice: false })).key).toBe("propose");
    expect(studioSteps(facts).some((s) => s.key === "choose")).toBe(false);
  });

  it("builds Quality Assurer as pages 7 and 8 set it out", async () => {
    const source = await readProgrammeSources(assurer(), { number: 1, saqaId: "118769" });
    expect(source).toMatchObject({ kind: "part", saqaId: "118769", title: "Occupational Certificate: Quality Assurer", nqfLevel: 5, totalCredits: 106, partChoice: 1, parent: { saqaId: "118768", nqfLevel: 6, credits: 270 } });
    expect(programmeKind(source)).toBe("part qualification");
    const credits = (c: string) => source.modules.filter((m) => m.component === c).reduce((a, m) => a + (m.credits ?? 0), 0);
    expect([source.modules.length, credits("knowledge"), credits("practical"), credits("workplace")]).toEqual([18, 38, 24, 44]);
    expect(source.exitLevelOutcomes.map((o) => o.criteria.length)).toEqual([4, 5]);
    expect(source.exitLevelOutcomes[0].description).toMatch(/^Coordinate the implementation of quality assurance processes/);
    // Nothing of the whole qualification's reaches what is written.
    expect(source.text.assessment).toContain("Quality functions are coordinated");
    expect(source.text.assessment).not.toContain("quality management department");
    expect(requirementsBlock(source).join("\n")).toMatch(/part qualification of .*Quality Manager[\s\S]*Assure incoming, in-process and outgoing/);
    // The Studio's own check leaves it as it is.
    const checked = correctFromDocuments(source);
    expect(checked.corrected).toEqual([]);
    expect(checked.source.modules.reduce((a, m) => a + (m.credits ?? 0), 0)).toBe(106);
  });

  it.each([[1, "118710"], [2, "118711"]])("reads Commercial Cleaner's part %i as its own SAQA document %s does", async (number, id) => {
    const derived = await readProgrammeSources(cleaner(), { number, saqaId: id });
    const own = await readProgrammeSources([file(`${id}-qualification.pdf`), ...cleaner().slice(1)]);
    expect(own.kind).toBe("part");
    expect(own.parts).toBeUndefined();
    const facts = (s: typeof own) => ({ id: s.saqaId, level: s.nqfLevel, credits: s.totalCredits, modules: s.modules.map((m) => `${m.code} ${m.credits}`), outcomes: s.exitLevelOutcomes.map((o) => `${o.number}: ${o.criteria.length}`) });
    expect(facts(derived)).toEqual(facts(own));
    expect(derived.title.toLowerCase()).toBe(own.title.toLowerCase());
    // Either way the assessment specification is the part's own section.
    expect(own.text.assessment).toBe(derived.text.assessment);
  });

  it("sets the Mock EISA at the pass mark and hours the specification states", async () => {
    // Read as 60% and three hours for everybody until 24 December 2026.
    expect(eisaRules(await readProgrammeSources(cleaner(), { number: 1, saqaId: "118710" })).passPercent).toBe(80);
    const officer = await readOfficeText("121151-assessment-spec.pdf", file("121151-assessment-spec.pdf").bytes);
    expect(eisaRules({ text: { assessment: officer } } as never).minutes).toBe(300);
  });

  it("refuses a part the documents do not set out", async () => {
    await expect(readProgrammeSources(assurer(), { number: 4, saqaId: "111111" })).rejects.toThrow(/not set out/);
  });

  it("leaves a document without parts alone", async () => {
    const text = await readOfficeText("121151-assessment-spec.pdf", file("121151-assessment-spec.pdf").bytes);
    expect(partsOffered("", text)).toEqual([]);
    expect(assessmentForPart(text, 1)).toBe(text);
  });
});

describe("lines a published curriculum prints badly", () => {
  // Both stopped the qualification from being created at all, found 24 December 2026.
  it("leaves out a code with nothing after it, and says so", async () => {
    const text = await readOfficeText("118768-curriculum.pdf", file("118768-curriculum.pdf").bytes);
    const parsed = parseCurriculumText(text);
    const lines = parsed.modules.flatMap((m) => m.topics.flatMap((t) => [...t.elements, ...t.criteria]));
    expect(lines.every((l) => l.description.trim())).toBe(true);
    expect(parsed.notes.join(" ")).toContain("prints KT1206 with nothing after it");
  });

  it("ends a criterion at its weight when the next list has run on into it", () => {
    const after = "Whiteboards or Flip Charts: physical tools for visualising project concepts. ".repeat(15);
    const text = ["KM-01: Project scope, NQF Level 6, Credits 8", "KM-01-KT01: Engagement (100%)", "KT0101 Stakeholders", "Internal Assessment Criteria and Weight", `IAC0101 Discuss the concepts that underpin stakeholder engagement ${"in every project ".repeat(3)}10% ${after}`].join("\n");
    const criteria = parseCurriculumText(text).modules.flatMap((m) => m.topics.flatMap((t) => t.criteria));
    expect(criteria).toHaveLength(1);
    expect(criteria[0].description).not.toMatch(/Whiteboards|10%/);
  });
});

describe("the LMS, given the same documents and the part wanted", () => {
  let organisationId: string;
  let admin: AuthenticatedSession;

  beforeAll(async () => {
    const made = await withPlatformScope("part from parent fixture", async (tx) => {
      const slug = `part-parent-${Date.now()}`;
      const [org] = await tx.insert(organisations).values({ slug, legalName: slug, displayName: slug, status: "active" }).returning({ id: organisations.id });
      const [person] = await tx.insert(users).values({ organisationId: org.id, email: `a@${slug}.test`, firstName: "P", lastName: "Q", status: "active" }).returning({ id: users.id });
      await tx.insert(userRoles).values({ organisationId: org.id, userId: person.id, role: "tenant_admin" });
      return { org: org.id, user: person.id };
    });
    organisationId = made.org;
    admin = { sessionId: "00000000-0000-0000-0000-000000000000", userId: made.user, organisationId, email: "", firstName: "P", lastName: "Q", roles: ["tenant_admin"], permissions: permissionsFor({ roles: ["tenant_admin"] }), mustChangePassword: false, aiOn: false };
  });
  afterAll(() => withPlatformScope("part from parent teardown", (tx) => tx.delete(organisations).where(eq(organisations.id, organisationId))));

  const documents = (number: number, saqaId: string, title: string) => {
    const [qualification, curriculum, assessmentSpecification] = cleaner();
    return { qualification, curriculum, assessmentSpecification, part: { number, saqaId, title } };
  };

  it("adds the whole qualification first, then each part linked to it with its own modules", async () => {
    const one = documents(1, "118710", "Occupational Certificate: Commercial Kitchenette Cleaner");
    const reading = await readQualificationSources(admin, one);
    expect(reading.details).toMatchObject({ kind: "part", saqaId: "118710", totalCredits: 47 });
    expect(reading.notes.join(" ")).toContain("added first, in draft");

    const first = await createQualificationFromDocuments(admin, one, { title: one.part.title, saqaId: "118710", nqfLevel: 1, totalCredits: 47, curriculumCode: reading.details.curriculumCode ?? undefined });
    const two = documents(2, "118711", "Occupational Certificate: Commercial Ablution Cleaner");
    const second = await createQualificationFromDocuments(admin, two, { title: two.part.title, saqaId: "118711", nqfLevel: 1, totalCredits: 46, curriculumCode: reading.details.curriculumCode ?? undefined });

    const rows = await withTenant(organisationId, (tx) => tx.select().from(qualifications));
    const whole = rows.filter((r) => r.kind === "full");
    expect(whole.map((r) => r.saqaId)).toEqual(["118709"]);
    const parts = rows.filter((r) => inIds(r.id, [first.qualificationId, second.qualificationId]));
    expect(parts.map((r) => [r.kind, r.parentQualificationId])).toEqual([["part", whole[0].id], ["part", whole[0].id]]);

    const taken = await withTenant(organisationId, (tx) =>
      tx.select({ code: curriculumModules.code }).from(qualificationModules).innerJoin(curriculumModules, eq(curriculumModules.id, qualificationModules.curriculumModuleId)).where(and(eq(qualificationModules.qualificationId, first.qualificationId), inArray(curriculumModules.qualificationId, [whole[0].id]))),
    );
    expect(taken.map((t) => t.code.replace("-", "")).sort()).toEqual(["KM01", "KM04", "KM05", "PM01", "PM03", "PM07", "WM01", "WM03", "WM07"]);
  }, 60_000);

  it("refuses a part whose SAQA ID is already held", async () => {
    const again = documents(1, "118710", "Occupational Certificate: Commercial Kitchenette Cleaner");
    await expect(createQualificationFromDocuments(admin, again, { title: again.part.title, saqaId: "118710" })).rejects.toThrow(/already/);
  }, 60_000);
});

// The Studio's transfer: everything it built, with the regulator's documents,
// through the same upload a person would make.
describe("the Studio's transfer of a part", () => {
  let organisationId: string;
  let admin: AuthenticatedSession;
  beforeAll(async () => {
    const made = await withPlatformScope("part transfer fixture", async (tx) => {
      const slug = `part-transfer-${Date.now()}`;
      const [org] = await tx.insert(organisations).values({ slug, legalName: slug, displayName: slug, status: "active" }).returning({ id: organisations.id });
      const [person] = await tx.insert(users).values({ organisationId: org.id, email: `t@${slug}.test`, firstName: "P", lastName: "T", status: "active" }).returning({ id: users.id });
      await tx.insert(userRoles).values({ organisationId: org.id, userId: person.id, role: "tenant_admin" });
      return { org: org.id, user: person.id };
    });
    organisationId = made.org;
    admin = { sessionId: "00000000-0000-0000-0000-000000000000", userId: made.user, organisationId, email: "", firstName: "P", lastName: "T", roles: ["tenant_admin"], permissions: permissionsFor({ roles: ["tenant_admin"] }), mustChangePassword: false, aiOn: false };
  });
  afterAll(() => withPlatformScope("part transfer teardown", (tx) => tx.delete(organisations).where(eq(organisations.id, organisationId))));

  it("arrives as Quality Assurer, a part of Quality Manager, and not as Quality Manager", async () => {
    const files = assurer().map((f) => ({ path: `Programme Documents/${f.filename}`, bytes: f.bytes }));
    const part = { number: 1, saqaId: "118769", title: "Occupational Certificate: Quality Assurer" };
    const job = await ingestUpload(admin, files, "qualification", "CF 118769 Quality Assurer", { part });
    await answerMap(admin, job.id, "all");
    const report = await commitPlan(admin, { jobId: job.id });
    expect(report.refused).toEqual([]);

    const rows = await withTenant(organisationId, (tx) => tx.select().from(qualifications));
    const whole = rows.find((r) => r.kind === "full")!;
    const mine = rows.find((r) => r.kind === "part")!;
    expect(rows).toHaveLength(2);
    expect([whole.saqaId, whole.totalCredits, whole.nqfLevel]).toEqual(["118768", 270, 6]);
    expect([mine.saqaId, mine.title, mine.totalCredits, mine.nqfLevel, mine.parentQualificationId]).toEqual(["118769", part.title, 106, 5, whole.id]);
    const taken = await withTenant(organisationId, (tx) => tx.select({ id: qualificationModules.id }).from(qualificationModules).where(eq(qualificationModules.qualificationId, mine.id)));
    expect(taken).toHaveLength(18);
    const outcomes = await withTenant(organisationId, (tx) => tx.select({ q: exitLevelOutcomes.qualificationId }).from(exitLevelOutcomes));
    expect([outcomes.filter((o) => o.q === mine.id).length, outcomes.filter((o) => o.q === whole.id).length]).toEqual([2, 8]);
  }, 90_000);
});

const inIds = (id: string, ids: string[]) => ids.includes(id);
