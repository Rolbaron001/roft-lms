/**
 * The Studio's token clock (Roland, 23 December 2026: "A timer/clock should
 * note the time that tokens reset and then automatically restart a stalled
 * process once this time is reached"). The first message is live's own.
 */
import { describe, expect, it } from "vitest";
import { isLimit, minutesLeft, resetTime, resumeAfter, MARGIN, RETRY_UNKNOWN } from "@/lib/studio/clock";
import { requirementsBlock, requirementsOf } from "@/lib/studio/requirements";
import type { ProgrammeSource } from "@/lib/studio/model";

const NOW = new Date("2026-12-23T11:57:00Z");
const at = (message: string, now = NOW) => resetTime(message, now)?.toISOString() ?? null;

describe("reading when the allowance opens again", () => {
  it("reads live's own message", () => {
    const message = "You've hit your 5-hour limit · resets 3:40pm (UTC)";
    expect(isLimit(message)).toBe(true);
    expect(at(message)).toBe("2026-12-23T15:40:00.000Z");
    expect(resumeAfter(message, NOW).getTime()).toBe(Date.parse("2026-12-23T15:40:00Z") + MARGIN);
  });

  it("takes a time already past as tomorrow's, and one just past as now", () => {
    expect(at("resets 2am (UTC)")).toBe("2026-12-24T02:00:00.000Z");
    expect(at("resets 11:55am (UTC)")).toBe("2026-12-23T11:55:00.000Z");
  });

  it("reads midnight, noon, other time zones, dates, weekdays and spans", () => {
    expect(at("resets 12am (UTC)")).toBe("2026-12-24T00:00:00.000Z");
    expect(at("resets 12pm (UTC)")).toBe("2026-12-23T12:00:00.000Z");
    expect(at("resets 5pm (Africa/Johannesburg)")).toBe("2026-12-23T15:00:00.000Z");
    expect(at("You've hit your weekly limit · resets Dec 27, 9am (UTC)")).toBe("2026-12-27T09:00:00.000Z");
    expect(at("resets Jan 1 at 9am (UTC)", new Date("2026-12-30T10:00:00Z"))).toBe("2027-01-01T09:00:00.000Z");
    expect(at("resets Friday 9am (UTC)")).toBe("2026-12-25T09:00:00.000Z");
    expect(at("Please try again in 1 hour 30 minutes")).toBe("2026-12-23T13:27:00.000Z");
    expect(at(`Claude AI usage limit reached|${Date.parse("2026-12-23T14:00:00Z") / 1000}`)).toBe("2026-12-23T14:00:00.000Z");
  });

  it("tries again in an hour when no time is given", () => {
    expect(at("Quota exceeded")).toBeNull();
    expect(resumeAfter("Quota exceeded", NOW).getTime()).toBe(NOW.getTime() + RETRY_UNKNOWN);
  });

  it("does not take another fault for a limit", () => {
    for (const m of ["OAuth token has expired", "connect ECONNRESET", "Claude Code did not answer within 1800 seconds."]) expect(isLimit(m)).toBe(false);
  });

  it("estimates the writing left, two pieces at a time", () => {
    expect(minutesLeft([])).toBe(0);
    expect(minutesLeft(["wb-1", "wb-2"], { wb: 300 })).toBe(5);
  });
});

describe("what the documents require", () => {
  const source = {
    modules: [{ code: "KM-01", component: "knowledge", credits: 4, topics: [{ code: "KM-01-KT01", elements: [], criteria: [{ code: "IAC0101", description: "x" }] }] }],
    exitLevelOutcomes: [{ number: "1", description: "Moderate", criteria: ["a", "b"] }],
    text: {
      // SP-260321's layout: the groups in capitals are not headings.
      curriculum: ["Physical Requirements:", "SKILLS DEVELOPMENT PROVIDER (SDP)", "EQUIPMENT & TOOLS Learning resources for the module", "SP Curr: Moderator 6 60", "ASSESSMENT CENTRE", "EQUIPMENT & TOOLS Desk, table and clock.", "Legal Requirements:", "• A legal business entity.", "Additional Requirements:", "None"].join("\n"),
      qualification: ["1.5 Minimum entry requirements", "NQF level 5 Qualification.", "2. Next"].join("\n"),
      assessment: "",
    },
  } as unknown as ProgrammeSource;

  it("sets out the provider's requirements, the hours and the counts", () => {
    const r = requirementsOf(source);
    expect(r.physical).toEqual(["Learning resources for the module", "Desk, table and clock."]);
    expect(r.legal).toEqual(["A legal business entity."]);
    expect(r.hours).toEqual({ knowledge: 40, practical: 0, workplace: 0 });
    expect([r.outcomes, r.outcomeCriteria, r.topics, r.criteria]).toEqual([1, 2, 1, 1]);
  });

  it("gives every request the learners' starting point", () => {
    expect(requirementsBlock(source).join(" ")).toContain("NQF level 5 Qualification.");
  });
});
