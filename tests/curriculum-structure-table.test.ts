/**
 * 97154 Occupational Trainer (19 December 2026): the curriculum gives its
 * module credits only in the structure table, as two bare figures after each
 * title ("4 4", "4 12"). The reader gave every module 0 credits except the
 * last of each kind, which took the total printed beneath the table. These
 * lines are the document's own, as extracted.
 */
import { describe, expect, it } from "vitest";
import { parseCurriculumText } from "@/lib/curriculum-parse";

const STRUCTURE = [
  "2.2 Curriculum Structure",
  "Knowledge Subjects",
  "Number Title NQF Level Credits",
  "242402000-KM-01 Introduction to occupational training 4 4",
  "242402000-KM-02 Learning theories, concepts and principles 4 12",
  "242402000-KM-03 Training needs concepts 4 4",
  "",
  "7",
  "Total Knowledge Credits 20",
  "Practical Skill Modules",
  "Number Title NQF Level Credits",
  "242402000-PM-01 Align learning intervention to the needs of",
  "participating learners 4 8",
  "242402000-PM-02 Evaluate available learning resources and aids,",
  "and adapt for specified training scenarios 4 8",
  "Total Practical Skill Credits 16",
].join("\n");

const SPECS = [
  "SECTION 3A: KNOWLEDGE SUBJECT SPECIFICATIONS",
  "1 242402000-KM-01: Introduction to occupational training NQF Level 4",
  "KM-01-KT01: The structure and purpose of the National Qualifications Framework (40%)",
  "2 242402000-KM-02: Learning theories, concepts and principles NQF Level 4",
  "KM-02-KT01: Learning theories (100%)",
  "3 242402000-KM-03: Training needs concepts NQF Level 4",
  "KM-03-KT01: Training needs (100%)",
  "SECTION 3B: PRACTICAL SKILL MODULE SPECIFICATIONS",
  "1 242402000-PM-01: Align learning intervention to the needs of participating learners NQF Level 4",
  "PM-01-PS01: Identify learner needs",
  "2 242402000-PM-02: Evaluate available learning resources and aids NQF Level 4",
  "PM-02-PS01: Evaluate resources",
].join("\n");

describe("credits read from the curriculum structure table (19 December 2026)", () => {
  const parsed = parseCurriculumText(`${STRUCTURE}\n${SPECS}`);
  const credits = (code: string) => parsed.modules.find((m) => m.code.replace(/-/g, "") === code)?.credits;

  it("gives each module the credits its row states, wrapped titles included", () => {
    expect(credits("KM01")).toBe(4);
    expect(credits("KM02")).toBe(12);
    expect(credits("KM03")).toBe(4);
    expect(credits("PM01")).toBe(8);
    expect(credits("PM02")).toBe(8);
  });

  it("never takes a total for one module's credits", () => {
    expect(parsed.modules.every((m) => m.credits !== 20 && m.credits !== 16)).toBe(true);
  });
});
