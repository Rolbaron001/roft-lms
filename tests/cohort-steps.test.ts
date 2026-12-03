import { describe, expect, it } from "vitest";
import { COHORT_STEPS, nextStep, type CohortStepKey } from "@/lib/cohort-journey";

const doneOf = (...keys: CohortStepKey[]) =>
  Object.fromEntries(COHORT_STEPS.map((step) => [step, keys.includes(step)])) as Record<CohortStepKey, boolean>;

describe("the cohort's steps in the order the work is done (D96)", () => {
  it("plans the delivery first, then runs it, with payment after as a record", () => {
    expect(COHORT_STEPS).toEqual(["learners", "plan", "sessions", "run", "payment", "archive"]);
  });

  it("names the planning steps in order", () => {
    const at = { started: false, ended: false };
    expect(nextStep(doneOf(), at)).toBe("learners");
    expect(nextStep(doneOf("learners"), at)).toBe("plan");
    expect(nextStep(doneOf("learners", "plan"), at)).toBe("sessions");
  });

  it("suggests recording payment only before the start; it never stands in front of running it", () => {
    const planned = doneOf("learners", "plan", "sessions");
    expect(nextStep(planned, { started: false, ended: false })).toBe("payment");
    expect(nextStep(planned, { started: true, ended: false })).toBe("run");
    expect(nextStep(doneOf("learners", "plan", "sessions", "payment"), { started: false, ended: false })).toBe("run");
  });

  it("points to the archive once the cohort has ended, and to nothing once archived", () => {
    const planned = doneOf("learners", "plan", "sessions", "payment");
    expect(nextStep(planned, { started: true, ended: true })).toBe("archive");
    expect(nextStep(doneOf(...COHORT_STEPS), { started: true, ended: true })).toBeNull();
  });
});
