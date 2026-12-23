/**
 * The Studio's check before Continue (job sheet D148), on 97154's own
 * structure table: what the documents settle it corrects and says so; what is
 * written and what is left it counts; nothing is asked of the AI.
 */
import { describe, expect, it } from "vitest";
import { correctFromDocuments, runCheck, writingStatus } from "@/lib/studio/check";
import type { ProgrammeSource, StudyUnitPlan } from "@/lib/studio/model";

const CURRICULUM = [
  "Number Title NQF Level Credits",
  "242402000-KM-01 Introduction to occupational training 4 4",
  "242402000-KM-02 Learning theories, concepts and principles 4 12",
  "Total Knowledge Credits 16",
  "SECTION 3A: KNOWLEDGE SUBJECT SPECIFICATIONS",
  "1 242402000-KM-01: Introduction to occupational training NQF Level 4",
  "KM-01-KT01: The structure and purpose of the National Qualifications Framework (100%)",
  "2 242402000-KM-02: Learning theories, concepts and principles NQF Level 4",
  "KM-02-KT01: Learning theories (100%)",
].join("\n");

const km = (code: string, credits: number) => ({ code, fullCode: `242402000-${code}`, component: "knowledge", title: code, credits, nqfLevel: 4, topics: [] });

// As 97154 was read before 19 December: 0, and the total on the last.
const source = {
  saqaId: "97154",
  title: "Occupational Trainer",
  kind: "full",
  totalCredits: 16,
  modules: [km("KM-01", 0), km("KM-02", 16)],
  exitLevelOutcomes: [],
  text: { curriculum: CURRICULUM, qualification: "", assessment: "" },
} as unknown as ProgrammeSource;

describe("the check before Continue (D148)", () => {
  it("corrects credits the documents settle, and says what it changed", () => {
    const fixed = correctFromDocuments(source);
    expect(fixed.source.modules.map((m) => m.credits)).toEqual([4, 12]);
    expect(fixed.corrected).toHaveLength(3);
    // Names a better reading gives, in one line (23 December 2026).
    expect(fixed.corrected[2]).toContain("titles or weights completed from the curriculum");
    expect(fixed.source.modules[0].title).toBe("Introduction to occupational training");
    expect(fixed.corrected[0]).toContain("KM-01: 0 credits corrected to 4");
    expect(fixed.warnings).toEqual([]);
  });

  it("reports credits that do not add up to the stated total, without stopping", () => {
    const fixed = correctFromDocuments({ ...source, totalCredits: 20 } as ProgrammeSource);
    expect(fixed.warnings.some((w) => w.includes("add up to 16") && w.includes("20"))).toBe(true);
  });

  it("counts what is written and what is left, by kind, and names pieces kept with problems", () => {
    const answers = new Map<string, unknown>([
      ["wb-1", {}],
      ["hb-KM-01-KT01", {}],
      ["hb-KM-01-KT01.gaps", ["Topic KM-01-KT01 is too short."]],
      ["rl-1.checked", { kept: [], dropped: [] }],
    ]);
    const status = writingStatus(["wb-1", "wb-2", "hb-KM-01-KT01", "hb-front", "rl-1", "mock-eisa"], answers);
    expect(status.written).toEqual([
      { kind: "Workbooks", done: 1, total: 2 },
      { kind: "Handbook parts", done: 1, total: 1 },
      { kind: "Handbook front matter", done: 0, total: 1 },
      { kind: "Reading lists", done: 1, total: 1 },
      { kind: "Mock EISA", done: 0, total: 1 },
    ]);
    expect(status.troubled).toEqual(["hb-KM-01-KT01: Topic KM-01-KT01 is too short."]);
  });

  it("stops the build while a module belongs to no study unit", () => {
    const plan = { studyUnits: [{ number: 1, title: "One", outcomes: [1], primary: ["KM-01"], external: "", rationale: "" }] } as unknown as StudyUnitPlan;
    const { check } = runCheck(source, plan, () => [], new Map());
    expect(check.blocking.some((b) => b.includes("KM-02"))).toBe(true);
  });
});
