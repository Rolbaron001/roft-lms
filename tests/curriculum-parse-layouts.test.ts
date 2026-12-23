import { describe, expect, it } from "vitest";
import { parseCurriculumText } from "../lib/curriculum-parse";
import { parseQualificationDocument } from "../lib/qualification-document-parse";
import { parseSkillsProgrammeDocument } from "../lib/skills-programme-parse";
import { listedModules } from "../lib/studio/sources";

/**
 * Layouts found on 23 December 2026 by reading all 26 programmes waiting in
 * the Programme Development folder. Each excerpt keeps the published
 * document's own wording and line breaks.
 */

const moduleOf = (text: string, code: string) => parseCurriculumText(text).modules.find((one) => one.code === code);

describe("module headings", () => {
  it("keeps a heading that ends in a figure, and one whose code a table column cuts (SP-250708, SP-250804)", () => {
    const { modules } = parseCurriculumText(
      `900449-000-00-00 KM-01 Foundations of workplace discipline, NQF Level 04, Credits 3
900449-000-00-00 KM-02 Workplace Misconduct and Incapacity, NQF Level 05, Credits 8
900449-000-00-00 KM-01 Foundations of workplace
discipline 4 3 Blended
KM-01-KT01 Goals of discipline 100%
KT0101 Application of discipline in the workplace 20%
IAC0101 The scope of proceedings is explained. 35%
900449-000-00-KM-
02
Workplace Misconduct and Incapacity 5 8 Blended
KM-02-KT01 Understanding workplace misconduct 100%
KT0101 Categories of misconduct
IAC0101 Categories of misconduct are explained.`,
    );
    expect(modules.map((one) => [one.code, one.credits, one.topics.length])).toEqual([
      ["KM01", 3, 1],
      ["KM02", 8, 1],
    ]);
  });

  it("does not move a module's specification because a list numbers the modules differently (121276)", () => {
    const { modules } = parseCurriculumText(
      `• 242401-003-00-WM-01, Learning materials design processes, NQF Level 6, Credits 20
• 242401-003-00-WM-02, Internal and external moderation processes, NQF Level 6, Credits 20
1. 242401-003-00-WM-01, Quality management system development, NQF Level 6, Credits 15
WM-01-WE01 Develop policies
WA0101 Draft a policy
2. 242401-003-00-WM-02, Learning materials design processes, NQF Level 6, Credits 20
WM-02-WE01 Design materials
WA0101 Draft a workbook`,
    );
    expect(modules.map((one) => one.topics.length)).toEqual([1, 1]);
    expect(modules[0].topics[0].elements[0].description).toBe("Draft a policy");
  });

  it("moves it where two specifications share a code (SP-260508, 91671)", () => {
    const { modules } = parseCurriculumText(
      `• 900537-000-00-PM-01, Conduct research to support implementation, NQF Level 7, Credits 5
• 900537-000-00-PM-02, Conduct RPL practices, NQF Level 7, Credits 20
900537-000-00-PM-01 Conduct research to support implementation 7 5 Blended
PM-01-PS01: Generate data
PA0101 Collect data
900537-000-00-PM-01 Conduct RPL practices 7 20 Blended
PM-01-PS01: Guide and advise
PA0101 Advise a candidate`,
    );
    expect(modules.map((one) => [one.code, one.topics[0]?.code, one.topics[0]?.elements[0]?.description])).toEqual([
      ["PM01", "PM-01-PS01", "Collect data"],
      ["PM02", "PM-02-PS01", "Advise a candidate"],
    ]);
  });
});

describe("topic headings", () => {
  const head = "• 334102-000-01-KM-06, Self management, NQF Level 5, Credits 5\n";

  it("reads one code written three ways as one topic (118766, 125144)", () => {
    const found = moduleOf(`${head}KM06-KT01 Self Management (25%)\nKM-06- KT01 Self Management (25%)\nKT0101 Stress\nKM-06-KT02: Conflict (75%)\nKT0201 Causes`, "KM06");
    expect(found?.topics.map((one) => [one.code, one.elements.length])).toEqual([
      ["KM-06-KT01", 1],
      ["KM-06-KT02", 1],
    ]);
  });

  it("finds a listed topic set out under its neighbour's code (SP-250804)", () => {
    const found = moduleOf(
      `${head}KM-06-KT01 Gross pay calculation 60%\nKM-06-KT02 Taxable income 40%\nKM-06-KT01: Gross pay calculation 60(%)\nKT0101 Salary\nKM-06-KT01: Taxable Income (40%)\nKT0201 Allowances`,
      "KM06",
    );
    expect(found?.topics.map((one) => [one.code, one.weightPercent, one.elements[0]?.description])).toEqual([
      ["KM-06-KT01", 60, "Salary"],
      ["KM-06-KT02", 40, "Allowances"],
    ]);
  });

  it("joins a title that wraps before its percentage", () => {
    const found = moduleOf(`${head}KM-06-KT01 Workplace Discipline and Incapacity\nProceedings 50 %\nKT0101 Goals`, "KM06");
    expect(found?.topics[0]).toMatchObject({ title: "Workplace Discipline and Incapacity Proceedings", weightPercent: 50 });
  });
});

describe("criteria listed once for a module", () => {
  const oneModule = (criteria: string) =>
    parseCurriculumText(`900536-000-00-KM-01 Statutory knowledge, NQF Level 5, Credits 15
KM-01-KT01: The statutory framework (70%)
KT0101 Historic developments
KM-01-KT02: The regulatory framework (30%)
KT0201 Mandate of the QCTO
(d) Internal Assessment Criteria (IAC) and Weight
${criteria}`);

  it("gives each topic the criteria its own number names (SP-260321)", () => {
    const { modules } = oneModule("IAC0101 Explain key policies\nIAC0201 Identify statutory bodies\nIAC0202 Discuss qualifications");
    expect(modules[0].topics.map((one) => one.criteria.length)).toEqual([1, 2]);
    expect(modules[0].criteriaForWholeModule).toBeUndefined();
  });

  it("records one list for every topic as the module's own (SP-250708)", () => {
    const { modules, notes } = oneModule("IAC0101 The scope is explained\nIAC0102 The frameworks are analysed");
    expect(modules[0].criteriaForWholeModule).toBe(true);
    expect(modules[0].topics[0].criteria).toHaveLength(2);
    expect(notes.join(" ")).toContain("applies to all 2 topics");
    expect(notes.join(" ")).not.toContain("no assessment criteria were read");
  });
});

describe("the programme's own document", () => {
  const skills = (outcomes: string) =>
    parseSkillsProgrammeDocument(`SKILLS PROGRAMME DOCUMENT
Skills Programme ID SP-220319
10. Content Knowledge component
• 900045-000-00-KM-01 Barriers to learning
11. Minimum entry requirements NQF Level 4
12. Exit Level Outcomes (ELO)
and Associated Assessment
Criteria (AAC)
${outcomes}
13. Continuous Assessment`);

  it("reads a single outcome with no number (SP-220319)", () => {
    const { exitLevelOutcomes, moduleCodes } = skills(`Exit Level Outcome
Facilitate learning in an occupational context utilising adult learning
principles and techniques.
Associated Assessment Criteria
• Planning is conducive to learning
• Barriers are dealt with`);
    expect(exitLevelOutcomes).toEqual([
      {
        number: 1,
        description: "Facilitate learning in an occupational context utilising adult learning principles and techniques.",
        criteria: ["Planning is conducive to learning", "Barriers are dealt with"],
      },
    ]);
    expect(moduleCodes).toEqual(["900045-000-00-KM-01"]);
  });

  it("reads ELO 1 over AAC for ELO 1 (SP-211007)", () => {
    const { exitLevelOutcomes } = skills(`ELO 1: Profile learning barriers
AAC for ELO 1:
• Learners are profiled
ELO 2: Apply support methods
AAC for ELO 2:
• Methods are selected`);
    expect(exitLevelOutcomes.map((one) => [one.number, one.criteria.length])).toEqual([
      [1, 1],
      [2, 1],
    ]);
  });

  it("gives each outcome its own criteria where they are headed by number (SP-220322)", () => {
    const { exitLevelOutcomes } = skills(`(a) Exit Level Outcome (ELO):
4. Facilitate learning in an occupational context.
5. Plan work-based learning interventions.
(b) Associated Assessment Criteria (AAC):
Associated Assessment Criteria for Exit Level Outcome 4:
• Planning is conducive to learning.
Associated Assessment Criteria for Exit Level Outcome 5:
• Opportunities are identified.
• Learning is integrated.`);
    expect(exitLevelOutcomes.map((one) => [one.number, one.criteria.length])).toEqual([
      [4, 1],
      [5, 2],
    ]);
  });

  it("reads modules under a nine-digit curriculum code, so a part keeps to its own (104991)", () => {
    const parsed = parseQualificationDocument(`QUALIFICATION TYPE
Part-Qualification Field 03
PURPOSE AND RATIONALE
242203000-KM-01, Introduction to Financial Accounting, Level 5, 18 Credits.
242203000-PM-02, Investigate the courts, Level 5, 9 Credits.`);
    expect(parsed.moduleCodes).toEqual(["242203000-KM-01", "242203000-PM-02"]);
    expect(parsed.parentCurriculumCode).toBe("242203000");
  });

  it("reads outcomes numbered only where they are restated (121152)", () => {
    const parsed = parseQualificationDocument(`EXIT LEVEL OUTCOMES
Associated Assessment Criteria for Exit Level Outcome 1:
ELO 1: Use recognised methods to evaluate the
environment.
Apply integrated knowledge of strategy.
ASSOCIATED ASSESSMENT CRITERIA
Associated Assessment Criteria for Exit Level Outcome 1:
ELO 1: Use recognised methods to evaluate the
environment.
Apply integrated knowledge of strategy.
Analyse organisational strategies.`);
    expect(parsed.exitLevelOutcomes).toEqual([
      { number: "1", description: "Use recognised methods to evaluate the environment.", criteria: ["Apply integrated knowledge of strategy.", "Analyse organisational strategies."] },
    ]);
  });

  it("finds a listed module by its title where the documents number it differently (SP-260321)", () => {
    const one = (code: string, title: string) => ({ code, fullCode: code, component: "knowledge" as const, title, credits: 1, nqfLevel: 5, topics: [] });
    const found = listedModules(
      ["900536-000-00-KM-01", "242401-003-00-KM-07"],
      [one("KM-01", "The statutory knowledge"), one("KM-02", "Moderation principles and practices")],
      "900536-000-00-00-KM-01 The statutory knowledge\n242401-003-00-KM-07 Moderation principles and\npractices 6 10",
    );
    expect([...found.own]).toEqual(["KM-01", "KM-02"]);
    expect(found.missing).toEqual([]);
    expect(found.notes).toHaveLength(1);
  });
});
