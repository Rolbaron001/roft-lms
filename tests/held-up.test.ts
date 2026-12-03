/**
 * Whose move it is when a learner cannot open the next step (Roland, 3
 * December 2026): waiting for unfinished earlier work is the ordinary course
 * of a programme; waiting for material nobody has released is the provider's
 * problem; a step that closed unfinished is the learner's risk.
 */
import { describe, expect, it } from "vitest";
import { missedAClosedStep, waitingOnProvider, type HoldReason } from "@/lib/spine";

const held = (...heldBy: HoldReason[]) => ({ heldBy });

describe("who a learner is waiting on", () => {
  it("does not count unfinished earlier work, a future date or the checklist as a problem", () => {
    for (const reasons of [["prerequisite"], ["date"], ["checklist"], ["prerequisite", "release"]] as HoldReason[][]) {
      expect(waitingOnProvider(held(...reasons))).toBe(false);
      expect(missedAClosedStep(held(...reasons))).toBe(false);
    }
  });

  it("puts a learner with nothing left to do but wait for a release on the provider", () => {
    expect(waitingOnProvider(held("release"))).toBe(true);
    expect(waitingOnProvider(held("cohort"))).toBe(true);
  });

  it("marks a learner whose step closed as at risk", () => {
    expect(missedAClosedStep(held("closed"))).toBe(true);
    expect(missedAClosedStep(held("prerequisite", "closed"))).toBe(true);
  });
});
