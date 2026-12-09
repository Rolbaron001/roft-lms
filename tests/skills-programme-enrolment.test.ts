/**
 * The QCTO's Skills Programme Enrolment Form (job sheet D125), checked
 * against the QCTO's own template rather than against a list typed from it.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { readXlsxSheets } from "@/lib/office";
import {
  SP_LEARNER_COLUMNS,
  SP_PLAN_COLUMNS,
  SP_SHEETS,
  fisaResult,
  skillsProgrammeFilename,
  skillsProgrammeXlsx,
} from "@/lib/skills-programme-enrolment";

const template = readXlsxSheets(new Uint8Array(readFileSync("tests/fixtures/qcto-skills-programme-enrolment.xlsx")));

describe("the skills programme enrolment form", () => {
  it("has the template's sheets and its columns, in its order and spelling", () => {
    expect(template.map((sheet) => sheet.name)).toEqual([SP_SHEETS.instructions, SP_SHEETS.plan, SP_SHEETS.learners]);
    expect(template[1].rows[0]).toEqual([...SP_PLAN_COLUMNS]);
    expect(template[2].rows[0]).toEqual(SP_LEARNER_COLUMNS.map(([column]) => column));
    expect(SP_LEARNER_COLUMNS).toHaveLength(40);
  });

  it("writes a workbook that reads back with the same headers and the values as text", async () => {
    const plan = Object.fromEntries(SP_PLAN_COLUMNS.map((column) => [column, column === "No of learners in cohort" ? "12" : ""])) as never;
    const row = SP_LEARNER_COLUMNS.map(([column]) => (column === "EquityCode" ? "01" : ""));
    const bytes = await skillsProgrammeXlsx({ stage: 1, providerName: "A Provider", plan, rows: [row], problems: [] });
    const sheets = readXlsxSheets(bytes);
    expect(sheets.map((sheet) => sheet.name)).toEqual([SP_SHEETS.instructions, SP_SHEETS.plan, SP_SHEETS.learners]);
    expect(sheets[1].rows[1][7]).toBe("12");
    expect(sheets[2].rows[0]).toEqual(SP_LEARNER_COLUMNS.map(([column]) => column));
    // The zero survives: every cell is text.
    expect(sheets[2].rows[1][9]).toBe("01");
  });

  it("names the file as the form's instructions do, and words the result as the QCTO does", () => {
    expect(skillsProgrammeFilename("Curiosa Academy", 2, new Date("2026-12-09T10:00:00Z"))).toBe("20261209 Curiosa Academy Stage 2.xlsx");
    expect(fisaResult("competent")).toBe("Competent");
    expect(fisaResult("not_yet_competent")).toBe("Not Yet Competent");
    expect(fisaResult(null)).toBe("");
  });
});
