import { describe, expect, it } from "vitest";
import { COHORT_STEPS, eisaWindow, nextStep, type CohortStepKey } from "@/lib/cohort-journey";
import {
  activationGates,
  canActivate,
  eligibilityOf,
  enrolmentOf,
  inductionOf,
  mockOf,
  nextPoint,
  outcomeOf,
  stageOf,
  standingOf,
  stepsDone,
  stepsToNext,
  TRACK_STEP,
  type StageFacts,
} from "@/lib/cohort-lifecycle-shape";

const facts = (over: Partial<StageFacts> = {}): StageFacts => ({
  cancelled: false,
  archived: false,
  paid: true,
  qctoRequired: true,
  learners: 25,
  expected: 25,
  qctoSubmitted: true,
  planned: true,
  sessions: true,
  activated: false,
  eisaDue: false,
  eisaSat: false,
  eligible: 0,
  registeredConfirmed: 0,
  mockDone: 0,
  entered: 0,
  outcomes: 0,
  ...over,
});

describe("Heidi's cohort stages (D99, section 2)", () => {
  it("is a draft until the payment is recorded", () => {
    expect(stageOf(facts({ paid: false }))).toBe("draft");
  });

  it("is setting up until every learner is on it and submitted to the QCTO, and the calendar and sessions are in", () => {
    expect(stageOf(facts({ learners: 24 }))).toBe("pending_setup");
    expect(stageOf(facts({ qctoSubmitted: false }))).toBe("pending_setup");
    expect(stageOf(facts({ planned: false }))).toBe("pending_setup");
    expect(stageOf(facts({ sessions: false }))).toBe("pending_setup");
    expect(stageOf(facts())).toBe("ready_for_induction");
  });

  it("holds no QCTO gate for a programme the QCTO is not told about", () => {
    expect(stageOf(facts({ qctoRequired: false, qctoSubmitted: false }))).toBe("ready_for_induction");
    expect(activationGates(facts({ qctoRequired: false })).map((gate) => gate.key)).not.toContain("qcto");
  });

  it("is active once activated, and can be activated only when ready", () => {
    expect(canActivate(facts())).toBe(true);
    expect(canActivate(facts({ paid: false }))).toBe(false);
    expect(canActivate(facts({ activated: true }))).toBe(false);
    expect(stageOf(facts({ activated: true }))).toBe("active");
  });

  it("prepares for the EISA once its 90 days are open and the entries confirmed, then awaits it once the mock is sat", () => {
    const running = { activated: true, eisaDue: true, eligible: 20, entered: 20 };
    expect(stageOf(facts({ ...running, registeredConfirmed: 19 }))).toBe("active");
    expect(stageOf(facts({ ...running, registeredConfirmed: 20 }))).toBe("eisa_prep");
    expect(stageOf(facts({ ...running, registeredConfirmed: 20, mockDone: 20 }))).toBe("awaiting_eisa");
  });

  it("is completed once every outcome is recorded, archived once archived, and cancelled stays cancelled", () => {
    expect(stageOf(facts({ activated: true, outcomes: 25 }))).toBe("completed");
    expect(stageOf(facts({ archived: true }))).toBe("archived");
    expect(stageOf(facts({ cancelled: true, archived: true }))).toBe("cancelled");
  });
});

describe("Heidi's learner flags (D99, section 3)", () => {
  const today = "2026-12-05";
  const formative = (status: string, dueOn: string | null = "2026-11-01") => ({ purpose: "formative", dueOn, status });

  it("puts a learner at risk with two formatives overdue or failed, behind with one", () => {
    expect(standingOf([formative("competent"), formative("submitted")], today).standing).toBe("on_track");
    expect(standingOf([formative("not_started")], today).standing).toBe("behind_schedule");
    expect(standingOf([formative("not_started"), formative("not_yet_competent")], today).standing).toBe("at_risk");
    // Not yet due is not overdue.
    expect(standingOf([formative("not_started", "2026-12-20"), formative("draft", "2026-12-20")], today).standing).toBe("on_track");
  });

  it("makes a learner eligible for the EISA only when every summative is competent", () => {
    const summative = (status: string) => ({ purpose: "summative", dueOn: null, status });
    expect(eligibilityOf([summative("competent"), summative("not_yet_competent")], null)).toBe("not_eligible");
    expect(eligibilityOf([summative("competent"), summative("competent")], null)).toBe("eligible");
    expect(eligibilityOf([], null)).toBe("not_eligible");
    expect(eligibilityOf([], "submitted")).toBe("registration_submitted");
    expect(eligibilityOf([], "confirmed")).toBe("registered");
  });

  it("reads the enrolment from the LEISA and the QCTO's acknowledgement", () => {
    expect(enrolmentOf({ dataMissing: true, qcto: null })).toBe("pending_data");
    expect(enrolmentOf({ dataMissing: false, qcto: null })).toBe("internal_enrolled");
    expect(enrolmentOf({ dataMissing: false, qcto: "submitted" })).toBe("qcto_submitted");
    expect(enrolmentOf({ dataMissing: true, qcto: "acknowledged" })).toBe("qcto_registered");
  });

  it("reads the induction from its registers", () => {
    expect(inductionOf([], today)).toBe("pending");
    expect(inductionOf([{ date: "2026-11-01", registerTaken: true, status: "present" }], today)).toBe("attended");
    expect(inductionOf([{ date: "2026-11-01", registerTaken: true, status: "absent" }], today)).toBe("missed");
    expect(
      inductionOf(
        [
          { date: "2026-11-01", registerTaken: true, status: "absent" },
          { date: "2026-12-10", registerTaken: false, status: null },
        ],
        today,
      ),
    ).toBe("missed_rescheduled");
  });

  it("reads the mock against the pass mark, and the outcome with dropping out", () => {
    expect(mockOf(null, 50)).toBe("not_attempted");
    expect(mockOf(49, 50)).toBe("needs_remediation");
    expect(mockOf(50, 50)).toBe("ready");
    expect(outcomeOf(null, false)).toBe("pending");
    expect(outcomeOf("competent", false)).toBe("competent");
    expect(outcomeOf("competent", true)).toBe("dropped_out");
  });
});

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

describe("one next thing for the tracker, the step bar and the cohorts list (6 December 2026)", () => {
  type P = { key: string; state: "done" | "todo" | "overdue" };
  const track = (states: Record<string, P["state"]>): P[] => Object.entries(states).map(([key, state]) => ({ key, state }));
  const running = { eisaOpen: false, ended: false };

  it("puts anything overdue first", () => {
    const points = track({ payment: "todo", learners: "done", inductionHeld: "overdue", learning: "todo" });
    expect(nextPoint(points, running)?.key).toBe("inductionHeld");
  });

  it("otherwise takes the first to do, payment included", () => {
    expect(nextPoint(track({ payment: "todo", learners: "todo", calendar: "todo" }), running)?.key).toBe("payment");
  });

  it("leaves the EISA's entries, mock and outcomes, and the archive, until they are due", () => {
    const points = track({ learners: "done", eisaDate: "done", entries: "todo", mock: "todo", eisa: "todo", learning: "todo", archive: "todo" });
    expect(nextPoint(points, running)?.key).toBe("learning");
    expect(nextPoint(points, { eisaOpen: true, ended: false })?.key).toBe("entries");
    expect(nextPoint(track({ eisa: "done", learning: "done", archive: "todo" }), { eisaOpen: false, ended: true })?.key).toBe("archive");
  });

  it("asks for the EISA date while the cohort runs", () => {
    expect(nextPoint(track({ learning: "todo", eisaDate: "todo", entries: "todo" }), running)?.key).toBe("eisaDate");
  });

  it("ticks a step of the bar only when every point under it is done", () => {
    const done = stepsDone(track({ learners: "done", leisaData: "todo", calendar: "done", sessions: "done", archive: "todo" }));
    expect(done.learners).toBe(false);
    expect(done.plan).toBe(true);
    expect(done.sessions).toBe(true);
    // No EISA points (training without one): done only once archived.
    expect(done.eisa).toBe(false);
    expect(stepsDone(track({ archive: "done" })).eisa).toBe(true);
    // The payment is no step of the bar.
    expect(TRACK_STEP.payment).toBeNull();
  });

  it("lists what is open up to the next point, in order, as numbered steps (6 December 2026)", () => {
    // Roland's Intake 2: activation overdue, with no payment and no learners.
    const points = track({ payment: "todo", learners: "todo", leisaData: "todo", calendar: "done", sessions: "todo", inductionDated: "todo", activate: "overdue", inductionHeld: "todo", learning: "todo" });
    const next = nextPoint(points, running);
    expect(next?.key).toBe("activate");
    expect(stepsToNext(points, next).map((one) => one.key)).toEqual(["payment", "learners", "leisaData", "sessions", "inductionDated", "activate"]);
  });

  it("is one step when nothing before the next is open, and leaves out the learning unless it is next", () => {
    const ready = track({ payment: "done", activate: "todo", learning: "todo" });
    expect(stepsToNext(ready, nextPoint(ready, running)).map((one) => one.key)).toEqual(["activate"]);
    const late = track({ payment: "done", learning: "todo", entries: "overdue" });
    expect(stepsToNext(late, nextPoint(late, running)).map((one) => one.key)).toEqual(["entries"]);
    expect(stepsToNext(late, null)).toEqual([]);
  });
});
