/**
 * Reading an assessment partner's results spreadsheet (D113, meeting of
 * 8 December 2026). The matching against a cohort is tested with the cohort
 * life cycle in tests/cohorts.test.ts; these are the readers on their own.
 */
import { describe, expect, it } from "vitest";
import { findResultColumns, readDate, readOutcome } from "@/lib/eisa-results-import";

describe("the results spreadsheet", () => {
  it("reads a result however the partner writes it", () => {
    expect(readOutcome("Competent")).toBe("competent");
    expect(readOutcome(" C ")).toBe("competent");
    expect(readOutcome("Not Yet Competent")).toBe("not_yet_competent");
    expect(readOutcome("NYC")).toBe("not_yet_competent");
    expect(readOutcome("Absent")).toBeNull();
    expect(readOutcome("")).toBeNull();
  });

  it("reads the date in the usual ways", () => {
    expect(readDate("2026-12-01")).toBe("2026-12-01");
    expect(readDate("1/12/2026")).toBe("2026-12-01");
    expect(readDate("46357")).toBe("2026-12-01");
    expect(readDate("next week")).toBeNull();
  });

  it("finds the heading row below a title, by its headings", () => {
    const found = findResultColumns([
      ["EISA results: Sitting 3"],
      [""],
      ["No.", "ID Number", "First Name", "Surname", "Final Result", "Assessment Date"],
      ["1", "9001015009087", "Thandi", "Nkosi", "Competent", "2026-12-01"],
    ]);
    expect(found).toEqual({ header: 2, columns: { id: 1, first: 2, surname: 3, result: 4, date: 5 } });
  });

  it("refuses a sheet with no result column or nobody to match", () => {
    expect(findResultColumns([["Name", "Score"]])).toBeNull();
    expect(findResultColumns([["Result", "Comment"]])).toBeNull();
  });
});
