/**
 * The employer's way through a cohort's evidentiary checklist (job sheet
 * D137, 17 December 2026). The cohort contact (the employer's SDF or project
 * manager, D130) had one long list of every document, the provider's own
 * among them, and nothing saying what to do first. Roland, 16 December:
 * "numbered steps with a clear start and end", the mascot saying what to do
 * next and a button straight to it.
 *
 * Five stages in the order the provider's document asks for them: the
 * employer's details, the documents due before the cohort starts, those due
 * while it runs, those due at completion, and the provider's final check.
 * Each is worked out from the checklist, so a stage is done when its lines
 * are, never when somebody ticks it. Documents not yet due wait for their
 * time and never hold back what is due now.
 *
 * Pure, and imports nothing, so a page can use it without the database.
 */

export type ContactStageKey = "details" | "start" | "during" | "completion" | "check";

export type ContactLine = {
  itemId: string;
  learnerId: string | null;
  title: string;
  learnerName: string | null;
  providedBy: "contact" | "provider";
  due: "at_start" | "during" | "at_completion";
  applies: boolean;
  status: string;
};

export type ContactStage = {
  key: ContactStageKey;
  done: boolean;
  /** Not yet due, or waiting on the provider. */
  waiting: boolean;
  /** Phrase sub-key: lj.contact.<key>.<variant>. */
  variant: string;
  href: string;
  /** Lines owed at this stage, and of how many. */
  owed: number;
  total: number;
};

export type ContactJourney = {
  stages: ContactStage[];
  next: ContactStage | null;
  waiting: boolean;
  /** The first line to act on, for the mascot to name. */
  line: ContactLine | null;
  /** Lines the provider returned with a note: always first. */
  returned: number;
};

/** The anchor of a line on the checklist page. */
export function lineAnchor(line: Pick<ContactLine, "itemId" | "learnerId">): string {
  return `line-${line.itemId}-${line.learnerId ?? "cohort"}`;
}

const OWED = new Set(["outstanding", "returned"]);

export function contactJourney(input: {
  lines: ContactLine[];
  header: { employerName?: string; learnership?: string };
  /** The cohort has started, so documents due while it runs are due now. */
  started: boolean;
  /** The cohort has finished, so completion documents are due now. */
  finished: boolean;
  finalised: boolean;
}): ContactJourney {
  const mine = input.lines.filter((line) => line.providedBy === "contact" && line.applies);
  const owed = (due: ContactLine["due"]) => mine.filter((line) => line.due === due && OWED.has(line.status));
  const returned = mine.filter((line) => line.status === "returned");

  const detailsDone = Boolean(input.header.employerName?.trim()) && (input.header.learnership === "yes" || input.header.learnership === "no");
  const stages: ContactStage[] = [
    { key: "details", done: detailsDone, waiting: false, variant: detailsDone ? "done" : "todo", href: "#details", owed: 0, total: 0 },
  ];
  const timed: [ContactStageKey, ContactLine["due"], boolean][] = [
    ["start", "at_start", true],
    ["during", "during", input.started],
    ["completion", "at_completion", input.finished],
  ];
  for (const [key, due, isDue] of timed) {
    const all = mine.filter((line) => line.due === due);
    const left = owed(due);
    const first = left.find((line) => line.status === "returned") ?? left[0];
    const done = left.length === 0;
    stages.push({
      key,
      done,
      waiting: !done && !isDue,
      variant: done ? (all.length === 0 ? "none" : "done") : !isDue ? "later" : left.some((line) => line.status === "returned") ? "returned" : left.length === 1 ? "one" : "many",
      href: first ? `#${lineAnchor(first)}` : "#documents",
      owed: left.length,
      total: all.length,
    });
  }
  stages.push({ key: "check", done: input.finalised, waiting: !input.finalised, variant: input.finalised ? "done" : "waiting", href: "#documents", owed: 0, total: 0 });

  const open = stages.filter((stage) => !stage.done);
  // A document the provider sent back comes before everything else.
  const returnedStage = open.find((stage) => stage.variant === "returned" && !stage.waiting);
  const next = returnedStage ?? open.find((stage) => !stage.waiting) ?? open[0] ?? null;
  const dueOf: Partial<Record<ContactStageKey, ContactLine["due"]>> = { start: "at_start", during: "during", completion: "at_completion" };
  const due = next ? dueOf[next.key] : undefined;
  const left = due ? owed(due) : [];
  const line = left.find((one) => one.status === "returned") ?? left[0] ?? null;
  return { stages, next, waiting: Boolean(next?.waiting), line, returned: returned.length };
}
