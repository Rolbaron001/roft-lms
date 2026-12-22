/**
 * Criteria a curriculum lists without the IAC code (22 December 2026). 97154
 * numbers them 1, 2, 3 and 91671 only bullets them; both were read with every
 * module and topic and not one criterion, and 97154 was written that way. The
 * excerpts are the documents' own lines.
 */
import { describe, expect, it } from "vitest";
import { parseCurriculumText } from "@/lib/curriculum-parse";
import { correctFromDocuments, criteriaBlock } from "@/lib/studio/check";
import { afterCriteria } from "@/lib/studio/build";
import type { ProgrammeSource, StudyUnitPlan } from "@/lib/studio/model";

const NUMBERED = `Curriculum Document
Curriculum
Code Curriculum Title
242402000 National Occupational Qualification: Occupational
Trainer
Development
Quality Partner
1 242402000-KM-01: Introduction to occupational training NQF Level 4 (4)
1.3 Guidelines for Topics
1.3.2 KM-01-KT02: The Quality Council for Trades and Occupations (80%)
Topic elements to be covered include:
ST0201 Legislative background
ST0204 The occupational and trade curriculum

15
Internal Assessment Criteria
1 Demonstrate understanding of the legislative background to the QCTO
2 List and explain the responsibilities of the QCTO
1.3.3 KM-01-KT03: The Occupational Trainer (20%)
Topic elements to be covered include:
ST0301 The occupational profile of an Occupational Trainer
Internal Assessment Criteria

16
Internal Assessment Criteria
1 Discuss the occupational profile of an Occupational Trainer and possible career
opportunities and how this ties in with the Occupational Trainer's personal development
3 years are needed to reach it
2 Assessment criteria are explained
1.4 Provider Accreditation Requirements for the Module
Physical Requirements:
• Learning resources approved by the QCTO`;

const BULLETED = `1. 263107000-KM-01, Risk management, NQF Level 6, Credits 8
1.2 Guidelines for Topics
1.2.1 KM-01-KT01: Enterprise-wide Risk management framework (30%)
Topic elements to be covered include:
• KT0101 Purpose of enterprise-wide risk management frameworks
Associated Internal Assessment Criteria and Weight
• Discuss the purpose of enterprise-wide risk management
• Discuss how top management may determine an organisation's risk appetite and the relevance to
compliance risk management.
(Weight 30%)
1.2.2 KM-01-KT02: Enterprise-wide Risk management processes (70%)
Topic elements to be covered include:
• KT0201 Different enterprise-wide risk management (ERM) processes
Internal Assessment Criteria and Weight
• IAC0201 Processes are compared, including
• identification
1 or more examples
1.3 Provider Programme Accreditation Criteria
Physical Requirements:
• A room`;

const topicsOf = (text: string) => parseCurriculumText(text).modules.flatMap((m) => m.topics);

describe("criteria without a code", () => {
  it("reads numbered criteria and codes them by topic and place", () => {
    const [kt02, kt03] = topicsOf(NUMBERED);
    expect(kt02.criteria).toEqual([
      { code: "IAC0201", description: "Demonstrate understanding of the legislative background to the QCTO" },
      { code: "IAC0202", description: "List and explain the responsibilities of the QCTO" },
    ]);
    // A wrapped line that opens with some other number stays in its criterion,
    // and a criterion that opens with a heading's words is not a heading.
    expect(kt03.criteria.map((c) => c.code)).toEqual(["IAC0301", "IAC0302"]);
    expect(kt03.criteria[0].description).toMatch(/personal development 3 years are needed to reach it$/);
    expect(kt03.criteria[1].description).toBe("Assessment criteria are explained");
  });

  it("reads bulleted criteria, and leaves bullets inside a coded one alone", () => {
    const [kt01, kt02] = topicsOf(BULLETED);
    expect(kt01.criteria.map((c) => c.code)).toEqual(["IAC0101", "IAC0102"]);
    expect(kt01.criteria[1].description).toMatch(/relevance to compliance risk management\.$/);
    expect(kt02.criteria).toEqual([{ code: "IAC0201", description: "Processes are compared, including identification 1 or more examples" }]);
  });

  it("reads a curriculum code printed as nine digits, and stops the title at the contacts", () => {
    expect(parseCurriculumText(NUMBERED).qualification).toMatchObject({ curriculumCode: "242402000", title: "National Occupational Qualification: Occupational Trainer" });
  });
});

const topic = (code: string, criteria: unknown[] = []) => ({ code, title: code, weightPercent: null, elements: [], criteria });
const programme = (topics: unknown[]) =>
  ({
    saqaId: "97154", title: "Occupational Trainer", kind: "full", totalCredits: 4, curriculumCode: null, exitLevelOutcomes: [],
    modules: [{ code: "KM-01", fullCode: "KM-01", component: "knowledge", title: "Introduction", credits: 4, nqfLevel: 4, topics }],
    text: { curriculum: NUMBERED, qualification: "", assessment: "" },
  }) as unknown as ProgrammeSource;
const held = programme([topic("KM-01-KT02"), topic("KM-01-KT03")]);

describe("a programme held without its criteria", () => {
  it("is stopped as it stands, and gains them from its own curriculum", () => {
    expect(criteriaBlock(held)).toMatch(/2 of the 2/);
    const fixed = correctFromDocuments(held);
    expect(fixed.criteriaAdded).toEqual(["KM-01-KT02", "KM-01-KT03"]);
    expect(fixed.corrected).toContain("KM-01: 4 internal assessment criteria added from the curriculum.");
    expect(fixed.source.curriculumCode).toBe("242402000");
    expect(criteriaBlock(fixed.source)).toBeNull();
    // Once added they are held: nothing to do a second time.
    expect(correctFromDocuments(fixed.source).criteriaAdded).toEqual([]);
  });

  it("is only warned about where the curriculum leaves out the odd topic", () => {
    const c = [{ code: "IAC0101", description: "x" }];
    const odd = programme([topic("KM-01-KT05", c), topic("KM-01-KT06", c), topic("KM-01-KT07", c), topic("KM-01-KT08")]);
    expect(criteriaBlock(odd)).toBeNull();
    expect(correctFromDocuments(odd).warnings.some((w) => w.includes("KM-01-KT08") && !w.includes("KT07"))).toBe(true);
  });
});

describe("a heading run on into a criterion", () => {
  it("is taken off a programme already held, and nothing else is changed", () => {
    const good = { code: "IAC0201", description: "Demonstrate understanding of the legislative background to the QCTO" };
    const own = { code: "IAC0202", description: "Somebody's own wording" };
    const fixed = correctFromDocuments(programme([topic("KM-01-KT02", [{ ...good, description: `${good.description} 1.3 Provider Programme Accreditation Criteria` }, own])]));
    expect(fixed.source.modules[0].topics[0].criteria).toEqual([good, own]);
    expect(fixed.criteriaAdded).toEqual([]);
  });
});

describe("what was already written", () => {
  const source = correctFromDocuments(held).source;
  const plan = { studyUnits: [{ number: 1, title: "One", outcomes: ["1"], primary: ["KM-01"], supporting: [], external: "", rationale: "" }] } as unknown as StudyUnitPlan;
  const workbook = (kt02: string[], kt03: string[]) => ({
    focus: "f",
    activities: [["KM-01-KT02", kt02], ["KM-01-KT03", kt03], ["KM-01-KT03", kt03]].map(([t, criteria]) => ({ title: "Activity", type: "short", topic: t, elements: ["ST0201"], criteria, instructions: "i", items: [{ prompt: "Explain", answer: "a" }] })),
    rubric: [{ criterion: "IAC0201", description: "d", competent: "c", notYetCompetent: "n" }],
  });
  const paper = (criteria: string[]) => ({ sections: [1, 2, 3].map(() => ({ title: "s", type: "short", modules: ["KM-01"], instructions: "i", questions: [{ prompt: "Explain", marks: 5, answer: "a", markingGuide: "m", criteria, bloom: "Apply" }] })) });
  const all = ["KM-01 IAC0201", "KM-01 IAC0202", "KM-01 IAC0301", "KM-01 IAC0302"];

  it("keeps a workbook that covers the criteria, putting bare numbers into codes", () => {
    const { aside, rewritten } = afterCriteria(source, plan, new Map([["wb-1", workbook(["1", "2"], ["IAC0301", "IAC0302"])]]));
    expect(aside).toEqual([]);
    expect((rewritten.get("wb-1") as ReturnType<typeof workbook>).activities[0].criteria).toEqual(["IAC0201", "IAC0202"]);
  });

  it("sets aside only the pieces that do not answer to the criteria", () => {
    const { aside } = afterCriteria(source, plan, new Map<string, unknown>([
      ["wb-1", workbook(["ST0201"], ["ST0301"])],
      ["sa-1-v1", paper(["KM-01 ST0201"])],
      ["sa-1-v2", paper(all)],
      ["mock-eisa", paper(["KM-01 KT0201"])],
      ["hb-KM-01-KT02", {}],
    ]));
    expect(aside).toEqual(["wb-1", "sa-1-v1", "mock-eisa"]);
  });
});
