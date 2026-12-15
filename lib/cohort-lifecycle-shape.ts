/**
 * Heidi's learner life cycle (job sheet D99, her specification of 3 December
 * 2026): the cohort's stage and each learner's status flags, worked out from
 * facts. Pure, and importing nothing, so the rules can be tested on their own
 * and a screen in the browser can use the names. The facts are gathered in
 * lib/cohort-lifecycle.ts.
 */

/** The cohort's stages, in order (her section 2). */
export const COHORT_STAGES = [
  "draft",
  "pending_setup",
  "ready_for_induction",
  "active",
  "eisa_prep",
  "awaiting_eisa",
  "completed",
  "archived",
] as const;
export type CohortStage = (typeof COHORT_STAGES)[number] | "cancelled";

/** How long before the EISA its registration is due: her 90-day milestone. */
export const EISA_LEAD_DAYS = 90;

/** A formative overdue or failed this many times puts a learner at risk (her section 3). */
export const AT_RISK_COUNT = 2;

/** Hours after a due date before the missed submission is reported (her trigger 2). */
export const OVERDUE_GRACE_HOURS = 48;

/** The six flags a learner carries (her section 3). */
export type EnrolmentFlag = "pending_data" | "internal_enrolled" | "qcto_submitted" | "qcto_registered";
export type InductionFlag = "pending" | "attended" | "missed_rescheduled" | "missed";
export type StandingFlag = "on_track" | "behind_schedule" | "at_risk";
export type EligibilityFlag = "not_eligible" | "eligible" | "registration_submitted" | "registered";
export type MockFlag = "not_attempted" | "needs_remediation" | "ready";
export type OutcomeFlag = "pending" | "competent" | "not_yet_competent" | "dropped_out";

export type LearnerFlags = {
  enrolment: EnrolmentFlag;
  induction: InductionFlag;
  standing: StandingFlag;
  eligibility: EligibilityFlag;
  mock: MockFlag;
  outcome: OutcomeFlag;
};

/** Whether a flag is good, needs watching, or is a problem: the colour it is shown in. */
export type Tone = "good" | "watch" | "problem" | "neutral";

export const FLAG_TONE: Record<string, Tone> = {
  pending_data: "problem",
  internal_enrolled: "watch",
  qcto_submitted: "watch",
  qcto_registered: "good",
  pending: "neutral",
  attended: "good",
  missed_rescheduled: "watch",
  missed: "problem",
  on_track: "good",
  behind_schedule: "watch",
  at_risk: "problem",
  not_eligible: "neutral",
  eligible: "watch",
  registration_submitted: "watch",
  registered: "good",
  not_attempted: "neutral",
  needs_remediation: "problem",
  ready: "good",
  competent: "good",
  not_yet_competent: "problem",
  dropped_out: "neutral",
};

/** The position of one learner on one piece of work, as the assessment grid holds it. */
export type WorkCell = {
  purpose: string;
  dueOn: string | null;
  status: string;
};

const NOT_HANDED_IN = new Set(["not_started", "draft", "absent", "absent_first_attempt"]);
const FAILED = new Set(["not_yet_competent", "remediation", "redo"]);

/**
 * Academic standing: at risk once two or more formatives are overdue or
 * failed; behind schedule with one; otherwise on track.
 */
export function standingOf(cells: WorkCell[], today: string): { standing: StandingFlag; overdue: number; failed: number } {
  let overdue = 0;
  let failed = 0;
  for (const cell of cells) {
    if (cell.purpose !== "formative") continue;
    if (FAILED.has(cell.status)) failed += 1;
    else if (cell.dueOn && cell.dueOn < today && NOT_HANDED_IN.has(cell.status)) overdue += 1;
  }
  const count = overdue + failed;
  return { standing: count >= AT_RISK_COUNT ? "at_risk" : count === 1 ? "behind_schedule" : "on_track", overdue, failed };
}

/** Eligible for the EISA once every summative is competent; then entered, then confirmed. */
export function eligibilityOf(cells: WorkCell[], registration: string | null): EligibilityFlag {
  if (registration === "confirmed") return "registered";
  if (registration === "submitted") return "registration_submitted";
  const summatives = cells.filter((cell) => cell.purpose === "summative");
  return summatives.length > 0 && summatives.every((cell) => cell.status === "competent") ? "eligible" : "not_eligible";
}

export function mockOf(score: number | null, passMark: number): MockFlag {
  if (score === null) return "not_attempted";
  return score >= passMark ? "ready" : "needs_remediation";
}

export function outcomeOf(finalOutcome: string | null, left: boolean): OutcomeFlag {
  if (left) return "dropped_out";
  if (finalOutcome === "competent" || finalOutcome === "not_yet_competent") return finalOutcome;
  return "pending";
}

/**
 * The learner's enrolment: data still missing for the LEISA; enrolled on the
 * platform; submitted to the QCTO; acknowledged by it.
 */
export function enrolmentOf(input: { dataMissing: boolean; qcto: "submitted" | "acknowledged" | null }): EnrolmentFlag {
  if (input.qcto === "acknowledged") return "qcto_registered";
  if (input.qcto === "submitted") return "qcto_submitted";
  return input.dataMissing ? "pending_data" : "internal_enrolled";
}

/**
 * The learner's induction: present at one; absent with another still to
 * come; absent with none to come; or not yet held.
 */
export function inductionOf(
  sessions: { date: string; registerTaken: boolean; status: string | null }[],
  today: string,
): InductionFlag {
  if (sessions.some((one) => one.status === "present")) return "attended";
  const missed = sessions.some((one) => one.registerTaken && one.status !== null && one.status !== "present");
  if (!missed) return "pending";
  return sessions.some((one) => one.date >= today && !one.registerTaken) ? "missed_rescheduled" : "missed";
}

/** Whether the EISA is within its 90 days and not yet sat, and how many days remain. */
export function eisaCountdown(eisaDate: string | null, today: string): { due: boolean; sat: boolean; days: number | null } {
  if (!eisaDate) return { due: false, sat: false, days: null };
  const days = Math.round((Date.parse(`${eisaDate}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
  const sat = days < 0;
  return { due: !sat && days <= EISA_LEAD_DAYS, sat, days };
}

/** What the stage is worked out from. */
export type StageFacts = {
  cancelled: boolean;
  archived: boolean;
  paid: boolean;
  /** A programme the QCTO must be told about: one that is, or belongs to, a qualification. */
  qctoRequired: boolean;
  learners: number;
  expected: number | null;
  /** Every learner on the cohort submitted to the QCTO (or acknowledged). */
  qctoSubmitted: boolean;
  planned: boolean;
  sessions: boolean;
  activated: boolean;
  eisaDue: boolean;
  eisaSat: boolean;
  eligible: number;
  /** Of those eligible (or entered), how many are confirmed for the EISA. */
  registeredConfirmed: number;
  /** Of those entered for the EISA, how many have sat the mock. */
  mockDone: number;
  entered: number;
  outcomes: number;
};

export type GateKey = "payment" | "learners" | "qcto" | "plan" | "sessions";
export type Gate = { key: GateKey; ok: boolean };

/**
 * What must hold before the cohort can be activated (her section 4.2: payment
 * verified, QCTO registration confirmed, schedule published), with the
 * learners all enrolled (section 2). The QCTO's gate applies only to a
 * programme the QCTO is told about, so a provider running other training is
 * not held by a rule it does not use.
 */
export function activationGates(facts: StageFacts): Gate[] {
  const gates: Gate[] = [
    { key: "payment", ok: facts.paid },
    { key: "learners", ok: facts.learners > 0 && (facts.expected === null || facts.learners >= facts.expected) },
  ];
  if (facts.qctoRequired) gates.push({ key: "qcto", ok: facts.learners > 0 && facts.qctoSubmitted });
  gates.push({ key: "plan", ok: facts.planned }, { key: "sessions", ok: facts.sessions });
  return gates;
}

/**
 * The cohort's stage (her section 2). Draft until the payment is recorded;
 * setting up until every gate to activation holds; ready for induction until
 * somebody activates it; active; preparing for the EISA once its 90 days are
 * open and the entries are confirmed; awaiting the EISA once those entered
 * have sat the mock; completed once every learner's outcome is recorded;
 * archived once its evidence is.
 */
export function stageOf(facts: StageFacts): CohortStage {
  if (facts.cancelled) return "cancelled";
  if (facts.archived) return "archived";
  if (facts.learners > 0 && facts.outcomes >= facts.learners) return "completed";
  if (facts.activated) {
    const entered = facts.entered > 0 && facts.registeredConfirmed >= facts.entered;
    if ((facts.eisaDue || facts.eisaSat) && entered) {
      return facts.mockDone >= facts.entered ? "awaiting_eisa" : "eisa_prep";
    }
    return "active";
  }
  if (!facts.paid) return "draft";
  return activationGates(facts).every((gate) => gate.ok) ? "ready_for_induction" : "pending_setup";
}

/** Whether the cohort can be activated now. */
export function canActivate(facts: StageFacts): boolean {
  return !facts.cancelled && !facts.archived && !facts.activated && activationGates(facts).every((gate) => gate.ok);
}

/** A tracker point, as far as choosing the next one needs it (lib/cohort-lifecycle.ts has the whole type). */
type PointLike = { key: string; state: "done" | "todo" | "overdue" };

/** The cohort step bar's steps (lib/cohort-journey.ts), named here so this file still imports nothing. */
type StepKey = "learners" | "plan" | "sessions" | "induction" | "run" | "eisa" | "archive";

/**
 * Which step of the cohort's bar each tracker point belongs to. The payment
 * belongs to none: it is a finance record, not a step of the cohort (Heidi,
 * 4 December 2026), though activation waits for it.
 */
export const TRACK_STEP: Record<string, StepKey | null> = {
  payment: null,
  learners: "learners",
  leisaData: "learners",
  leisaSubmitted: "learners",
  calendar: "plan",
  sessions: "sessions",
  inductionDated: "induction",
  activate: "induction",
  inductionHeld: "induction",
  learning: "run",
  eisaDate: "eisa",
  entries: "eisa",
  mock: "eisa",
  eisa: "eisa",
  archive: "archive",
};

/**
 * The one next thing for a cohort, shared by its tracker, its step bar and the
 * cohorts list so that they never disagree (Roland, 6 December 2026).
 *
 * Anything overdue comes first. Otherwise the first point still to do, in
 * order, leaving aside three that are not yet due: the learning while it runs
 * (a state, not a task), the EISA's entries, mock and outcomes until its 90
 * days have begun, and the archive until the cohort has ended. With nothing
 * else left, the learning itself.
 */
export function nextPoint<P extends PointLike>(track: P[], when: { eisaOpen: boolean; ended: boolean }): P | null {
  const overdue = track.find((one) => one.state === "overdue");
  if (overdue) return overdue;
  const waiting = (one: P) =>
    one.key === "learning" ||
    (!when.eisaOpen && !when.ended && (one.key === "entries" || one.key === "mock" || one.key === "eisa")) ||
    (!when.ended && one.key === "archive");
  return (
    track.find((one) => one.state === "todo" && !waiting(one)) ??
    track.find((one) => one.state === "todo" && one.key === "learning") ??
    track.find((one) => one.state === "todo") ??
    null
  );
}

/**
 * What has to be done to get past the next point, in the order it is done
 * (Roland, 6 December 2026: "make whatever needs to be done clear, if there is
 * more than one thing put them in numbered steps"). Every point still open up
 * to and including the next one, so "Activate the cohort, overdue" on a cohort
 * with no payment and no learners reads 1. record the payment, 2. add the
 * learners ... and then activate. The learning while it runs is a state, not a
 * step, so it is listed only when it is itself the next thing.
 */
export function stepsToNext<P extends PointLike>(track: P[], next: P | null): P[] {
  if (!next) return [];
  const until = track.findIndex((one) => one.key === next.key);
  if (until < 0) return [next];
  return track.slice(0, until + 1).filter((one) => one.state !== "done" && (one.key !== "learning" || one.key === next.key));
}

/**
 * The cohort's four tabs, as section 4.2 of the lifecycle specification lays
 * out the single-cohort workspace (Roland, 6 December 2026: "Just do the 4.2
 * spreadsheet version"). Each tab is a sheet made of the cohort's existing
 * pages, so nothing a page did is lost; and each tracker point belongs to one
 * tab, so a tab is ticked when its points are done.
 */
export type CohortTab = "setup" | "rollout" | "delivery" | "eisa";
export type CohortSheet =
  | "overview"
  | "learners"
  | "checklist"
  | "plan"
  | "sessions"
  | "induction"
  | "file"
  | "run"
  | "results"
  | "eisa"
  | "monitoring"
  | "archive";

export const COHORT_TABS: { key: CohortTab; sheets: CohortSheet[] }[] = [
  { key: "setup", sheets: ["overview", "learners", "checklist"] },
  { key: "rollout", sheets: ["plan", "sessions", "induction", "file"] },
  { key: "delivery", sheets: ["run", "results"] },
  { key: "eisa", sheets: ["eisa", "monitoring", "archive"] },
];

export const TRACK_TAB: Record<string, CohortTab> = {
  payment: "setup",
  learners: "setup",
  leisaData: "setup",
  leisaSubmitted: "setup",
  calendar: "rollout",
  sessions: "rollout",
  inductionDated: "rollout",
  activate: "rollout",
  inductionHeld: "rollout",
  learning: "delivery",
  eisaDate: "eisa",
  entries: "eisa",
  mock: "eisa",
  eisa: "eisa",
  archive: "eisa",
};

/** The tab a sheet sits under. */
export function tabOf(sheet: CohortSheet): CohortTab {
  return COHORT_TABS.find((tab) => tab.sheets.includes(sheet))?.key ?? "setup";
}

/** Each tab's points done, of how many, and how many are overdue. */
export function tabProgress<P extends PointLike>(track: P[]): Record<CohortTab, { done: number; total: number; overdue: number }> {
  return Object.fromEntries(
    COHORT_TABS.map(({ key }) => {
      const points = track.filter((one) => TRACK_TAB[one.key] === key);
      return [
        key,
        {
          done: points.filter((one) => one.state === "done").length,
          total: points.length,
          overdue: points.filter((one) => one.state === "overdue").length,
        },
      ];
    }),
  ) as Record<CohortTab, { done: number; total: number; overdue: number }>;
}

/**
 * Whether each step of the bar is done, read from the tracker: a step is done
 * when every point under it is. A step with no points (the EISA, for training
 * that has none) is done once the cohort file is archived.
 */
export function stepsDone<P extends PointLike>(track: P[]): Record<StepKey, boolean> {
  const steps: StepKey[] = ["learners", "plan", "sessions", "induction", "run", "eisa", "archive"];
  const archived = track.some((one) => one.key === "archive" && one.state === "done");
  return Object.fromEntries(
    steps.map((step) => {
      const points = track.filter((one) => TRACK_STEP[one.key] === step);
      return [step, points.length > 0 ? points.every((one) => one.state === "done") : archived];
    }),
  ) as Record<StepKey, boolean>;
}
