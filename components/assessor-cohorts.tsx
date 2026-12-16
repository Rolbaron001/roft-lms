import Link from "next/link";
import { pageLocale } from "@/lib/request";
import type { AssessorCohort } from "@/lib/assessor-cohorts";

/**
 * The assessor's cohorts, one card each (job sheet D137): how many of the
 * cohort's summative decisions are settled, where each summative's release
 * stands, and a button to the oldest piece of work waiting. The daily round
 * above it keeps the mascot; this shows the progress. Words: catalogue ac.*.
 */
export async function AssessorCohorts({ cohorts, role = "assessor" }: { cohorts: AssessorCohort[]; role?: "assessor" | "moderator" }) {
  if (cohorts.length === 0) return null;
  const { t, day } = await pageLocale();
  return (
    <section className="mt-6" aria-labelledby="assessor-cohorts">
      <h2 id="assessor-cohorts" className="text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">
        {t("ac.label")}
      </h2>
      <div className="mt-2 grid gap-3 lg:grid-cols-2">
        {cohorts.map((c) => {
          const handedIn = c.summatives.reduce((sum, s) => sum + s.handedIn, 0);
          const settled = c.summatives.reduce((sum, s) => sum + s.settled, 0);
          const percent = handedIn ? Math.round((settled / handedIn) * 100) : 0;
          return (
            <div key={c.cohortId} className="rounded-lg border border-[var(--border)] border-t-4 border-t-[var(--brand-primary)] bg-white p-4">
              <div className="flex items-baseline justify-between gap-3">
                <Link href={`/cohorts/${c.cohortId}`} className="font-bold text-[var(--brand-primary)] hover:underline">
                  {c.name}
                </Link>
                <span className="text-xs text-[var(--muted)]">
                  {handedIn ? t("ac.settled", { settled, handedIn }) : t("ac.noSummatives")}
                </span>
              </div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[var(--border)]" aria-hidden>
                <div className="h-full bg-[var(--brand-primary)]" style={{ width: `${percent}%` }} />
              </div>
              {c.summatives.length > 0 ? (
                <ul className="mt-3 space-y-1.5 text-sm">
                  {c.summatives.map((s) => (
                    <li key={s.assessmentId}>
                      <span className="font-medium">{s.title}</span>
                      <span className="block text-xs text-[var(--muted)]">
                        {s.releasedAt
                          ? t("release.released", { date: day(s.releasedAt) })
                          : s.periodOver && s.due
                            ? t("release.waitingSettle", { settled: s.settled, handedIn: s.handedIn, date: day(s.due) })
                            : t("release.waiting", { settled: s.settled, handedIn: s.handedIn, date: s.due ? day(s.due) : "" })}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : null}
              <div className="mt-3">
                {c.firstHref ? (
                  <Link
                    href={c.firstHref}
                    className="inline-block rounded-md px-3 py-1.5 text-sm font-semibold text-white"
                    style={{ background: "var(--brand-primary)" }}
                  >
                    {role === "moderator" ? t("ac.moderate", { count: c.waiting }) : t("ac.assess", { count: c.waiting })}
                  </Link>
                ) : (
                  <Link href={`/cohorts/${c.cohortId}/results#release`} className="text-sm font-medium text-[var(--brand-primary)] hover:underline">
                    {t("ac.results")}
                  </Link>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
