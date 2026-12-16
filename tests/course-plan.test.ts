/**
 * A course's facilitation plan read into a session's plan (job sheet D136
 * (7)), against the studio's plan for 118706 lecture 10 and Curiosa's own
 * blank FP template.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { planFromTables, planNumberMatches } from "@/lib/course-plan-shape";
import { readDocxTables } from "@/lib/office";

const tables = (file: string) => readDocxTables(new Uint8Array(readFileSync(`tests/fixtures/${file}`))).map((sheet) => sheet.rows);

describe("a course's facilitation plan", () => {
  it("reads the agenda, the running order and the resources from the plan's labelled rows", () => {
    const plan = planFromTables(tables("studio-facilitation-plan.docx"))!;
    expect(plan.agenda).toMatch(/^Study Unit 2: Marketing tools, research and the marketing mix\nLecture 10: KM-08-KT01 to KM-08-KT03/);
    expect(plan.agenda).toContain("Running order:\n1. Welcome, orientation");
    expect(plan.agenda).toContain("6. Wrap-up, questions and handout of Workbook 7 (10 minutes)");
    // The register covers the housekeeping line; it is not part of the running order.
    expect(plan.agenda).not.toContain("Recording, note taker");
    expect(plan.resources).toMatch(/^Learner handbook, Study Unit 2, section KM-08-KT01/);
    // The annexure's question boxes are tables too, and are not read as rows of the plan.
    expect(plan.agenda).not.toContain("Question:");
  });

  it("offers nothing from a blank template", () => {
    expect(planFromTables(tables("facilitation-plan-template.docx"))).toBeNull();
  });

  it("matches a document to its lecture by number, not by a number that merely starts the same", () => {
    expect(planNumberMatches("CF 118706 SU2 FP10.docx", 10)).toBe(true);
    expect(planNumberMatches("CF 118706 SU2 FP10.docx", 1)).toBe(false);
    expect(planNumberMatches("FP 03 Lecture plan.docx", 3)).toBe(true);
    expect(planNumberMatches("Facilitation Plan: Lecture 7", 7)).toBe(true);
    expect(planNumberMatches("Facilitation Plan: Lecture 17", 7)).toBe(false);
    expect(planNumberMatches("CF 118706 FP Template.docx", 1)).toBe(false);
  });
});
