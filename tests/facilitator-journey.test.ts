import { describe, expect, it } from "vitest";
import { cohortJourney, type JourneySession } from "@/lib/facilitator-journey-shape";

const lecture = (n: number, date: string, over: Partial<JourneySession> = {}): JourneySession => ({
  id: `s${n}`,
  date,
  startTime: "18:30",
  kind: "lecture",
  sequence: n,
  title: null,
  agenda: null,
  proceedings: null,
  classStartedAt: null,
  marked: false,
  learners: 12,
  ...over,
});

const run = (sessions: JourneySession[], today: string, feedbackOwed = 0) =>
  cohortJourney({ cohortId: "c1", sessions, today, feedbackOwed, feedbackHref: "/assess" });

describe("every journey wording is in the catalogue", () => {
  it("has a label, prompt and button for each step and case", async () => {
    const { staff } = await import("@/lib/i18n/en-staff");
    const catalogue = staff as Record<string, string>;
    const wanted = [
      "schedule.label", "schedule.prompt", "schedule.button",
      "prepare.label", "prepare.prompt", "prepare.promptHeld", "prepare.button", "prepare.buttonHeld",
      "hold.label", "hold.promptToday", "hold.promptLater", "hold.buttonToday", "hold.buttonLater",
      "register.label", "register.prompt", "register.button",
      "proceedings.label", "proceedings.prompt", "proceedings.button",
      "feedback.label", "feedback.promptOne", "feedback.promptMany", "feedback.button",
    ];
    expect(wanted.filter((k) => !catalogue[`fj.step.${k}`])).toEqual([]);
  });
});

describe("the facilitator's journey through a cohort", () => {
  it("starts by preparing the first lecture", () => {
    const j = run([lecture(1, "2027-01-20"), lecture(2, "2027-01-27")], "2027-01-10");
    expect(j.session?.id).toBe("s1");
    expect(j.next?.key).toBe("prepare");
    expect(j.next?.href).toBe("/cohorts/c1/sessions/s1#plan");
    expect(j.held).toBe(0);
    expect(j.total).toBe(2);
  });

  it("waits for the date once the plan is written, and says so", () => {
    const j = run([lecture(1, "2027-01-20", { agenda: "Intro" })], "2027-01-10");
    expect(j.next?.key).toBe("hold");
    expect(j.waiting).toBe(true);
  });

  it("asks to hold the session on the day", () => {
    const j = run([lecture(1, "2027-01-20", { agenda: "Intro" })], "2027-01-20");
    expect(j.next?.key).toBe("hold");
    expect(j.waiting).toBe(false);
    expect(j.next?.variant).toBe("Today");
  });

  it("never skips an unmarked register for the next lecture", () => {
    const j = run([lecture(1, "2027-01-20", { agenda: "x", proceedings: "y" }), lecture(2, "2027-01-27", { agenda: "x" })], "2027-02-01");
    expect(j.session?.id).toBe("s1");
    expect(j.next?.key).toBe("register");
    expect(j.next?.href).toBe("/cohorts/c1/sessions/s1#register");
  });

  it("moves to the next lecture once the last one is finished", () => {
    const j = run([lecture(1, "2027-01-20", { agenda: "x", proceedings: "y", marked: true }), lecture(2, "2027-01-27")], "2027-01-22");
    expect(j.session?.id).toBe("s2");
    expect(j.held).toBe(1);
    expect(j.next?.key).toBe("prepare");
  });

  it("puts feedback owed ahead of waiting for a date", () => {
    const j = run([lecture(1, "2027-01-20", { agenda: "x", proceedings: "y", marked: true }), lecture(2, "2027-01-27", { agenda: "x" })], "2027-01-22", 3);
    expect(j.next?.key).toBe("feedback");
    expect(j.next?.variant).toBe("Many");
    expect(j.next?.count).toBe(3);
  });

  it("asks for the register before completing the plan of a lecture already held", () => {
    const j = run([lecture(1, "2026-10-13")], "2026-12-16");
    expect(j.next?.key).toBe("register");
    const later = run([lecture(1, "2026-10-13", { marked: true, proceedings: "y" })], "2026-12-16");
    expect(later.next?.key).toBe("prepare");
    expect(later.next?.variant).toBe("Held");
  });

  it("does not call a cohort without lectures finished: it says where they are scheduled", () => {
    const j = run([lecture(0, "2027-01-10", { kind: "induction" })], "2027-01-01");
    expect(j.total).toBe(0);
    expect(j.next?.key).toBe("schedule");
    expect(j.next?.href).toBe("/cohorts/c1/plan");
  });

  it("leaves out inductions and summatives, and finishes when everything is done", () => {
    const done = { agenda: "x", proceedings: "y", marked: true };
    const j = run([lecture(0, "2027-01-10", { kind: "induction" }), lecture(1, "2027-01-20", done), lecture(9, "2027-02-01", { kind: "summative" })], "2027-03-01");
    expect(j.total).toBe(1);
    expect(j.next).toBeNull();
  });
});
