import { describe, expect, it } from "vitest";
import { anchorOf, shiftContent, templateGaps, type RolloutContent } from "@/lib/rollout-template-shape";

// A small schedule: Tuesdays and a Thursday in February 2026.
const content: RolloutContent = {
  rows: [
    { date: "2026-02-03", startTime: "09:00", endTime: "12:00", kind: "induction", title: "Induction" },
    { date: "2026-02-10", startTime: "09:00", endTime: "12:00", kind: "lecture", title: "Study Unit 1" },
    { date: "2026-02-12", startTime: "09:00", endTime: "12:00", kind: "lecture", title: "Study Unit 1" },
  ],
  handouts: [["SU1 WB1", "2026-02-10"]],
  submissions: [["SU1 WB1", "2026-02-12"]],
  unitStarts: [[1, "2026-02-10"]],
  summatives: [],
  unused: [],
};

describe("roll-out schedules as programme templates (D95)", () => {
  it("takes the first date as day 0", () => {
    expect(anchorOf(content)).toBe("2026-02-03");
  });

  it("moves every date by the same number of days as the start date", () => {
    const shifted = shiftContent(content, "2026-03-03", []);
    expect(shifted.rows.map((row) => row.date)).toEqual(["2026-03-03", "2026-03-10", "2026-03-12"]);
    expect(shifted.handouts).toEqual([["SU1 WB1", "2026-03-10"]]);
    expect(shifted.submissions).toEqual([["SU1 WB1", "2026-03-12"]]);
  });

  it("moves a date off a public holiday and keeps the hand-out on its class's day", () => {
    // Started a week later, the second class would fall on 17 March; make it a holiday.
    const shifted = shiftContent(content, "2026-03-10", ["2026-03-17"]);
    expect(shifted.rows.map((row) => row.date)).toEqual(["2026-03-10", "2026-03-18", "2026-03-19"]);
    expect(shifted.handouts).toEqual([["SU1 WB1", "2026-03-18"]]);
  });

  it("moves a weekday class off a weekend to the next working day", () => {
    // Starting on a Friday puts the Thursday class on a Sunday.
    const shifted = shiftContent(content, "2026-03-06", []);
    expect(shifted.rows.map((row) => row.date)).toEqual(["2026-03-06", "2026-03-13", "2026-03-16"]);
  });

  it("names what a schedule lacks, without refusing it", () => {
    const gaps = templateGaps({ ...content, submissions: [], rows: content.rows.map((row) => ({ ...row, startTime: null })) });
    expect(gaps.some((gap) => /No submission dates/.test(gap))).toBe(true);
    expect(gaps.some((gap) => /No class times/.test(gap))).toBe(true);
    expect(gaps.some((gap) => /No summative sittings/.test(gap))).toBe(true);
  });
});
