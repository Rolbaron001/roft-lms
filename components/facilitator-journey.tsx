import Link from "next/link";
import { pageLocale } from "@/lib/request";
import type { Translate } from "@/lib/i18n";
import { AttentionMascot } from "./tenant-illustration";
import type { CohortJourney, JourneySession, JourneyStep, JourneyStepKey } from "@/lib/facilitator-journey-shape";

type Journey = CohortJourney & { cohortName: string };
type Key = Parameters<Translate>[0];

/** What comes first when several cohorts each have a next step. */
const URGENCY: Record<JourneyStepKey, number> = { hold: 0, register: 1, proceedings: 2, feedback: 3, prepare: 4, schedule: 5 };

export function mostPressing(journeys: Journey[]): Journey | null {
  const open = journeys.filter((j) => j.next && !j.waiting);
  const rank = (j: Journey) => URGENCY[j.next!.key] * 100000 + (j.session ? Number(j.session.date.replace(/-/g, "")) % 100000 : 0);
  return open.sort((a, b) => rank(a) - rank(b))[0] ?? null;
}

/**
 * The facilitator's home, the way a cohort's pages are set out (job sheet
 * D136): the mascot names the one thing to do now with a button to it; each
 * cohort shows which lecture it is on, how far through it is and the five
 * steps of that lecture, each a link; two shortcuts go straight to the
 * facilitator's two everyday jobs. The words are the catalogue's (fj.*).
 */
export async function FacilitatorJourney({ journeys, mascot = true }: { journeys: Journey[]; mascot?: boolean }) {
  if (journeys.length === 0) return null;
  const { t, day } = await pageLocale();
  const lectureName = (s: Pick<JourneySession, "title" | "kind" | "sequence">) => {
    if (s.title) return s.title;
    const kind = t(`session.kind.${s.kind}` as Key);
    return s.sequence ? `${kind} ${s.sequence}` : kind;
  };
  const words = (j: Journey, s: JourneyStep) => {
    const session = j.session;
    const params = {
      lecture: session ? lectureName(session) : "",
      date: session ? day(session.date) : "",
      time: session?.startTime ?? "",
      count: s.count ?? 0,
    };
    return {
      label: t(`fj.step.${s.key}.label` as Key),
      prompt: t(`fj.step.${s.key}.prompt${s.variant}` as Key, params),
      button: t(`fj.step.${s.key}.button${s.variant === "One" || s.variant === "Many" ? "" : s.variant}` as Key),
    };
  };

  const first = mostPressing(journeys);
  const soonest = journeys.filter((j) => j.session).sort((a, b) => a.session!.date.localeCompare(b.session!.date))[0];
  // The two everyday jobs, except where the main button already goes.
  const shortcuts = soonest?.session
    ? [
        { href: `/cohorts/${soonest.cohortId}/sessions/${soonest.session.id}#plan`, label: t("fj.writePlan") },
        { href: `/cohorts/${soonest.cohortId}/sessions/${soonest.session.id}`, label: t("fj.holdSession") },
      ].filter((s) => s.href !== first?.next?.href)
    : [];
  const lead = first?.next ? words(first, first.next) : null;

  return (
    <section aria-label={t("fj.label")} className="mb-6 space-y-4">
      <div className="flex gap-4 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
        {mascot ? <AttentionMascot height={56} /> : null}
        <div className="min-w-0 flex-1">
          {first?.next && lead ? (
            <>
              <p className="text-xs font-semibold uppercase tracking-wide text-[var(--brand-primary)]">
                {first.cohortName}
                {first.session ? ` · ${lectureName(first.session)}` : ""}
              </p>
              <p className="mt-0.5 text-base font-bold">{lead.label}</p>
              <p className="mt-1 max-w-3xl text-sm">{lead.prompt}</p>
              <Link href={first.next.href} className="mt-3 inline-block rounded-md bg-[var(--brand-primary)] px-4 py-2 text-sm font-medium text-white hover:opacity-90">
                {lead.button} →
              </Link>
            </>
          ) : (
            <>
              <p className="text-base font-bold">{t("fj.upToDate")}</p>
              <p className="mt-1 max-w-3xl text-sm">
                {soonest?.session ? t("fj.readyFor", { lecture: lectureName(soonest.session), cohort: soonest.cohortName }) : t("fj.allDone")}
              </p>
            </>
          )}
          {shortcuts.length ? (
            <div className="mt-3 flex flex-wrap gap-2 text-sm">
              {shortcuts.map((s) => (
                <Link key={s.href} href={s.href} className="rounded-md border border-[var(--border)] px-3 py-1.5 hover:bg-[var(--border)]/40">
                  {s.label}
                </Link>
              ))}
            </div>
          ) : null}
        </div>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        {journeys.map((j) => {
          const percent = j.total ? Math.round((j.held / j.total) * 100) : 0;
          return (
            <div key={j.cohortId} className="rounded-lg border border-[var(--border)] border-t-4 border-t-[var(--brand-primary)] bg-white p-4">
              <div className="flex items-baseline justify-between gap-3">
                <Link href={`/cohorts/${j.cohortId}`} className="font-bold text-[var(--brand-primary)] hover:underline">
                  {j.cohortName}
                </Link>
                <span className="text-xs text-[var(--muted)]">{j.total ? t("fj.held", { held: j.held, total: j.total }) : t("fj.noLectures")}</span>
              </div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[var(--border)]" aria-hidden>
                <div className="h-full bg-[var(--brand-primary)]" style={{ width: `${percent}%` }} />
              </div>
              <p className="mt-3 text-sm font-semibold">{j.session ? lectureName(j.session) : j.total ? t("fj.allFinished") : t("fj.toSchedule")}</p>
              <ol className="mt-2 space-y-1.5 text-sm">
                {j.steps.map((s, i) => {
                  const current = s === j.next;
                  const label = t(`fj.step.${s.key}.label` as Key);
                  return (
                    <li key={s.key} className="flex items-center gap-2">
                      <span
                        aria-hidden
                        className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ${
                          s.done ? "bg-[var(--success)] text-white" : current ? "bg-[var(--brand-primary)] text-white" : "border border-[var(--border)] text-[var(--muted)]"
                        }`}
                      >
                        {s.done ? "✓" : i + 1}
                      </span>
                      {s.done ? (
                        <span className="text-[var(--muted)]">{label}</span>
                      ) : (
                        <Link href={s.href} className={current ? "font-semibold text-[var(--brand-primary)] hover:underline" : "hover:underline"}>
                          {label}
                        </Link>
                      )}
                      {current && j.waiting ? <span className="text-xs text-[var(--muted)]">{t("fj.onTheDay")}</span> : null}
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
