import Link from "next/link";
import { pageLocale, requirePermission, requireTenant } from "@/lib/request";
import { activeProgrammes } from "@/lib/tracker";
import { Card } from "@/components/ui";
import { vocabulary } from "@/lib/terms";
import { maybe } from "@/lib/i18n";
import { AppShell } from "@/components/app-shell";
import { AssignedNote } from "@/components/assigned-note";
import { lifecycleOverview } from "@/lib/cohort-lifecycle";
import { ALERT_EDGE, StageMark } from "@/components/lifecycle-bits";
import { milestoneHref, milestoneWords, stageWords } from "@/components/lifecycle-words";

/**
 * Every programme that is running, and the dates it turns on.
 *
 * This replaces a spreadsheet, so it answers the question that spreadsheet was
 * opened to answer: what is running, how far through is it, and is anything
 * about to close. Nothing here is typed in twice - the learner count, the
 * sessions held and the task percentage are all read from the records
 * themselves, so the page cannot be out of date with the platform it reports
 * on.
 */
export default async function TrackerPage({
  searchParams,
}: {
  searchParams: Promise<{ all?: string }>;
}) {
  const { all } = await searchParams;
  const tenant = await requireTenant();
  const { t, locale, day } = await pageLocale();
  const words = vocabulary(tenant.terminology, tenant.featureFlags, locale);
  const session = await requirePermission("enrolment:read_all");

  const includeFinished = all === "1";
  const programmes = await activeProgrammes(session, { includeFinished });
  // Heidi's multi-cohort view (D99, section 4.1): the stage, the client, the
  // enrolment against places booked, the next milestone, amber and red rows.
  const overview = await lifecycleOverview(session);
  const lifeOf = new Map(overview.cohorts.map((one) => [one.cohort.id, one]));

  const today = new Date().toISOString().slice(0, 10);
  const kpis = [
    { key: "life.kpi.active" as const, value: overview.kpis.activeCohorts },
    { key: "life.kpi.pendingQcto" as const, value: overview.kpis.pendingQcto },
    { key: "life.kpi.eisaAlerts" as const, value: overview.kpis.eisaAlerts },
    { key: "life.kpi.atRisk" as const, value: overview.kpis.atRisk },
  ];

  return (
    <AppShell tenant={tenant} session={session}>
      <AssignedNote session={session} />
      <h1 className="text-xl font-semibold">{t("tracker.title")}</h1>
      <p className="mt-1 text-sm text-[var(--muted)]">
        {includeFinished ? t("tracker.all") : t("tracker.running")}{" "}
        <Link
          href={includeFinished ? "/tracker" : "/tracker?all=1"}
          className="underline"
        >
          {includeFinished ? t("tracker.showRunning") : t("tracker.showAll")}
        </Link>
      </p>

      <ul className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {kpis.map((kpi) => (
          <li key={kpi.key} className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-3">
            <span className="block text-2xl font-semibold tabular-nums">{kpi.value}</span>
            <span className="mt-0.5 block text-sm text-[var(--muted)]">{t(kpi.key)}</span>
          </li>
        ))}
      </ul>

      <div className="mt-6">
        <Card title={words.many("programme")} description={`${t("tracker.note")} ${t("life.legend")}`}>
          {programmes.length === 0 ? (
            <p className="text-sm text-[var(--muted)]">{t("tracker.none")}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs uppercase tracking-wide text-[var(--muted)]">
                    <th className="pb-2">{t("tracker.cohort")}</th>
                    <th className="pb-2">{t("life.client")}</th>
                    <th className="pb-2">{t("tracker.qualification")}</th>
                    <th className="pb-2">{t("life.enrolment")}</th>
                    <th className="pb-2">{t("tracker.training")}</th>
                    <th className="pb-2">{t("tracker.sessions")}</th>
                    <th className="pb-2">{t("tracker.tasks")}</th>
                    <th className="pb-2">{t("tracker.eisa")}</th>
                    <th className="pb-2">{t("life.nextHead")}</th>
                    <th className="pb-2">{t("tracker.visit")}</th>
                  </tr>
                </thead>
                <tbody>
                  {programmes.map((row) => {
                    // A registration window that has closed is worth seeing
                    // before somebody plans around it: there are only three
                    // assessment dates a year.
                    const registrationPassed =
                      row.eisaRegistrationDate !== null &&
                      row.eisaRegistrationDate < today;

                    const life = lifeOf.get(row.cohortId);

                    return (
                      <tr
                        key={row.cohortId}
                        className={`border-t border-[var(--border)] ${life?.alert ? ALERT_EDGE[life.alert] : ""}`}
                      >
                        <td className="py-2 pl-2 pr-3">
                          <Link
                            href={`/tracker/${row.cohortId}`}
                            className="hover:underline"
                          >
                            {row.cohortName}
                          </Link>
                          <span className="mt-1 block">
                            {life ? (
                              <StageMark stage={life.stage} label={stageWords(t, life.stage)} />
                            ) : (
                              <span className="text-xs text-[var(--muted)]">
                                {maybe(t, `tracker.status.${row.status}`) ?? row.status}
                              </span>
                            )}
                          </span>
                        </td>
                        <td className="py-2 pr-3 text-[var(--muted)]">
                          {life?.cohort.clientName ?? "—"}
                        </td>
                        <td className="py-2 pr-3 text-[var(--muted)]">
                          {row.qualificationTitle ?? row.courseTitle}
                        </td>
                        <td className="py-2 pr-3 tabular-nums whitespace-nowrap">
                          {life ? `${life.counts.enrolled}/${life.counts.expected}` : row.learners}
                        </td>
                        <td className="py-2 pr-3 tabular-nums whitespace-nowrap">
                          {day(row.startDate, { short: true })}
                          {row.endDate ? ` – ${day(row.endDate, { short: true })}` : ""}
                        </td>
                        <td className="py-2 pr-3 tabular-nums">
                          {row.sessionsTotal === 0
                            ? "—"
                            : `${row.sessionsHeld}/${row.sessionsTotal}`}
                        </td>
                        <td className="py-2 pr-3 tabular-nums">
                          {row.tasksPercent === null
                            ? "—"
                            : `${row.tasksPercent}%`}
                        </td>
                        <td className="py-2 pr-3 tabular-nums whitespace-nowrap">
                          {row.eisaDate ?? "—"}
                          <span className="block text-xs text-[var(--muted)]">
                            {t("tracker.eisaRegistration")}:{" "}
                            {row.eisaRegistrationDate ?? row.eisaNote ?? "—"}
                            {registrationPassed ? ` (${t("tracker.closed")})` : ""}
                          </span>
                        </td>
                        <td className="py-2 pr-3">
                          {life ? (
                            <Link href={milestoneHref(row.cohortId, life.next)} className="text-[var(--brand-primary)] hover:underline">
                              {milestoneWords(t, life.next, (iso) => day(iso, { short: true }))}
                            </Link>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td className="py-2 text-[var(--muted)]">
                          {maybe(t, `tracker.visit.${row.monitoringVisitStatus}`) ??
                            row.monitoringVisitStatus}
                          {row.monitoringVisitDate
                            ? ` · ${row.monitoringVisitDate}`
                            : ""}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </AppShell>
  );
}
