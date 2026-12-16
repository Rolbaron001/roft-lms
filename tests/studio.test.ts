/**
 * The programme studio (job sheet D133), tested against the real 118706
 * Marketing Coordinator documents: what the rules build without a model must
 * match what the instructional designer built by hand, and every document must
 * be one the platform can read back.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import JSZip from "jszip";
import { beforeAll, describe, expect, it } from "vitest";
import { readProgrammeSources } from "@/lib/studio/sources";
import { buildSchedule, checkStudyUnits, documentPlan, lectureDates, names } from "@/lib/studio/plan";
import { tidy } from "@/lib/studio/tidy";
import { writeDocx, p, grid, type Look } from "@/lib/studio/ooxml";
import { renderWorkbook, renderSummative } from "@/lib/studio/render";
import type { ProgrammeSource, StudyUnitPlan, WorkbookContent, SummativeContent } from "@/lib/studio/model";
import { holidayDates } from "@/lib/public-holidays";
import { navigationCatalogue } from "@/lib/navigation";
import { classifyDocument } from "@/lib/folder-plan";

const fixture = (name: string) => ({ filename: name, bytes: new Uint8Array(readFileSync(join(process.cwd(), "tests/fixtures", name))) });

/** The instructional designer's own study units for 118706 (her alignment document, December 2026). */
const HEIDI: StudyUnitPlan = {
  externalAssessment: "Portfolio of Evidence and a written exam.",
  qualityPartner: "Services SETA",
  studyUnits: [
    { number: 1, title: "Business marketing skills, governance and campaign planning", outcomes: ["1"], primary: ["KM-01", "KM-02", "KM-03", "KM-07"], supporting: [], external: "EISA: Written exam", rationale: "" },
    { number: 2, title: "Marketing business tools, models and digital platforms", outcomes: ["2"], primary: ["KM-04", "KM-08"], supporting: [], external: "EISA: Written exam", rationale: "" },
    { number: 3, title: "Marketing financial administration", outcomes: ["3"], primary: ["KM-05", "PM-05", "WM-05"], supporting: [], external: "EISA: PoE and written exam", rationale: "" },
    { number: 4, title: "Communication strategy implementation", outcomes: ["4"], primary: ["PM-02", "WM-02"], supporting: [], external: "EISA: PoE and written exam", rationale: "" },
    { number: 5, title: "Product and service coordination", outcomes: ["5"], primary: ["PM-01", "WM-01"], supporting: [], external: "EISA: PoE and written exam", rationale: "" },
    { number: 6, title: "CRM and cross-functional activation", outcomes: ["6"], primary: ["KM-06", "PM-04", "PM-03", "WM-04", "WM-03"], supporting: [], external: "EISA: PoE and written exam", rationale: "" },
  ],
};

const LOOK: Look = { providerName: "Example Provider", primary: "#0A2B65", accent: "#CB876E", soft: "#FBF3F2", headingFont: "Montserrat", bodyFont: "Open Sans" };

let source: ProgrammeSource;

beforeAll(async () => {
  source = await readProgrammeSources([fixture("118706-curriculum.pdf"), fixture("118706-qualification.pdf"), fixture("118706-eisa.pdf")]);
}, 120_000);

describe("reading the three documents", () => {
  it("finds the qualification, its 18 modules and six exit level outcomes", () => {
    expect(source.saqaId).toBe("118706");
    expect(source.title).toBe("Occupational Certificate: Marketing Coordinator");
    expect(source.modules.map((m) => m.code)).toEqual([
      "KM-01", "KM-02", "KM-03", "KM-04", "KM-05", "KM-06", "KM-07", "KM-08",
      "PM-01", "PM-02", "PM-03", "PM-04", "PM-05",
      "WM-01", "WM-02", "WM-03", "WM-04", "WM-05",
    ]);
    expect(source.exitLevelOutcomes).toHaveLength(6);
  });

  it("mends titles the PDF runs together or cuts at a line break", () => {
    const pm01 = source.modules.find((m) => m.code === "PM-01")!;
    expect(pm01.title).not.toMatch(/\d{6}-\d{3}|PM-02/);
    expect(pm01.title.toLowerCase()).toContain("target market");
    const ps01 = pm01.topics[0];
    expect(ps01.title).not.toMatch(/\band$/);
  });
});

describe("the document plan", () => {
  it("accepts the designer's study units and refuses a module counted twice", () => {
    expect(checkStudyUnits(source, HEIDI)).toEqual([]);
    const twice = { ...HEIDI, studyUnits: HEIDI.studyUnits.map((u) => (u.number === 2 ? { ...u, primary: [...u.primary, "KM-01"] } : u)) };
    expect(checkStudyUnits(source, twice).join(" ")).toContain("KM-01");
  });

  it("gives the 22 workbooks of the designer's own roll-out schedule", () => {
    const docs = documentPlan(source, HEIDI);
    expect(docs.workbooks.map((w) => `WB${w.number} ${w.module}${w.parts > 1 ? ` ${w.part}` : ""}`)).toEqual([
      "WB1 KM-01", "WB2 KM-02", "WB3 KM-03", "WB4 KM-07",
      "WB5 KM-04 1", "WB6 KM-04 2", "WB7 KM-08",
      "WB8 KM-05", "WB9 PM-05 1", "WB10 PM-05 2",
      "WB11 PM-02 1", "WB12 PM-02 2", "WB13 PM-02 3",
      "WB14 PM-01 1", "WB15 PM-01 2", "WB16 PM-01 3",
      "WB17 KM-06", "WB18 PM-04 1", "WB19 PM-04 2", "WB20 PM-03 1", "WB21 PM-03 2", "WB22 PM-03 3",
    ]);
    expect(docs.summatives).toHaveLength(6);
    expect(names.workbook({ provider: "CF", programme: "118706" }, docs.workbooks[4], true)).toBe("CF 118706 SU2 WB5 AG");
    expect(names.summative({ provider: "CF", programme: "118706" }, 1, 2)).toBe("CF 118706 SU1 SA1 V2");
  });
});

describe("the roll-out schedule", () => {
  const rules = {
    induction: "2027-01-13", inductionStart: "18:30", inductionEnd: "19:30", firstLecture: "2027-01-20", weekday: 3, perMonth: 3,
    lectureStart: "18:30", lectureEnd: "20:30", summativeEnd: "21:30", moderationDays: 21, eisaPreparation: 3, holidays: holidayDates("ZA", 2027, 2029),
  };

  it("lectures on the first three Wednesdays, never on a public holiday", () => {
    const gen = lectureDates(rules);
    const dates = Array.from({ length: 12 }, () => gen.next().value as string);
    expect(dates.slice(0, 4)).toEqual(["2027-01-20", "2027-02-03", "2027-02-10", "2027-02-17"]);
    for (const d of dates) expect(new Date(`${d}T12:00:00Z`).getUTCDay()).toBe(3);
    const june = Array.from({ length: 30 }, () => gen.next().value as string);
    expect(june).not.toContain("2027-06-16");
  });

  it("releases summative results only after moderation, with the Statement of Results", () => {
    const schedule = buildSchedule(source, HEIDI, documentPlan(source, HEIDI), rules);
    const sitting = schedule.rows.find((r) => r.kind === "summative" && r.studyUnit === 1)!;
    const feedback = schedule.rows.find((r) => r.assessmentFeedback.includes("Summative Assessment 1"))!;
    const gap = (Date.parse(feedback.date) - Date.parse(sitting.date)) / 86_400_000;
    expect(gap).toBeGreaterThanOrEqual(21);
    expect(feedback.assessmentFeedback).toContain("Statement of Results");
    expect(schedule.rows.some((r) => r.kind === "moderation")).toBe(true);
    expect(schedule.rows.filter((r) => r.kind === "summative")).toHaveLength(6);
  });
});

describe("house style", () => {
  it("removes dashes, the comma before and, and American spelling", () => {
    expect(tidy("We organize the program — carefully, quickly, and well.")).toBe("We organise the programme, carefully, quickly and well.");
    expect(tidy("Pages 3–5")).toBe("Pages 3 to 5");
  });

  it("never starts a sentence with And or But", () => {
    expect(tidy("The gap is real. And it matters.")).toBe("The gap is real. It matters.");
    expect(tidy("They pay. But not always on time.")).toBe("They pay. However, not always on time.");
    expect(tidy("Bread and butter.")).toBe("Bread and butter.");
  });
});

describe("the documents", () => {
  it("writes a Word file with the provider's look, cell margins of 0.20 cm and no cell spacing", async () => {
    const bytes = await writeDocx({ look: LOOK, title: "T", headerText: "H", footerText: "F", blocks: [p("Hello"), grid([1, 1], ["A", "B"], [["1", "2"]], LOOK)] });
    const zip = await JSZip.loadAsync(bytes);
    const styles = await zip.file("word/styles.xml")!.async("string");
    expect(styles).toContain('w:w="113"');
    expect(styles).toContain('<w:tblCellSpacing w:w="0"');
    expect(styles).toContain("Montserrat");
    expect(await zip.file("word/footer1.xml")!.async("string")).toContain("NUMPAGES");
  });

  it("labels a workbook and a summative the way the platform captures them", async () => {
    const plan = documentPlan(source, HEIDI);
    const wb = plan.workbooks[0];
    const content: WorkbookContent = {
      focus: "Marketing strategy.",
      activities: [
        { title: "Plan components", type: "mcq", topic: "KM-01-KT01", elements: ["KT0101"], criteria: ["IAC0101"], instructions: "Choose one.", items: [{ prompt: "Which is measurable?", options: ["a", "b", "c", "d"], answer: "B" }] },
        { title: "Statements", type: "true_false", topic: "KM-01-KT01", elements: ["KT0102"], criteria: ["IAC0102"], instructions: "Say true or false.", items: [{ prompt: "Budgets matter.", answer: "True. They do." }] },
        { title: "Creativity", type: "long", topic: "KM-01-KT02", elements: ["KT0201"], criteria: ["IAC0201"], instructions: "Answer.", scenario: "A firm.", items: [{ prompt: "Recommend a plan.", answer: "A plan." }] },
      ],
      rubric: [{ criterion: "IAC0101", description: "d", competent: "c", notYetCompetent: "n" }],
    };
    const ctx = { source, plan: HEIDI, look: LOOK, qualityPartner: "Services SETA", year: 2027 };
    const out = await renderWorkbook(ctx, wb, content);
    const text = (await (await JSZip.loadAsync(out.learner)).file("word/document.xml")!.async("string")).replace(/<[^>]+>/g, "");
    expect(text).toContain("Activity 1.1: Multiple Choice Questions: Plan components (KM-01-KT01)");
    expect(text).toContain("A. a");
    expect(text).toContain("[True / False]");
    expect(text).not.toContain("Marks");

    const sa: SummativeContent = {
      sections: [
        { title: "Multiple choice", type: "mcq", modules: ["KM-01"], instructions: "Choose.", questions: [{ prompt: "Q?", marks: 40, options: ["a", "b", "c", "d"], answer: "A", markingGuide: "1 mark", criteria: ["KM-01 IAC0101"], bloom: "Remember" }] },
        { title: "True or false", type: "true_false", modules: ["KM-01"], instructions: "Say.", questions: [{ prompt: "S.", marks: 30, answer: "False. Because.", markingGuide: "1 + 2", criteria: ["KM-01 IAC0102"], bloom: "Understand" }] },
        { title: "Scenario", type: "long", modules: ["KM-01"], instructions: "Answer.", questions: [{ prompt: "Evaluate.", marks: 30, answer: "Model.", markingGuide: "Points.", criteria: ["KM-01 IAC0201"], bloom: "Evaluate" }] },
      ],
    };
    const s = await renderSummative(ctx, 1, 1, sa);
    const script = (await (await JSZip.loadAsync(s.script)).file("word/document.xml")!.async("string")).replace(/<[^>]+>/g, "");
    expect(script).toContain("SECTION A: MULTIPLE CHOICE (KM-01) [40 Marks]");
    expect(script).toContain("[40 Marks]");
    expect(script).toContain("75% (75 / 100)");
  });
});

describe("the folder import reads what the studio writes", () => {
  it("files every document the studio names without asking", () => {
    const kind = (path: string) => classifyDocument(path, path.split("/").pop()!, 1000).kind;
    expect(kind("CF 118706 Handbook.docx")).toBe("learner_handbook");
    expect(kind("CF 118706 Learning Programme Matrix.docx")).toBe("learning_programme_guide");
    expect(kind("Programme Documents/118706  EISA Document.pdf")).toBe("assessment_specification");
    expect(kind("CF 118706 Study Unit Alignment.docx")).toBe("alignment_matrix");
    expect(kind("Study Unit 1/CF 118706 SU1 WB1 AG.docx")).toBe("workbook_memorandum");
    expect(kind("Study Unit 1/CF 118706 SU1 SA1 V2 AG.docx")).toBe("summative_memorandum");
    expect(kind("Study Unit 1/CF 118706 SU1 SA1 V2.docx")).toBe("summative_assessment");
    expect(kind("Study Unit 1/CF 118706 SU1 WB1.docx")).toBe("workbook");
  });
});

describe("who sees the studio", () => {
  it("is not offered in the menu editor, so no administrator sees it listed", () => {
    expect(navigationCatalogue().some((item) => item.href === "/studio")).toBe(false);
  });
});
