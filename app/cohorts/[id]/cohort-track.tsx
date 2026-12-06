import Link from "next/link";
import type { CohortLifecycle, TrackPoint } from "@/lib/cohort-lifecycle";
import type { MessageKey } from "@/lib/i18n/en";
import { FlagMark } from "@/components/lifecycle-bits";
import { flagWords } from "@/components/lifecycle-words";

type T = (key: MessageKey, values?: Record<string, string | number>) => string;
type Day = (date: string | Date, options?: { short?: boolean }) => string;

/**
 * The cohort's Summary sheet, the first sheet of Setup and enrolment (section
 * 4.2, Tab 1, of the lifecycle specification; Roland, 6 December 2026: "How
 * do you make the tracker a full page?! Just do the 4.2 spreadsheet
 * version").
 *
 * One block of facts, each open item with the link to where it is done, then
 * the learners as rows with their status in columns. What to do next is said
 * once, above the tabs; how far each part has got is on the tabs themselves.
 */
export function CohortTrack({ life, t, day, canManage }: { life: CohortLifecycle; t: T; day: Day; canManage: boolean }) {
  const current = life.learners.filter((learner) => !learner.left);
  const columns = ["enrolment", "induction", "standing", "eligibility", "mock", "outcome"] as const;
  const point = (key: TrackPoint["key"]) => life.track.find((one) => one.key === key) ?? null;
  const open = (key: TrackPoint["key"]) => {
    const one = point(key);
    return one && one.state !== "done" && canManage ? one : null;
  };
  const dash = "–";

  const facts: { label: string; value: string; fix?: TrackPoint | null; late?: boolean }[] = [
    { label: t("sheet.client"), value: life.cohort.clientName ?? t("sheet.selfPaying") },
    {
      label: t("sheet.payment"),
      value: point("payment")?.state === "done" ? life.cohort.paymentReference ?? t("sheet.received") : t("sheet.notRecorded"),
      fix: open("payment"),
    },
    { label: t("sheet.qualification"), value: life.cohort.qualificationTitle ?? dash },
    { label: t("sheet.starts"), value: day(life.cohort.startDate) },
    {
      label: t("sheet.enrolled"),
      value: `${life.counts.enrolled} / ${life.counts.expected || life.counts.enrolled}`,
      fix: open("learners"),
    },
    {
      label: t("sheet.qcto"),
      value: `${life.counts.qctoRegistered} / ${life.counts.enrolled}`,
      fix: open("leisaSubmitted") ?? open("leisaData"),
    },
    {
      label: t("sheet.eisaDate"),
      value: life.cohort.eisaDate ? day(life.cohort.eisaDate) : life.facts.qctoRequired ? t("sheet.notSet") : t("sheet.noEisa"),
      fix: life.facts.qctoRequired ? open("eisaDate") : null,
    },
    { label: t("sheet.progress"), value: life.progress === null ? dash : `${life.progress}%` },
  ];

  return (
    <section id="tracker" data-page-section={t("cohortSheet.overview")} className="scroll-mt-28 space-y-4">
      {/* Her countdown (D99): within 90 days and not yet sat. */}
      {life.eisa.due && life.cohort.eisaDate ? (
        <p role="status" className="rounded-md border border-[var(--brand-accent)]/40 bg-[var(--brand-accent)]/5 px-4 py-2 text-sm">
          {life.counts.entered === 0
            ? t("life.bannerNone", { days: life.eisa.days ?? 0, date: day(life.cohort.eisaDate) })
            : t("life.banner", { days: life.eisa.days ?? 0, date: day(life.cohort.eisaDate), confirmed: life.counts.confirmed, entered: life.counts.entered })}{" "}
          <Link href={`/cohorts/${life.cohort.id}/eisa#entries`} className="font-medium text-[var(--brand-primary)] hover:underline">
            {t("track.go")} →
          </Link>
        </p>
      ) : null}

      <dl className="grid grid-cols-2 overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface)] sm:grid-cols-4">
        {facts.map((fact) => (
          <div key={fact.label} className="border-b border-r border-[var(--border)] px-4 py-2.5">
            <dt className="text-xs uppercase tracking-wide text-[var(--muted)]">{fact.label}</dt>
            <dd className="mt-0.5 text-sm font-medium">
              {fact.value}
              {fact.fix ? (
                <Link
                  href={fact.fix.href}
                  className={`ml-2 text-xs font-medium hover:underline ${fact.fix.state === "overdue" ? "text-[var(--danger)]" : "text-[var(--brand-primary)]"}`}
                >
                  {t(`track.do.${fact.fix.key}` as MessageKey)} →
                </Link>
              ) : null}
            </dd>
          </div>
        ))}
      </dl>

      <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)]">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[var(--border)] px-4 py-2.5">
          <h2 className="text-sm font-semibold">
            {t("sheet.roster", { count: current.length })}
            {life.counts.atRisk > 0 ? <span className="ml-2 font-normal text-[var(--danger)]">· {t("track.d.standing", { atRisk: life.counts.atRisk, behind: life.counts.behind })}</span> : null}
          </h2>
          {current.length > 0 ? (
            <a href={`/cohorts/${life.cohort.id}/export`} className="text-sm text-[var(--brand-primary)] hover:underline">
              {t("life.export")}
            </a>
          ) : null}
        </div>
        {current.length === 0 ? (
          <p className="px-4 py-3 text-sm text-[var(--muted)]">
            {t("sheet.noLearners")}{" "}
            {canManage ? (
              <Link href={`/cohorts/${life.cohort.id}/learners#add-learners`} className="font-medium text-[var(--brand-primary)] hover:underline">
                {t("track.do.learners")} →
              </Link>
            ) : null}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wide text-[var(--muted)]">
                  <th className="px-4 py-2">{t("life.col.learner")}</th>
                  {columns.map((column) => (
                    <th key={column} className="px-3 py-2">
                      {t(`life.col.${column}`)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {current.map((learner) => (
                  <tr key={learner.userId} className="border-t border-[var(--border)]">
                    <td className="px-4 py-1.5">
                      <Link href={`/people/${learner.userId}`} className="hover:underline">
                        {learner.name}
                      </Link>
                    </td>
                    {columns.map((column) => (
                      <td key={column} className="px-3 py-1.5">
                        <FlagMark flag={learner.flags[column]} label={flagWords(t, learner.flags[column])} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
