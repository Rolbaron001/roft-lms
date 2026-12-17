/**
 * The learner's way through a programme, from enrolment to certificate (job
 * sheet D137, 17 December 2026). Roland, 16 December: every role's screens
 * get the cohort pattern, "numbered steps with a clear start and end", the
 * mascot saying what to do next and "buttons take you quickly to what you
 * need to do".
 *
 * Six stages, in the order of Heidi's learner life cycle (D99): enrol,
 * induction, the study units, the Statement of Results, the final external
 * assessment and the certificate. Each is worked out from the records, so a
 * stage is done when the record says so, never when somebody ticks it. A
 * stage that waits on the provider or on a date says so and does not hold
 * the learner back from work they can do now.
 *
 * Pure, and imports nothing, so a page can use it without the database.
 */

export type LearnerStageKey = "enrol" | "induction" | "units" | "statement" | "final" | "certificate";

/**
 * A stage, as catalogue keys rather than words: the screen says it in the
 * reader's language (lj.<key>.label, lj.<key>.<variant>, lj.<key>.button).
 */
export type LearnerStage = {
  key: LearnerStageKey;
  done: boolean;
  /** Waiting on the provider or a date, not on the learner. */
  waiting: boolean;
  variant: string;
  href: string;
  values: Record<string, string | number>;
};

export type JourneyUnit = {
  id: string;
  code: string;
  title: string;
  state: "completed" | "in_progress" | "open" | "waiting_cohort" | "waiting_release" | "not_enrolled";
  enrolmentId: string | null;
};

export type JourneyFacts = {
  qualificationId: string;
  /** A skills programme ends in a FISA, everything else in an EISA. */
  skillsProgramme: boolean;
  /** Questions still unanswered on the enrolment form. */
  formOutstanding: number;
  /** Enrolment documents not yet supplied. */
  documentsMissing: number;
  /** Null when the learner is on no cohort, which has no induction of its own. */
  induction: { date: string | null; attendance: "present" | "absent" | "excused" | null } | null;
  units: JourneyUnit[];
  /** The next open step of the study unit in hand, where there is one. */
  nextStep: { title: string; href: string } | null;
  /** A released, unrevoked Statement of Results for the whole programme. */
  statementReleased: boolean;
  final: { date: string | null; candidateNumber: string | null; outcome: string | null };
  certificate: { number: string; awardedOn: string; handedOverOn: string | null } | null;
  today: string;
};

export type LearnerJourney = {
  qualificationId: string;
  stages: LearnerStage[];
  /** The stage to act on now; null when the whole programme is finished. */
  next: LearnerStage | null;
  /** True when the next stage is waiting on someone else or on a date. */
  waiting: boolean;
  unitsDone: number;
  unitsTotal: number;
  /** The study unit in hand, for the card's second line. */
  unit: JourneyUnit | null;
};

export function learnerJourney(facts: JourneyFacts): LearnerJourney {
  const { today } = facts;
  const qualificationHref = `/learn/qualification/${facts.qualificationId}`;
  const stages: LearnerStage[] = [];

  // 1. The enrolment form and documents: the learner's own, and the record of enrolment.
  const enrolDone = facts.formOutstanding === 0 && facts.documentsMissing === 0;
  stages.push({
    key: "enrol",
    done: enrolDone,
    waiting: false,
    variant: enrolDone ? "done" : facts.formOutstanding > 0 ? (facts.formOutstanding === 1 ? "formOne" : "formMany") : facts.documentsMissing === 1 ? "documentOne" : "documentMany",
    href: "/enrolment-form",
    values: { count: facts.formOutstanding > 0 ? facts.formOutstanding : facts.documentsMissing },
  });

  // 2. Induction: the cohort's opening session, or the learner's own.
  if (facts.induction) {
    const { date, attendance } = facts.induction;
    const attended = attendance === "present" || attendance === "excused";
    const held = Boolean(date && date < today);
    const stage: LearnerStage = { key: "induction", done: false, waiting: false, variant: "", href: "/my-calendar", values: { date: date ?? "" } };
    if (attended || (held && attendance === null)) Object.assign(stage, { done: true, variant: "done" });
    else if (!date) Object.assign(stage, { waiting: true, variant: "notDated" });
    else if (date > today) Object.assign(stage, { waiting: true, variant: "later" });
    else if (date === today) Object.assign(stage, { variant: "today" });
    // Missed: a catch-up is the provider's to arrange, so it waits on them.
    else Object.assign(stage, { waiting: true, variant: "missed" });
    stages.push(stage);
  }

  // 3. The study units, the one in hand first.
  const enrolled = facts.units.filter((unit) => unit.state !== "not_enrolled");
  const unitsDone = facts.units.filter((unit) => unit.state === "completed").length;
  const unit = facts.units.find((one) => one.state !== "completed") ?? null;
  const unitsStage: LearnerStage = { key: "units", done: false, waiting: false, variant: "", href: qualificationHref, values: { done: unitsDone, total: facts.units.length, unit: unit ? unit.code : "", step: "" } };
  if (facts.units.length > 0 && unitsDone === facts.units.length) Object.assign(unitsStage, { done: true, variant: "done" });
  else if (facts.nextStep) Object.assign(unitsStage, { variant: "next", href: facts.nextStep.href, values: { ...unitsStage.values, step: facts.nextStep.title } });
  else if (!unit || unit.state === "not_enrolled" || enrolled.length === 0) Object.assign(unitsStage, { waiting: true, variant: "notEnrolled" });
  else if (unit.state === "waiting_cohort" || unit.state === "waiting_release") Object.assign(unitsStage, { waiting: true, variant: unit.state === "waiting_cohort" ? "waitingCohort" : "waiting", href: unit.enrolmentId ? `/learn/${unit.enrolmentId}` : qualificationHref });
  // Everything open in the unit is handed in; it waits for marking.
  else Object.assign(unitsStage, { waiting: true, variant: "marking", href: unit.enrolmentId ? `/learn/${unit.enrolmentId}` : qualificationHref });
  stages.push(unitsStage);

  // 4. The Statement of Results, issued by the provider once the units are assessed and moderated.
  stages.push({
    key: "statement",
    done: facts.statementReleased,
    waiting: !facts.statementReleased,
    variant: facts.statementReleased ? "done" : "waiting",
    href: facts.statementReleased ? "/#statements" : qualificationHref,
    values: {},
  });

  // 5. The final external assessment: the EISA, or a skills programme's FISA.
  const final = facts.final;
  const finalStage: LearnerStage = { key: "final", done: false, waiting: true, variant: "notSet", href: "/my-calendar", values: { date: final.date ?? "", number: final.candidateNumber ?? "" } };
  if (final.outcome) Object.assign(finalStage, { done: true, waiting: false, variant: final.outcome === "competent" ? "competent" : "notYet" });
  else if (final.date === today) Object.assign(finalStage, { waiting: false, variant: final.candidateNumber ? "todayNumber" : "today" });
  else if (final.date && final.date > today) Object.assign(finalStage, { variant: final.candidateNumber ? "dateNumber" : "date" });
  else if (final.date) Object.assign(finalStage, { variant: "awaitingResult" });
  stages.push(finalStage);

  // 6. The certificate, from the QCTO.
  const certificate = facts.certificate;
  stages.push({
    key: "certificate",
    done: Boolean(certificate),
    waiting: !certificate,
    variant: certificate ? (certificate.handedOverOn ? "handedOver" : "awarded") : "waiting",
    href: qualificationHref,
    values: { number: certificate?.number ?? "", date: certificate?.handedOverOn ?? certificate?.awardedOn ?? "" },
  });

  const open = stages.filter((stage) => !stage.done);
  // Work the learner can do comes before a stage waiting on someone else.
  const next = open.find((stage) => !stage.waiting) ?? open[0] ?? null;
  return { qualificationId: facts.qualificationId, stages, next, waiting: Boolean(next?.waiting), unitsDone, unitsTotal: facts.units.length, unit };
}

/**
 * The label key for the final assessment stage: the regulator's own name for
 * it, an EISA for a qualification and a FISA for a skills programme.
 */
export function finalLabelKey(skillsProgramme: boolean): "lj.final.labelEisa" | "lj.final.labelFisa" {
  return skillsProgramme ? "lj.final.labelFisa" : "lj.final.labelEisa";
}

/** A study unit's step, as much of the spine's StepView as the next-step choice reads. */
export type UnitStep = {
  id: string;
  kind: string;
  category: string;
  title: string;
  targetId: string;
  hasPaper: boolean;
  open: boolean;
  state: "not_started" | "in_progress" | "done";
  optional: boolean;
  blockedBy: string[];
  dueAt: Date | null;
};

/**
 * Where a step is done: a workbook or summative on its own page, the theory
 * guide in the unit's reader, anything else at its line in the unit's list.
 */
export function stepHref(enrolmentId: string, step: UnitStep): string {
  if (step.kind === "assessment") return step.hasPaper ? `/learn/${enrolmentId}/paper/${step.targetId}` : `/learn/${enrolmentId}/assessment/${step.targetId}`;
  if (step.category === "theory_guide") return `/learn/${enrolmentId}?doc=${step.targetId}#reader`;
  return `/learn/${enrolmentId}#step-${step.id}`;
}

/**
 * The next thing to do in a study unit: the first open step not yet done,
 * required steps before optional ones. Null when nothing is open.
 */
export function nextUnitStep(steps: UnitStep[]): UnitStep | null {
  const open = steps.filter((step) => step.open && step.state !== "done");
  return open.find((step) => !step.optional) ?? open[0] ?? null;
}
