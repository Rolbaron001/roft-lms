/**
 * The provider's accreditation period per programme (D121, 9 December 2026).
 * The QCTO accepts learner data only within it (LEISA guideline, section 1).
 */
import { describe, expect, it } from "vitest";
import { accreditationNotices, leisaAccreditationProblem } from "@/lib/accreditation-period";

const period = { start: "2024-03-01", end: "2027-02-28" };

describe("the accreditation period", () => {
  it("says nothing while the end is far off and every cohort fits", () => {
    expect(accreditationNotices(period, [{ id: "a", name: "A", startDate: "2026-02-01", endDate: "2026-12-01" }], "2026-01-10")).toEqual([]);
  });

  it("mentions the end within six months, and warns once it has passed", () => {
    expect(accreditationNotices(period, [], "2026-12-09").map((notice) => notice.key)).toEqual(["ends"]);
    expect(accreditationNotices(period, [], "2027-03-01")).toEqual([
      { level: "warning", key: "ended", values: { date: "2027-02-28" } },
    ]);
  });

  it("flags a cohort that starts before the period or ends after it", () => {
    const notices = accreditationNotices(
      period,
      [
        { id: "early", name: "Early", startDate: "2024-01-15", endDate: "2024-12-01" },
        { id: "late", name: "Late", startDate: "2026-06-01", endDate: "2027-05-30" },
        { id: "fine", name: "Fine", startDate: "2025-01-01", endDate: null },
      ],
      "2025-01-10",
    );
    expect(notices.filter((notice) => notice.key === "cohortOutside").map((notice) => notice.cohortId)).toEqual(["early", "late"]);
  });

  it("names the problem on a learner's LEISA row", () => {
    expect(leisaAccreditationProblem(period, "2026-12-09", "2026-11-30")).toBeNull();
    expect(leisaAccreditationProblem(period, "2027-03-02", null)).toMatch(/ended on 2027-02-28/);
    expect(leisaAccreditationProblem(period, "2024-02-01", null)).toMatch(/starts on 2024-03-01/);
    expect(leisaAccreditationProblem(period, "2026-12-09", "2027-06-30")).toMatch(/after the accreditation ends/);
    expect(leisaAccreditationProblem({ start: null, end: null }, "2030-01-01", "2031-01-01")).toBeNull();
  });
});
