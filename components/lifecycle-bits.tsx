import { FLAG_TONE, type Tone } from "@/lib/cohort-lifecycle-shape";

/**
 * The small marks of the learner life cycle (job sheet D99): a cohort's stage
 * and a learner's flag, each as words with a quiet dot of colour, never as a
 * coloured grid (Roland, 5 December 2026: not the spreadsheet look; Heidi's
 * standing request for restraint). Labels are passed in, so this file stays
 * free of the phrase catalogue and the database.
 */

const DOT: Record<Tone, string> = {
  good: "bg-[var(--success)]",
  watch: "bg-[var(--brand-accent)]",
  problem: "bg-[var(--danger)]",
  neutral: "bg-[var(--muted)]/40",
};

export function FlagMark({ flag, label, tone }: { flag?: string; label: string; tone?: Tone }) {
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <span aria-hidden className={`inline-block h-2 w-2 rounded-full ${DOT[tone ?? FLAG_TONE[flag ?? ""] ?? "neutral"]}`} />
      {label}
    </span>
  );
}

const STAGE_TONE: Record<string, string> = {
  draft: "border-[var(--muted)]/30 text-[var(--muted)]",
  pending_setup: "border-[var(--brand-accent)]/40 text-[var(--brand-accent)]",
  ready_for_induction: "border-[var(--brand-primary)]/40 text-[var(--brand-primary)]",
  active: "border-[var(--success)]/30 text-[var(--success)]",
  eisa_prep: "border-[var(--success)]/30 text-[var(--success)]",
  awaiting_eisa: "border-[var(--success)]/30 text-[var(--success)]",
  completed: "border-[var(--muted)]/30 text-[var(--muted)]",
  archived: "border-[var(--muted)]/30 text-[var(--muted)]",
  cancelled: "border-[var(--muted)]/30 text-[var(--muted)]",
};

export function StageMark({ stage, label }: { stage: string; label: string }) {
  return (
    <span className={`inline-block whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-medium ${STAGE_TONE[stage] ?? STAGE_TONE.draft}`}>
      {label}
    </span>
  );
}

/** A row's edge in the tracker: amber or red (her section 4.1), or nothing. */
export const ALERT_EDGE: Record<string, string> = {
  amber: "border-l-4 border-l-[var(--brand-accent)]",
  red: "border-l-4 border-l-[var(--danger)]",
};
