import { describe, expect, it } from "vitest";
import { COHORT_STEPS, eisaWindow, nextStep, type CohortStepKey } from "@/lib/cohort-journey";

const doneOf = (...keys: CohortStepKey[]) =>
  Object.fromEntries(COHORT_STEPS.map((step) => [step, keys.includes(step)])) as Record<CohortStepKey, boolean>;

describe("the cohort's steps follow the learner's life cycle (D96, D99)", () => {
  it("plans the delivery up to the induction, then runs it, with the EISA before the archive", () => {
    expect(COHORT_STEPS).toEqual(["learners", "plan", "sessions", "induction", "run", "eisa", "archive"]);
  });

  it("has no payment step: that is a finance record on its own page (Heidi, 4 December 2026)", () => {
    expect(COHORT_STEPS as readonly string[]).not.toContain("payment");
  });

  it("names the planning steps in order", () => {
    const at = { ended: false };
    expect(nextStep(doneOf(), at)).toBe("learners");
    expect(nextStep(doneOf("learners"), at)).toBe("plan");
    expect(nextStep(doneOf("learners", "plan"), at)).toBe("sessions");
    expect(nextStep(doneOf("learners", "plan", "sessions"), at)).toBe("induction");
    expect(nextStep(doneOf("learners", "plan", "sessions", "induction"), at)).toBe("run");
  });

  it("puts the EISA forward within its 90 days, until it is sat", () => {
    const planned = doneOf("learners", "plan", "sessions", "induction");
    expect(nextStep(planned, { ended: false, eisaDue: true })).toBe("eisa");
    expect(nextStep(doneOf("learners", "plan", "sessions", "induction", "eisa"), { ended: false, eisaDue: false })).toBe("run");
  });

  it("points to the archive once the cohort has ended, and to nothing once archived", () => {
    const planned = doneOf("learners", "plan", "sessions", "induction", "eisa");
    expect(nextStep(planned, { ended: true })).toBe("archive");
    expect(nextStep(doneOf(...COHORT_STEPS), { ended: true })).toBeNull();
  });

  it("opens the EISA window 90 days ahead and closes it once the date has passed", () => {
    expect(eisaWindow(null, "2026-12-04")).toEqual({ due: false, sat: false });
    expect(eisaWindow("2027-03-15", "2026-12-04")).toEqual({ due: false, sat: false });
    expect(eisaWindow("2027-03-04", "2026-12-04")).toEqual({ due: true, sat: false });
    expect(eisaWindow("2026-12-04", "2026-12-04")).toEqual({ due: true, sat: false });
    expect(eisaWindow("2026-12-03", "2026-12-04")).toEqual({ due: false, sat: true });
  });
});
