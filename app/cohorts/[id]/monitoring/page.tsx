import Link from "next/link";
import { notFound } from "next/navigation";
import { pageLocale, requirePermission, requireTenant } from "@/lib/request";
import { monitoringVisit } from "@/lib/monitoring-visit";
import { CohortError } from "@/lib/cohorts";
import type { MessageKey } from "@/lib/i18n/en";
import { AppShell, Card } from "@/components/app-shell";
import { FlagMark } from "@/components/lifecycle-bits";
import { CohortNav } from "@/components/cohort-nav";

/**
 * The monitoring-visit view (job sheet D86): the QCTO monitor's questions in
 * the monitor's order, each answered from the records, with a link to the
 * evidence and every gap named. COHORT-FOLDER-REVIEW.md sets out why.
 */
export default async function MonitoringVisitPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: cohortId } = await params;
  const tenant = await requireTenant();
  const session = await requirePermission("enrolment:read_all");
  const { t, day } = await pageLocale();

  let visit;
  try {
    visit = await monitoringVisit(session, cohortId);
  } catch (error) {
    if (error instanceof CohortError) notFound();
    throw error;
  }
  const say = (code: string, values?: Record<string, string | number>) => t(code as MessageKey, values);
  const tone = { answered: "good", gap: "problem", check: "watch" } as const;

  return (
    <AppShell tenant={tenant} session={session}>
      <Link href={`/cohorts/${cohortId}`} className="text-sm text-[var(--muted)] hover:underline">
        ← {visit.cohort.name}
      </Link>
      <h1 className="mt-2 text-xl font-semibold">{t("mon.title")}</h1>
      <p className="mt-1 text-sm text-[var(--muted)]">
        {[visit.cohort.qualificationTitle, t("cohort.starts", { date: day(visit.cohort.startDate) })].filter(Boolean).join(" · ")}
      </p>
      <p className="mt-2 text-sm">
        {visit.gaps === 0 ? t("mon.summaryNone") : visit.gaps === 1 ? t("mon.summaryOne") : t("mon.summaryMany", { count: visit.gaps })}{" "}
        <span className="text-[var(--muted)]">{t("mon.reportsFiled", { count: visit.monitoringReports })}</span>
      </p>

      {/* A sheet of EISA readiness and closeout (section 4.2, Tab 4). */}
      <div className="mt-4">
        <CohortNav cohortId={cohortId} current="monitoring" />
      </div>

      <div className="mt-6">
        <Card description={t("mon.intro")}>
          <ol className="divide-y divide-[var(--border)]">
            {visit.answers.map((answer, index) => (
              <li key={answer.key} className="py-3 text-sm">
                <div className="flex flex-wrap items-baseline justify-between gap-3">
                  <span className="font-medium">
                    {index + 1}. {say(`mon.q.${answer.key}`)}
                  </span>
                  <FlagMark tone={tone[answer.state]} label={say(`mon.state.${answer.state}`)} />
                </div>
                {answer.holds.length > 0 ? (
                  <p className="mt-1 text-[var(--muted)]">{answer.holds.map((one) => say(one.code, one.values)).join(" ")}</p>
                ) : null}
                {answer.gaps.length > 0 ? (
                  <ul className="mt-1 space-y-0.5 text-[var(--danger)]">
                    {answer.gaps.map((gap) => (
                      <li key={gap.code}>
                        {say(gap.code, gap.values)}
                        {gap.href ? (
                          <>
                            {" "}
                            <Link href={gap.href} className="font-medium text-[var(--brand-primary)] hover:underline">
                              {t("fix.go")} →
                            </Link>
                          </>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                ) : null}
                <Link href={answer.href} className="mt-1 inline-block text-[var(--brand-primary)] hover:underline">
                  {t("mon.evidence")} →
                </Link>
              </li>
            ))}
          </ol>
        </Card>
      </div>
    </AppShell>
  );
}
