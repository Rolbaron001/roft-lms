import Link from "next/link";
import { notFound } from "next/navigation";
import { pageLocale, requirePermission, requireTenant } from "@/lib/request";
import { monitoringVisit } from "@/lib/monitoring-visit";
import { CohortError } from "@/lib/cohorts";
import type { MessageKey } from "@/lib/i18n/en";
import { AppShell, Card } from "@/components/app-shell";
import { FlagMark } from "@/components/lifecycle-bits";
import { CohortNav } from "@/components/cohort-nav";
import { MONITORING_AREAS } from "@/lib/monitoring-areas";
import { RecordVisit, Respond } from "./visit-forms";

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
  // Dates arrive as ISO strings and are shown the reader's way.
  const ISO = /^\d{4}-\d{2}-\d{2}$/;
  const say = (code: string, values?: Record<string, string | number>) =>
    t(
      code as MessageKey,
      values && Object.fromEntries(Object.entries(values).map(([key, value]) => [key, typeof value === "string" && ISO.test(value) ? day(value) : value])),
    );
  const canManage = session.permissions.includes("enrolment:manage");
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

      {/* The monitor's findings, recorded after each visit (D122). */}
      <div className="mt-6">
        <Card section={{ id: "visits", label: t("visit.title") }} title={t("visit.title")} description={t("visit.intro")}>
          {visit.visits.length === 0 ? <p className="text-sm text-[var(--muted)]">{t("visit.none")}</p> : null}
          <ul className="divide-y divide-[var(--border)]">
            {visit.visits.map((one) => (
              <li key={one.id} id={`visit-${one.id}`} className="scroll-mt-24 py-3 text-sm">
                <p className="font-medium">
                  {one.monitorName ? t("visit.heading", { date: day(one.visitedOn), monitor: one.monitorName }) : day(one.visitedOn)}
                </p>
                <dl className="mt-2 grid gap-x-6 gap-y-1 sm:grid-cols-2">
                  {MONITORING_AREAS.map((area) => (
                    <div key={area} className="flex justify-between gap-3">
                      <dt className="text-[var(--muted)]">{t(`visit.area.${area}`)}</dt>
                      <dd>{one.ratings[area] ? t(`visit.rating.${one.ratings[area]}` as MessageKey) : "—"}</dd>
                    </div>
                  ))}
                  <div className="flex justify-between gap-3 font-medium">
                    <dt>{t("visit.overall")}</dt>
                    <dd>{one.overall ? t(`visit.rating.${one.overall}` as MessageKey) : "—"}</dd>
                  </div>
                </dl>
                {one.recommendations ? (
                  <div className="mt-2">
                    <p className="font-medium">{t("visit.recommendations")}</p>
                    <p className="whitespace-pre-line">{one.recommendations}</p>
                  </div>
                ) : null}
                {one.response ? (
                  <div className="mt-2">
                    <p className="font-medium">{t("visit.done", { date: day(one.respondedOn!) })}</p>
                    <p className="whitespace-pre-line">{one.response}</p>
                  </div>
                ) : one.recommendations && canManage ? (
                  <Respond cohortId={cohortId} visitId={one.id} />
                ) : null}
              </li>
            ))}
          </ul>
          {canManage ? (
            <details className="mt-4 rounded-lg border border-[var(--border)] p-4" open={visit.visits.length === 0}>
              <summary className="cursor-pointer text-sm font-semibold">{t("visit.add")}</summary>
              <div className="mt-3">
                <RecordVisit cohortId={cohortId} />
              </div>
            </details>
          ) : null}
        </Card>
      </div>
    </AppShell>
  );
}
