/**
 * The three kinds of risk to a learner (Heidi, 3 December 2026, job sheet
 * D93): academic, administrative and behavioural. Imports nothing, so a
 * screen can use it.
 *
 * - Academic: missed a step that has closed; a workbook or summative past its
 *   due date and not handed in.
 * - Administrative: once the cohort has started, enrolment documents still not
 *   supplied.
 * - Behavioural: absent from the cohort's last two class sessions.
 *
 * Which administrative and behavioural reasons count is Heidi's to settle; a
 * new reason is one line here and its wording.
 */

export type RiskReason = "closed" | "overdue" | "documents" | "absent";
export type RiskKind = "academic" | "administrative" | "behavioural";

export const RISK_KINDS: readonly RiskKind[] = ["academic", "administrative", "behavioural"];

const KIND_OF: Record<RiskReason, RiskKind> = {
  closed: "academic",
  overdue: "academic",
  documents: "administrative",
  absent: "behavioural",
};

export function riskKind(reason: RiskReason): RiskKind {
  return KIND_OF[reason];
}

/** Academic first, then administrative, then behavioural; names within each. */
export function byKind<T extends { reason: RiskReason; name: string }>(rows: T[]): T[] {
  return [...rows].sort(
    (a, b) => RISK_KINDS.indexOf(riskKind(a.reason)) - RISK_KINDS.indexOf(riskKind(b.reason)) || a.name.localeCompare(b.name, "en-GB"),
  );
}
