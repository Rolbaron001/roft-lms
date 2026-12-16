/**
 * The facilitator's journey through a cohort, one lecture at a time (job
 * sheet D136). Roland, 16 December 2026: the facilitator's screens need "a
 * lot of navigation, prompting on what to do, and an orderly step-by-step
 * flow", the way the cohort pages were rebuilt; "Heidi gets stuck just
 * looking at a page. You must prompt, use the mascot. Buttons take you
 * quickly to what you need to do."
 *
 * Every lecture is the same five steps, from preparing to the feedback on
 * the workbook it handed out. The lecture shown is the earliest one whose
 * steps are not finished, so a register left unmarked is never skipped over
 * for the next lecture; when all held lectures are finished it is the next
 * one to be held.
 *
 * Pure, and imports nothing, so a page can use it without the database.
 */

export type JourneySession = {
  id: string;
  date: string;
  startTime: string | null;
  kind: string;
  sequence: number | null;
  title: string | null;
  agenda: string | null;
  proceedings: string | null;
  classStartedAt: Date | null;
  /** Whether any attendance has been recorded. */
  marked: boolean;
  /** Members of the cohort when it was held, so an empty cohort asks for no register. */
  learners: number;
};

export type JourneyStepKey = "schedule" | "prepare" | "hold" | "register" | "proceedings" | "feedback";

/**
 * A step, as catalogue keys rather than words: the screen says it in the
 * reader's language (fj.step.<key>.label, .prompt<Variant>, .button<Variant>).
 * `variant` picks the wording for the case: "held", "today", "later", "one",
 * "many", or "" for the plain one.
 */
export type JourneyStep = {
  key: JourneyStepKey;
  done: boolean;
  variant: "" | "Held" | "Today" | "Later" | "One" | "Many";
  href: string;
  /** Workbooks waiting, for the feedback step's wording. */
  count?: number;
};

export type CohortJourney = {
  cohortId: string;
  /** The lecture the steps are for; null when the cohort has none left. */
  session: JourneySession | null;
  /** Lectures held, of all lectures planned (lectures only, not inductions or walk-ins). */
  held: number;
  total: number;
  steps: JourneyStep[];
  /** The step to do now; null when every lecture is finished. */
  next: JourneyStep | null;
  /** True when the next step is waiting on a date rather than on the facilitator. */
  waiting: boolean;
};

/** The kinds a facilitator teaches and writes a plan for (db/schema/delivery.ts sessionKind). */
const LECTURE_KINDS = new Set(["lecture", "revision"]);

export function isTeachingSession(kind: string): boolean {
  return LECTURE_KINDS.has(kind);
}

function filled(text: string | null): boolean {
  return !!text && text.trim().length > 0;
}

export function cohortJourney(input: {
  cohortId: string;
  sessions: JourneySession[];
  today: string;
  /** Workbooks handed in by this cohort's learners and not yet given feedback. */
  feedbackOwed: number;
  feedbackHref: string;
  /** Where "Hold the session" goes: the classroom or meeting link when there is one. */
  joinHref?: (s: JourneySession) => string | null;
}): CohortJourney {
  const { cohortId, today } = input;
  const base = `/cohorts/${cohortId}/sessions`;
  const lectures = input.sessions.filter((s) => isTeachingSession(s.kind)).sort((a, b) => (a.date + (a.startTime ?? "")).localeCompare(b.date + (b.startTime ?? "")));
  const isHeld = (s: JourneySession) => s.date < today || !!s.classStartedAt;
  // Finished means the whole facilitation plan is there, as a monitoring visit would ask for it.
  const finished = (s: JourneySession) => isHeld(s) && (s.marked || s.learners === 0) && filled(s.proceedings) && filled(s.agenda);
  const held = lectures.filter(isHeld).length;
  const session = lectures.find((s) => isHeld(s) && !finished(s)) ?? lectures.find((s) => !isHeld(s)) ?? null;

  if (!session) {
    const feedback = feedbackStep(input.feedbackOwed, input.feedbackHref);
    // No lectures at all is not "finished": it says where lectures are set up.
    if (lectures.length === 0) {
      const schedule: JourneyStep = { key: "schedule", done: false, variant: "", href: `/cohorts/${cohortId}/plan` };
      return { cohortId, session: null, held, total: 0, steps: [schedule, feedback], next: schedule, waiting: false };
    }
    return { cohortId, session: null, held, total: lectures.length, steps: [feedback], next: feedback.done ? null : feedback, waiting: false };
  }

  const heldNow = isHeld(session);
  const isToday = session.date === today;
  const join = input.joinHref?.(session) ?? null;
  const steps: JourneyStep[] = [
    { key: "prepare", done: filled(session.agenda), variant: heldNow ? "Held" : "", href: `${base}/${session.id}#plan` },
    { key: "hold", done: heldNow, variant: isToday ? "Today" : "Later", href: join ?? `${base}/${session.id}` },
    { key: "register", done: session.marked || session.learners === 0, variant: "", href: `${base}/${session.id}#register` },
    { key: "proceedings", done: filled(session.proceedings), variant: "", href: `${base}/${session.id}#plan` },
    feedbackStep(input.feedbackOwed, input.feedbackHref),
  ];

  // A lecture not yet held: after preparing, the next thing is the date itself.
  // Once a lecture is held, its register and proceedings come before completing the plan.
  const order: JourneyStepKey[] = heldNow ? ["register", "proceedings", "prepare", "feedback"] : ["prepare", "hold", "feedback"];
  let next = order.map((k) => steps.find((s) => s.key === k)!).find((s) => !s.done) ?? null;
  let waiting = false;
  if (next?.key === "hold" && !isToday) waiting = true;
  // Feedback owed on earlier workbooks never hides an unprepared lecture, and never waits behind a future date.
  if (waiting && !steps[4].done) {
    next = steps[4];
    waiting = false;
  }
  return { cohortId, session, held, total: lectures.length, steps, next, waiting };
}

function feedbackStep(owed: number, href: string): JourneyStep {
  return { key: "feedback", done: owed === 0, variant: owed === 1 ? "One" : "Many", href, count: owed };
}
