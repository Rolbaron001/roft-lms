import Link from "next/link";
import { notFound } from "next/navigation";
import { pageLocale, requirePermission, requireTenant } from "@/lib/request";
import { cohortLifecycle } from "@/lib/cohort-lifecycle";
import { CohortError } from "@/lib/cohorts";
import { AppShell, Card } from "@/components/app-shell";
import { FlagMark, StageMark } from "@/components/lifecycle-bits";
import { flagWords, milestoneHref, milestoneWords, stageWords } from "@/components/lifecycle-words";

/**
 * One cohort in the tracker (job sheet D99, Heidi's section 4.2). Her
 * specification lays this out as spreadsheet tabs; Roland did not want that
 * look (5 December 2026), so the same items are cards on one page: the stage
 * and next milestone, the EISA countdown, each learner's six flags, the
 * delivery figures and the facilitation plans. Each is read from the records;
 * nothing is typed in here. The records themselves are made on the cohort's
 * own pages, which this page links to.
 */
export default async function CohortTrackerPage({ params }: { params: Promise<{ cohortId: string }> }) {
  const { cohortId } = await params;
  const tenant = await requireTenant();
  const session = await requirePermission("enrolment:read_all");
  const { t, day } = await pageLocale();

  let life;
  try {
    life = await cohortLifecycle(session, cohortId);
  } catch (error) {
    if (error instanceof CohortError) notFound();
    throw error;
  }
  const { cohort, counts } = life;
  const percent = (value: number | null) => (value === null ? "—" : `${value}%`);
  const columns = ["enrolment", "induction", "standing", "eligibility", "mock", "outcome"] as const;

  return (
    <AppShell tenant={tenant} session={session}>
      <Link href="/tracker" className="text-sm text-[var(--muted)] hover:underline">
        ← {t("life.back")}
      </Link>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-semibold">{cohort.name}</h1>
        <StageMark stage={life.stage} label={stageWords(t, life.stage)} />
      </div>
      <p className="mt-1 text-sm text-[var(--muted)]">
        {[cohort.qualificationTitle, cohort.clientName, t("cohort.starts", { date: day(cohort.startDate) })].filter(Boolean).join(" · ")}
      </p>
      <p className="mt-2 text-sm">
        {t("life.nextHead")}:{" "}
        <Link href={milestoneHref(cohortId, life.next)} className="text-[var(--brand-primary)] hover:underline">
          {milestoneWords(t, life.next, (iso) => day(iso))} →
        </Link>
      </p>

      {/* Her countdown banner: within 90 days and not yet sat. */}
      {life.eisa.due && cohort.eisaDate ? (
        <p
          role="status"
          className={`mt-4 rounded-md border px-4 py-3 text-sm ${
            counts.entered > 0 && counts.confirmed >= counts.entered
              ? "border-[var(--border)] bg-[var(--surface)]"
              : "border-[var(--brand-accent)]/40 bg-[var(--brand-accent)]/5"
          }`}
        >
          {counts.entered === 0
            ? t("life.bannerNone", { days: life.eisa.days ?? 0, date: day(cohort.eisaDate) })
            : t("life.banner", { days: life.eisa.days ?? 0, date: day(cohort.eisaDate), confirmed: counts.confirmed, entered: counts.entered })}
        </p>
      ) : null}

      <div className="mt-6 space-y-6">
        <Card title={t("life.learnersTitle")} description={t("life.learnersIntro")}>
          {life.learners.length === 0 ? (
            <p className="text-sm text-[var(--muted)]">{t("life.noLearners")}</p>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs uppercase tracking-wide text-[var(--muted)]">
                      <th className="pb-2 pr-3">{t("life.col.learner")}</th>
                      {columns.map((column) => (
                        <th key={column} className="pb-2 pr-3">
                          {t(`life.col.${column}`)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {life.learners.map((learner) => (
                      <tr key={learner.userId} className={`border-t border-[var(--border)] ${learner.left ? "opacity-60" : ""}`}>
                        <td className="py-2 pr-3">
                          <Link href={`/people/${learner.userId}`} className="hover:underline">
                            {learner.name}
                          </Link>
                        </td>
                        {columns.map((column) => (
                          <td key={column} className="py-2 pr-3">
                            <FlagMark flag={learner.flags[column]} label={flagWords(t, learner.flags[column])} />
                            {column === "mock" && learner.mockScore !== null ? (
                              <span className="ml-1 text-xs tabular-nums text-[var(--muted)]">{learner.mockScore}%</span>
                            ) : null}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-3 text-sm">
                <a href={`/tracker/${cohortId}/export`} className="text-[var(--brand-primary)] hover:underline">
                  {t("life.export")}
                </a>
              </p>
            </>
          )}
        </Card>

        <Card title={t("life.deliveryTitle")}>
          <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[auto_1fr]">
            <dt className="text-[var(--muted)]">{t("life.enrolment")}</dt>
            <dd className="tabular-nums">
              {life.facts.qctoRequired
                ? t("life.enrolCounts", { enrolled: counts.enrolled, expected: counts.expected, submitted: counts.qctoSubmitted, registered: counts.qctoRegistered })
                : t("life.enrolCountsNoQcto", { enrolled: counts.enrolled, expected: counts.expected })}
            </dd>
            <dt className="text-[var(--muted)]">{t("life.progress")}</dt>
            <dd className="tabular-nums">{percent(life.progress)}</dd>
            <dt className="text-[var(--muted)]">{t("life.formative")}</dt>
            <dd className="tabular-nums">{percent(life.formativePassRate)}</dd>
            <dt className="text-[var(--muted)]">{t("life.summative")}</dt>
            <dd className="tabular-nums">{percent(life.summativePassRate)}</dd>
            <dt className="text-[var(--muted)]">{t("life.awaiting")}</dt>
            <dd className="tabular-nums">{life.awaitingMarking}</dd>
            <dt className="text-[var(--muted)]">{t("life.inductionAttendance")}</dt>
            <dd className="tabular-nums">{percent(life.attendance.induction)}</dd>
            <dt className="text-[var(--muted)]">{t("life.lectureAttendance")}</dt>
            <dd className="tabular-nums">{percent(life.attendance.lectures)}</dd>
            <dt className="text-[var(--muted)]">{t("life.overdueSessions")}</dt>
            <dd className={`tabular-nums ${life.overdueSessions > 0 ? "text-[var(--danger)]" : ""}`}>{life.overdueSessions}</dd>
            <dt className="text-[var(--muted)]">{t("life.missedWork")}</dt>
            <dd className={`tabular-nums ${life.missedWork > 0 ? "text-[var(--danger)]" : ""}`}>{life.missedWork}</dd>
          </dl>
        </Card>

        <Card title={t("life.plansTitle")} description={t("life.plansIntro")}>
          {life.facilitation.lectures === 0 ? (
            <p className="text-sm text-[var(--muted)]">{t("life.plansNone")}</p>
          ) : (
            <>
              <p className="text-sm">{t("life.plansCount", { with: life.facilitation.withPlan, total: life.facilitation.lectures })}</p>
              {life.facilitation.missing.length > 0 ? (
                <ul className="mt-2 space-y-1 text-sm">
                  {life.facilitation.missing.map((one) => (
                    <li key={one.id}>
                      <Link href={`/cohorts/${cohortId}/sessions/${one.id}`} className="hover:underline">
                        <FlagMark tone="watch" label={`${day(one.date)}${one.title ? ` · ${one.title}` : ""}`} />
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : null}
            </>
          )}
        </Card>

        <Card title={t("life.linksTitle")}>
          <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
            {[
              { href: `/cohorts/${cohortId}`, label: t("life.link.steps") },
              { href: `/cohorts/${cohortId}/learners`, label: t("life.link.leisa") },
              { href: `/cohorts/${cohortId}/results`, label: t("life.link.grid") },
              { href: `/eisa/${cohortId}`, label: t("life.link.eisa") },
              { href: `/payments?cohort=${cohortId}`, label: t("life.link.payment") },
              { href: `/tracker/${cohortId}/monitoring`, label: t("life.link.monitoring") },
            ].map((link) => (
              <Link key={link.href} href={link.href} className="text-[var(--brand-primary)] hover:underline">
                {link.label} →
              </Link>
            ))}
          </p>
        </Card>
      </div>
    </AppShell>
  );
}
