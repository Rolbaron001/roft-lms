import Link from "next/link";
import { guided, pageLocale } from "@/lib/request";
import type { Translate } from "@/lib/i18n";
import type { ChecklistView } from "@/lib/cohort-checklist";
import { contactJourney } from "@/lib/contact-journey-shape";
import { AttentionMascot } from "./tenant-illustration";

type Key = Parameters<Translate>[0];

/**
 * The employer's checklist as numbered stages (job sheet D137), above the
 * list itself: the mascot names the one thing to do now with a button that
 * goes to the line on the page, and the five stages show how far along the
 * cohort's documents are, from the employer's details to the provider's
 * final check.
 */
export async function ContactJourney({ view, today }: { view: ChecklistView; today: string }) {
  const { t } = await pageLocale();
  const guide = await guided();
  const header = view.checklist.header ?? {};
  const started = view.cohort.status === "running" || view.cohort.status === "finished" || view.cohort.startDate <= today;
  const journey = contactJourney({
    lines: view.lines,
    header,
    started,
    finished: view.cohort.status === "finished",
    finalised: view.checklist.finalisedAt !== null,
  });
  const state = (key: string, variant: string, values: Record<string, string | number> = {}) => t(`lj.contact.${key}.${variant}` as Key, values);
  const next = journey.next;

  return (
    <section aria-label={t("lj.contact.label")} className="mb-6 space-y-3">
      {guide && next ? (
        <div className="flex gap-4 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <AttentionMascot height={56} />
          <div className="min-w-0 flex-1">
            {journey.waiting ? (
              <>
                <p className="text-base font-bold">{t("lj.contact.upToDate")}</p>
                <p className="mt-1 max-w-3xl text-sm">{state(next.key, next.variant, { count: next.owed })}</p>
              </>
            ) : (
              <>
                <p className="text-xs font-semibold uppercase tracking-wide text-[var(--brand-primary)]">{t("lj.stageOf", { position: journey.stages.indexOf(next) + 1, total: journey.stages.length })}</p>
                <p className="mt-0.5 text-base font-bold">{t(`lj.contact.${next.key}.label` as Key)}</p>
                <p className="mt-1 max-w-3xl text-sm">
                  {state(next.key, next.variant, { count: next.owed })}
                  {journey.line ? (
                    <span className="block text-[var(--muted)]">
                      {t("lj.contact.first", { title: journey.line.learnerName ? `${journey.line.title}: ${journey.line.learnerName}` : journey.line.title })}
                    </span>
                  ) : null}
                </p>
                <Link href={next.href} className="mt-3 inline-block rounded-md bg-[var(--brand-primary)] px-4 py-2 text-sm font-medium text-white hover:opacity-90">
                  {t(`lj.contact.${next.key}.button` as Key)} →
                </Link>
              </>
            )}
          </div>
        </div>
      ) : null}

      <ol className="grid gap-2 sm:grid-cols-5">
        {journey.stages.map((stage, index) => {
          const current = stage === next;
          return (
            <li key={stage.key}>
              <Link
                href={stage.href}
                aria-current={current ? "step" : undefined}
                className={`block h-full rounded-md border px-3 py-2 transition hover:border-[var(--brand-primary)] ${
                  current ? "border-[var(--brand-accent)] bg-[var(--brand-accent)]/10" : stage.done ? "border-[var(--success)]/40 bg-[var(--success)]/5" : "border-[var(--border)] bg-[var(--surface)]"
                }`}
              >
                <p className="flex items-center gap-1.5 text-sm font-medium">
                  <span
                    aria-hidden
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs ${
                      stage.done ? "bg-[var(--success)]/20 text-[var(--success)]" : current ? "bg-[var(--brand-accent)] text-white" : "border border-[var(--border)] text-[var(--muted)]"
                    }`}
                  >
                    {stage.done ? "✓" : index + 1}
                  </span>
                  {t(`lj.contact.${stage.key}.label` as Key)}
                </p>
                <p className="mt-0.5 text-xs text-[var(--muted)]">{state(stage.key, stage.variant, { count: stage.owed })}</p>
              </Link>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
