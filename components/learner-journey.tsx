import Link from "next/link";
import { guided, pageLocale } from "@/lib/request";
import type { Translate } from "@/lib/i18n";
import { AttentionMascot } from "./tenant-illustration";
import { finalLabelKey, nextUnitStep, stepHref, type LearnerStage, type UnitStep } from "@/lib/learner-journey-shape";
import type { LearnerJourneyCard } from "@/lib/learner-journey";

type Key = Parameters<Translate>[0];

/**
 * The one next thing in a study unit, at the top of its page (D137): the
 * workbooks and assessments sit below the theory guide's reader, so a learner
 * had to scroll past the whole guide to find what to do. The mascot names the
 * step with its number and a button straight to it; a finished unit points at
 * the next one; a unit waiting to be released says what for.
 */
export async function UnitNextStep({
  steps,
  enrolmentId,
  nextUnit,
  programmeHref,
}: {
  steps: UnitStep[];
  enrolmentId: string;
  /** The next study unit to work on, once this one is finished. */
  nextUnit: { code: string; href: string } | null;
  programmeHref: string;
}) {
  if (steps.length === 0 || !(await guided())) return null;
  const { t, day } = await pageLocale();
  const next = nextUnitStep(steps);
  const finished = steps.filter((step) => !step.optional).every((step) => step.state === "done");
  const blocked = steps.find((step) => !step.open && step.state !== "done") ?? null;

  let text: React.ReactNode;
  let button: { href: string; label: string } | null = null;
  if (next) {
    text = (
      <>
        <span className="block text-xs font-semibold uppercase tracking-wide text-[var(--brand-primary)]">{t(`learn.category.${next.category}` as Key)}</span>
        <span className="font-semibold">{t("lj.unit.next", { position: steps.indexOf(next) + 1, total: steps.length, title: next.title })}</span>
        {next.dueAt ? <span className="text-[var(--muted)]"> {t("lj.unit.due", { date: day(next.dueAt) })}</span> : null}
      </>
    );
    button = { href: stepHref(enrolmentId, next), label: t("lj.unit.open") };
  } else if (finished) {
    text = <span className="font-semibold">{t("lj.unit.finished")}</span>;
    button = nextUnit ? { href: nextUnit.href, label: t("lj.unit.nextUnit", { unit: nextUnit.code }) } : { href: programmeHref, label: t("lj.unit.programme") };
  } else if (blocked) {
    text = <span>{t("lj.unit.waiting", { reason: blocked.blockedBy[0] ?? "" })}</span>;
  } else {
    text = <span>{t("lj.unit.marking")}</span>;
  }

  return (
    <aside aria-label={t("lj.label")} className="flex flex-wrap items-center gap-3 rounded-lg border border-[var(--brand-accent)]/50 bg-[var(--surface)] px-4 py-3">
      <AttentionMascot height={48} />
      <p className="min-w-0 flex-1 text-sm">{text}</p>
      {button ? (
        <Link href={button.href} className="rounded-md bg-[var(--brand-primary)] px-4 py-2 text-sm font-medium text-white hover:opacity-90">
          {button.label} →
        </Link>
      ) : null}
    </aside>
  );
}

/**
 * The learner's programmes, each as its stages from enrolment to certificate
 * (job sheet D137), set out as the facilitator's cohort cards are: numbered,
 * the stage in hand marked, each a link to where it is done. With `mascot`
 * the mascot names the one thing to do now with a button to it; on Home the
 * daily round already does that, so the cards stand alone there.
 */
export async function LearnerJourneyCards({ journeys, mascot = false }: { journeys: LearnerJourneyCard[]; mascot?: boolean }) {
  if (journeys.length === 0) return null;
  const { t, day } = await pageLocale();
  const guide = await guided();

  const label = (j: LearnerJourneyCard, s: LearnerStage) => t((s.key === "final" ? finalLabelKey(j.skillsProgramme) : `lj.${s.key}.label`) as Key);
  const state = (s: LearnerStage) => {
    const values = { ...s.values, date: s.values.date ? day(String(s.values.date)) : "" };
    return t(`lj.${s.key}.${s.variant}` as Key, values);
  };

  const lead = journeys.find((j) => j.next && !j.waiting) ?? journeys.find((j) => j.next) ?? null;

  return (
    <section aria-label={t("lj.label")} className="mb-6 space-y-4">
      {mascot && guide && lead?.next ? (
        <div className="flex gap-4 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <AttentionMascot height={56} />
          <div className="min-w-0 flex-1">
            {lead.waiting ? (
              <>
                <p className="text-base font-bold">{t("lj.upToDate")}</p>
                <p className="mt-1 max-w-3xl text-sm">
                  {label(lead, lead.next)}: {state(lead.next)}
                </p>
              </>
            ) : (
              <>
                <p className="text-xs font-semibold uppercase tracking-wide text-[var(--brand-primary)]">{t("lj.stageOf", { position: lead.stages.indexOf(lead.next) + 1, total: lead.stages.length })}</p>
                <p className="mt-0.5 text-base font-bold">{label(lead, lead.next)}</p>
                <p className="mt-1 max-w-3xl text-sm">{state(lead.next)}</p>
                <Link href={lead.next.href} className="mt-3 inline-block rounded-md bg-[var(--brand-primary)] px-4 py-2 text-sm font-medium text-white hover:opacity-90">
                  {t(`lj.${lead.next.key}.button` as Key)} →
                </Link>
              </>
            )}
          </div>
        </div>
      ) : null}

      <div className={`grid gap-3 ${journeys.length > 1 ? "lg:grid-cols-2" : ""}`}>
        {journeys.map((j) => {
          const done = j.stages.filter((s) => s.done).length;
          const percent = j.unitsTotal ? Math.round((j.unitsDone / j.unitsTotal) * 100) : 0;
          return (
            <div key={j.qualificationId} className="rounded-lg border border-[var(--border)] border-t-4 border-t-[var(--brand-primary)] bg-white p-4">
              {/* The programme's own page already names it and shows its progress. */}
              {mascot ? (
                <div className="flex flex-wrap items-baseline justify-between gap-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">{t("lj.label")}</p>
                  <span className="text-xs text-[var(--muted)]">{t("lj.stagesDone", { done, total: j.stages.length })}</span>
                </div>
              ) : (
                <>
                  <p className="text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">{t("lj.label")}</p>
                  <div className="mt-1 flex flex-wrap items-baseline justify-between gap-3">
                    <Link href={`/learn/qualification/${j.qualificationId}`} className="font-bold text-[var(--brand-primary)] hover:underline">
                      {j.title}
                    </Link>
                    <span className="text-xs text-[var(--muted)]">{t("lj.stagesDone", { done, total: j.stages.length })}</span>
                  </div>
                  {j.cohortName ? <p className="text-xs text-[var(--muted)]">{j.cohortName}</p> : null}
                  <div className="mt-2 flex items-center gap-3">
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--border)]" aria-hidden>
                      <div className="h-full bg-[var(--brand-primary)]" style={{ width: `${percent}%` }} />
                    </div>
                    <span className="shrink-0 text-xs text-[var(--muted)]">{t("lj.unitsDone", { done: j.unitsDone, total: j.unitsTotal })}</span>
                  </div>
                </>
              )}
              <ol className="mt-3 space-y-2 text-sm">
                {j.stages.map((s, i) => {
                  const current = s === j.next;
                  return (
                    <li key={s.key} className={`flex items-start gap-2 rounded-md px-2 py-1 ${current ? "bg-[var(--brand-accent)]/10" : ""}`}>
                      <span
                        aria-hidden
                        className={`mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ${
                          s.done ? "bg-[var(--success)] text-white" : current ? "bg-[var(--brand-primary)] text-white" : "border border-[var(--border)] text-[var(--muted)]"
                        }`}
                      >
                        {s.done ? "✓" : i + 1}
                      </span>
                      <span className="min-w-0 flex-1">
                        <Link href={s.href} aria-current={current ? "step" : undefined} className={current ? "font-semibold text-[var(--brand-primary)] hover:underline" : s.done ? "text-[var(--muted)] hover:underline" : "hover:underline"}>
                          {label(j, s)}
                        </Link>
                        <span className="block text-xs text-[var(--muted)]">{state(s)}</span>
                      </span>
                      {current && !s.waiting && !(mascot && guide) ? (
                        <Link href={s.href} className="shrink-0 rounded-md bg-[var(--brand-primary)] px-2.5 py-1 text-xs font-medium text-white hover:opacity-90">
                          {t(`lj.${s.key}.button` as Key)} →
                        </Link>
                      ) : null}
                    </li>
                  );
                })}
              </ol>
            </div>
          );
        })}
      </div>
    </section>
  );
}
