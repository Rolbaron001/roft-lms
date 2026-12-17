/**
 * The learner's programme, enrolment to certificate (job sheet D137).
 */
import { describe, expect, it } from "vitest";
import { learnerJourney, nextUnitStep, stepHref, type JourneyFacts, type UnitStep } from "@/lib/learner-journey-shape";
import { roundFromDashboard } from "@/lib/daily-round";
import { translator } from "@/lib/i18n";
import { en } from "@/lib/i18n/en";
import { INTRO_ITEMS } from "@/lib/role-intros";

const base: JourneyFacts = {
  qualificationId: "q1",
  skillsProgramme: false,
  formOutstanding: 0,
  documentsMissing: 0,
  induction: { date: "2026-12-01", attendance: "present" },
  units: [
    { id: "u1", code: "SU1", title: "One", state: "completed", enrolmentId: "e1" },
    { id: "u2", code: "SU2", title: "Two", state: "in_progress", enrolmentId: "e2" },
  ],
  nextStep: { title: "Workbook 1", href: "/learn/e2/paper/a1" },
  statementReleased: false,
  final: { date: null, candidateNumber: null, outcome: null },
  certificate: null,
  today: "2026-12-17",
};

const stage = (facts: JourneyFacts, key: string) => learnerJourney(facts).stages.find((one) => one.key === key)!;

describe("the learner's journey", () => {
  it("has six stages in the life cycle's order, numbered from enrolment to certificate", () => {
    expect(learnerJourney(base).stages.map((one) => one.key)).toEqual(["enrol", "induction", "units", "statement", "final", "certificate"]);
  });

  it("points at the study unit's next step while the learner has work", () => {
    const journey = learnerJourney(base);
    expect(journey.next?.key).toBe("units");
    expect(journey.next?.href).toBe("/learn/e2/paper/a1");
    expect(journey.next?.values).toMatchObject({ unit: "SU2", step: "Workbook 1" });
    expect(journey.waiting).toBe(false);
    expect(journey.unitsDone).toBe(1);
  });

  it("asks for the enrolment form first, by what is missing", () => {
    const form = stage({ ...base, formOutstanding: 3, documentsMissing: 2 }, "enrol");
    expect(form).toMatchObject({ done: false, variant: "formMany", values: { count: 3 }, href: "/enrolment-form" });
    expect(stage({ ...base, documentsMissing: 1 }, "enrol").variant).toBe("documentOne");
    expect(learnerJourney({ ...base, documentsMissing: 1 }).next?.key).toBe("enrol");
  });

  it("does not hold the learner back behind something only the provider can do", () => {
    const journey = learnerJourney({ ...base, induction: { date: null, attendance: null } });
    expect(stage({ ...base, induction: { date: null, attendance: null } }, "induction")).toMatchObject({ waiting: true, variant: "notDated" });
    expect(journey.next?.key).toBe("units");
  });

  it("reads the induction from its date and register", () => {
    expect(stage({ ...base, induction: { date: "2026-12-20", attendance: null } }, "induction").variant).toBe("later");
    expect(stage({ ...base, induction: { date: "2026-12-17", attendance: null } }, "induction")).toMatchObject({ variant: "today", waiting: false });
    // Held with no register taken counts as held; marked absent asks for a catch-up.
    expect(stage({ ...base, induction: { date: "2026-12-10", attendance: null } }, "induction").done).toBe(true);
    expect(stage({ ...base, induction: { date: "2026-12-10", attendance: "absent" } }, "induction")).toMatchObject({ done: false, variant: "missed" });
    // No cohort, no induction stage.
    expect(learnerJourney({ ...base, induction: null }).stages.map((one) => one.key)).not.toContain("induction");
  });

  it("says why a study unit waits", () => {
    const waiting = { ...base, nextStep: null, units: [{ ...base.units[1], state: "waiting_release" as const }] };
    expect(stage(waiting, "units")).toMatchObject({ waiting: true, variant: "waiting", href: "/learn/e2" });
    const cohort = { ...base, nextStep: null, units: [{ ...base.units[1], state: "waiting_cohort" as const }] };
    expect(stage(cohort, "units").variant).toBe("waitingCohort");
    const marking = { ...base, nextStep: null };
    expect(stage(marking, "units")).toMatchObject({ waiting: true, variant: "marking" });
  });

  it("carries the final assessment's date and candidate number", () => {
    const later = { ...base, final: { date: "2027-03-01", candidateNumber: "C123", outcome: null } };
    expect(stage(later, "final")).toMatchObject({ variant: "dateNumber", waiting: true, values: { date: "2027-03-01", number: "C123" } });
    expect(stage({ ...base, final: { date: "2026-12-17", candidateNumber: null, outcome: null } }, "final")).toMatchObject({ variant: "today", waiting: false });
    expect(stage({ ...base, final: { date: "2026-11-01", candidateNumber: null, outcome: null } }, "final").variant).toBe("awaitingResult");
    expect(stage({ ...base, final: { date: "2026-11-01", candidateNumber: null, outcome: "competent" } }, "final")).toMatchObject({ done: true, variant: "competent" });
  });

  it("finishes with the certificate", () => {
    const finished: JourneyFacts = {
      ...base,
      units: base.units.map((unit) => ({ ...unit, state: "completed" as const })),
      nextStep: null,
      statementReleased: true,
      final: { date: "2026-11-01", candidateNumber: null, outcome: "competent" },
      certificate: { number: "QCTO-1", awardedOn: "2026-12-01", handedOverOn: "2026-12-10" },
    };
    const journey = learnerJourney(finished);
    expect(journey.stages.every((one) => one.done)).toBe(true);
    expect(journey.next).toBeNull();
    expect(stage(finished, "certificate")).toMatchObject({ variant: "handedOver", values: { number: "QCTO-1", date: "2026-12-10" } });
  });

  it("has a phrase for every stage, state and button, with no house-style breaks", () => {
    const variants: Record<string, string[]> = {
      enrol: ["done", "formOne", "formMany", "documentOne", "documentMany"],
      induction: ["done", "notDated", "later", "today", "missed"],
      units: ["done", "next", "notEnrolled", "waiting", "waitingCohort", "marking"],
      statement: ["done", "waiting"],
      final: ["notSet", "date", "dateNumber", "today", "todayNumber", "awaitingResult", "competent", "notYet", "labelEisa", "labelFisa"],
      certificate: ["waiting", "awarded", "handedOver"],
    };
    for (const [key, list] of Object.entries(variants)) {
      for (const variant of [...list, "button", ...(key === "final" ? [] : ["label"])]) {
        const phrase = (en as Record<string, string>)[`lj.${key}.${variant}`];
        expect(phrase, `lj.${key}.${variant}`).toBeTruthy();
        expect(phrase).not.toMatch(/—|, and /);
        expect(phrase).not.toMatch(/^(And|But) /);
      }
    }
  });
});

describe("the next step in a study unit", () => {
  const step = (over: Partial<UnitStep>): UnitStep => ({ id: "s", kind: "assessment", category: "workbook", title: "Workbook", targetId: "t", hasPaper: true, open: true, state: "not_started", optional: false, blockedBy: [], dueAt: null, ...over });

  it("is the first open step not done, required before optional", () => {
    const steps = [step({ id: "a", state: "done" }), step({ id: "b", optional: true }), step({ id: "c" }), step({ id: "d", open: false })];
    expect(nextUnitStep(steps)?.id).toBe("c");
    expect(nextUnitStep([step({ id: "a", open: false })])).toBeNull();
  });

  it("goes straight to where the step is done", () => {
    expect(stepHref("e", step({ targetId: "p" }))).toBe("/learn/e/paper/p");
    expect(stepHref("e", step({ targetId: "q", hasPaper: false }))).toBe("/learn/e/assessment/q");
    expect(stepHref("e", step({ kind: "document", category: "theory_guide", targetId: "g" }))).toBe("/learn/e?doc=g#reader");
    expect(stepHref("e", step({ id: "x", kind: "lesson", category: "lesson" }))).toBe("/learn/e#step-x");
  });
});

describe("the learner's round and introduction", () => {
  it("has a carry-on step, so open work never reads as nothing waiting", () => {
    const t = translator("en");
    const round = roundFromDashboard(
      { role: "learner", tiles: [{ key: "continue", count: 2, label: "Open to work on", detail: "Workbook 1", open: "Carry on", href: "/learn/e/paper/p", tone: "plain" }], main: [], side: [] },
      t,
      "Learner",
      [],
    )!;
    const carryOn = round.steps.find((one) => one.key === "continue")!;
    expect(carryOn).toMatchObject({ done: false, href: "/learn/e/paper/p", action: "Carry on" });
  });

  it("numbers the learner's introduction in the order of the programme card", () => {
    expect(INTRO_ITEMS.learner.filter((one) => one.numbered).map((one) => one.key)).toEqual(["enrolForm", "myCalendar", "studyUnits", "results"]);
  });
});
