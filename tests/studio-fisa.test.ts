/**
 * D144 (18 December 2026): the studio builds a skills programme, a part
 * qualification and a full one, each from its own regulator documents. A
 * skills programme ends in a FISA, in the order of Heidi's SDF examples.
 * Tested against the real published documents in tests/fixtures.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import JSZip from "jszip";
import { beforeAll, describe, expect, it } from "vitest";
import { readProgrammeSources } from "@/lib/studio/sources";
import { fisaRules } from "@/lib/studio/fisa";
import { buildSchedule, documentPlan, names } from "@/lib/studio/plan";
import { summativeRules, SUMMATIVE } from "@/lib/studio/prompts";
import { fisaPracticalGaps, fisaWrittenGaps } from "@/lib/studio/build";
import { renderFisaPractical, renderFisaWritten } from "@/lib/studio/render-fisa";
import { programmeId } from "@/lib/studio/model";
import type { FisaPracticalContent, FisaWrittenContent, ProgrammeSource, StudyUnitPlan } from "@/lib/studio/model";
import type { Look } from "@/lib/studio/ooxml";
import { classifyDocument } from "@/lib/folder-plan";
import { place } from "@/lib/programme-filing";

const fixture = (name: string) => ({ filename: name, bytes: new Uint8Array(readFileSync(join(process.cwd(), "tests/fixtures", name))) });
const LOOK: Look = { providerName: "Example Provider", primary: "#0A2B65", accent: "#CB876E", soft: "#FBF3F2", headingFont: "Montserrat", bodyFont: "Open Sans" };

let sp220320: ProgrammeSource;
let sp260508: ProgrammeSource;
let part: ProgrammeSource;

beforeAll(async () => {
  sp220320 = await readProgrammeSources([fixture("sp220320-skills-programme.pdf"), fixture("sp220320-curriculum.pdf")]);
  sp260508 = await readProgrammeSources([fixture("SP260508-programme.pdf"), fixture("SP260508-curriculum.pdf")]);
  part = await readProgrammeSources([fixture("118710-qualification.pdf"), fixture("118709-curriculum.pdf"), fixture("121151-assessment-spec.pdf")]);
}, 180_000);

describe("reading a skills programme", () => {
  it("reads the Skills Programme Document as the programme, with its ELOs and only its own modules", () => {
    expect(sp220320.kind).toBe("skills_programme");
    expect(sp220320.saqaId).toMatch(/^SP-?220320$/);
    expect(sp220320.exitLevelOutcomes.length).toBeGreaterThan(0);
    expect(sp220320.modules.map((m) => m.code)).toEqual(["KM-05", "PM-06", "WM-06"]);
    expect(programmeId(sp220320)).not.toContain("SAQA ID");
    expect(sp260508.kind).toBe("skills_programme");
    expect(sp260508.exitLevelOutcomes).toHaveLength(2);
  });

  it("takes the FISA's time, marks and pass mark from the document", () => {
    const a = fisaRules(sp220320);
    expect(a.written).toEqual({ minutes: 240, marks: 100, passPercent: 60 });
    expect(a.practical).toBeNull();
    const b = fisaRules(sp260508);
    expect(b.written).toEqual({ minutes: 180, marks: 100, passPercent: 75 });
    expect(b.practical).toEqual({ minutes: 180 });
  });

  it("gives its summatives the document's pass mark; a qualification keeps the usual one", () => {
    expect(summativeRules(sp220320, fisaRules(sp220320)).passPercent).toBe(60);
    expect(summativeRules(part, null)).toEqual(SUMMATIVE);
  });
});

describe("reading a part qualification", () => {
  it("keeps only the modules the part's own document lists", () => {
    expect(part.kind).toBe("part");
    expect(part.modules.length).toBe(9);
    expect(part.modules.reduce((a, m) => a + (m.credits ?? 0), 0)).toBe(47);
  });
});

const plan = (s: ProgrammeSource): StudyUnitPlan => ({
  externalAssessment: "FISA",
  qualityPartner: "QCTO",
  studyUnits: [{ number: 1, title: "All", outcomes: s.exitLevelOutcomes.map((e) => e.number), primary: s.modules.map((m) => m.code), supporting: [], external: "FISA: written", rationale: "" }],
});

describe("the roll-out schedule of a skills programme", () => {
  it("ends in the FISA, not a Mock EISA", () => {
    const p = plan(sp260508);
    const docs = documentPlan(sp260508, p);
    const schedule = buildSchedule(
      sp260508,
      p,
      docs,
      { induction: "2027-01-09", inductionStart: "09:00", inductionEnd: "12:00", firstLecture: "2027-01-12", weekday: 2, perMonth: 4, lectureStart: "18:00", lectureEnd: "20:00", summativeEnd: "21:00", moderationDays: 21, eisaPreparation: 2, holidays: [] },
      { practical: true },
    );
    expect(schedule.rows.some((r) => r.kind === "mock_eisa")).toBe(false);
    expect(schedule.rows.find((r) => r.kind === "fisa")?.content).toMatch(/Part 2 \(practical\)/);
  });
});

const written = (s: ProgrammeSource): FisaWrittenContent => {
  const criteria = s.exitLevelOutcomes.flatMap((e) => e.criteria.map((_, i) => `ELO ${e.number} AAC ${i + 1}`));
  const each = Math.floor(100 / criteria.length);
  const marks = criteria.map((_, i) => (i === 0 ? 100 - each * (criteria.length - 1) : each));
  return {
    scenario: { title: "A training provider", paragraphs: ["A provider plans its next intake."] },
    sections: [
      {
        title: "Section A",
        minutes: 120,
        questions: [
          {
            title: "Planning",
            parts: criteria.map((c, i) => ({ prompt: `Explain point ${i + 1}.`, marks: marks[i], basis: `Assessment Criterion: ${c}`, criteria: [c], compulsory: i === 0, answer: "The answer.", markPoints: [{ point: "The point.", marks: marks[i] }] })),
          },
        ],
      },
    ],
  };
};

describe("the written FISA", () => {
  it("is checked against the document: total marks, time, mark points and every criterion", () => {
    const rules = fisaRules(sp220320);
    expect(fisaWrittenGaps(sp220320, rules, written(sp220320))).toEqual([]);
    const short = written(sp220320);
    short.sections[0].questions[0].parts.pop();
    const gaps = fisaWrittenGaps(sp220320, rules, short);
    expect(gaps.some((g) => /must total exactly 100/.test(g))).toBe(true);
    expect(gaps.some((g) => /is not tested by any part/.test(g))).toBe(true);
  });

  it("is written in Heidi's order, with the score grid, rules, declaration and the assessor guide's table", async () => {
    const out = await renderFisaWritten({ source: sp220320, plan: plan(sp220320), look: LOOK, qualityPartner: "QCTO", year: 2026 }, 1, fisaRules(sp220320), written(sp220320));
    const text = async (bytes: Uint8Array) => (await (await JSZip.loadAsync(bytes)).file("word/document.xml")!.async("string")).replace(/<[^>]+>/g, "");
    const script = await text(out.script);
    for (const s of ["Candidate Details", "Competent / Not Yet Competent", "Moderator Score", "General FISA Rules", "Good luck.", "The Scenario", "1.1 Explain point 1."]) expect(script).toContain(s);
    expect(script.indexOf("Candidate Details")).toBeLessThan(script.indexOf("General FISA Rules"));
    expect(script).toContain("60%");
    expect(script).not.toContain("SAQA ID");
    const guide = await text(out.guide);
    for (const s of ["Mark Allocation", "Criteria Met", "Competent (C)", "Internal moderator"]) expect(guide).toContain(s);
  });
});

describe("the practical FISA", () => {
  const practical = (s: ProgrammeSource): FisaPracticalContent => ({
    title: "Simulated workplace task",
    scenario: { title: "A provider", paragraphs: ["A scenario."] },
    brief: ["Do the tasks."],
    tasks: s.exitLevelOutcomes.concat(s.exitLevelOutcomes).slice(0, 2).map((e, i) => ({ title: `Task ${i + 1}`, instructions: "Do it.", deliverables: ["A plan"], criteria: [`ELO ${e.number} AAC 1`], compulsory: i === 0, expected: "A sound plan.", competent: "Complete and correct.", notYetCompetent: "Incomplete." })),
    appendix: { title: "Draft plan with errors", paragraphs: ["The draft."], table: { header: ["Item", "Value"], rows: [["Cost", "R0"]] } },
    questions: (["why", "what_if", "when_result", "how", "embedded"] as const).map((category) => ({ category, question: "Why?", modelAnswer: "Because." })),
  });

  it("needs every kind of probing question and every ELO", () => {
    expect(fisaPracticalGaps(sp260508, practical(sp260508))).toEqual([]);
    const missing = practical(sp260508);
    missing.questions.pop();
    expect(fisaPracticalGaps(sp260508, missing)).toHaveLength(1);
  });

  it("gives the assessor the rubric, the record of questions and the final decision", async () => {
    const out = await renderFisaPractical({ source: sp260508, plan: plan(sp260508), look: LOOK, qualityPartner: "QCTO", year: 2026 }, 2, fisaRules(sp260508), practical(sp260508));
    const guide = (await (await JSZip.loadAsync(out.guide)).file("word/document.xml")!.async("string")).replace(/<[^>]+>/g, "");
    for (const s of ["Probing Questions", "Marking Rubric", "Record of Questions Asked", "Compulsory Sections", "FINAL RESULT", "Appendix A"]) expect(guide).toContain(s);
    expect(guide).toContain("Version 1");
  });
});

describe("the LMS files what the studio names", () => {
  it("keeps the FISA's assessor guide from learners and shows both on the programme", () => {
    const kind = (path: string) => classifyDocument(path, path.split("/").pop()!, 1000).kind;
    const n = { provider: "CF", programme: "SP-220320" };
    expect(kind(`${names.fisa(n, 1, 1)}.docx`)).toBe("summative_assessment");
    expect(kind(`${names.fisa(n, 1, 1, true)}.docx`)).toBe("summative_memorandum");
    expect(kind(`${names.fisa(n, 2, 2, true)}.docx`)).toBe("summative_memorandum");
    const guide = place({ id: "x", path: `${names.fisa(n, 2, 2, true)}.docx` });
    expect(guide).toMatchObject({ top: "Programme documents", guide: true, label: "FISA Version 2, Part 2 (practical): assessor guide" });
  });
});
