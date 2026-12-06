import Link from "next/link";
import type { CohortLifecycle, TrackPoint } from "@/lib/cohort-lifecycle";
import type { MessageKey } from "@/lib/i18n/en";
import { FlagMark } from "@/components/lifecycle-bits";
import { flagWords } from "@/components/lifecycle-words";

type T = (key: MessageKey, values?: Record<string, string | number>) => string;
type Day = (date: string | Date, options?: { short?: boolean }) => string;

/** The tracker's four parts, in the order a cohort lives through them. */
const PARTS: { key: string; points: TrackPoint["key"][] }[] = [
  { key: "before", points: ["payment", "learners", "leisaData", "calendar", "sessions", "inductionDated", "activate"] },
  { key: "running", points: ["inductionHeld", "leisaSubmitted", "learning"] },
  { key: "eisa", points: ["eisaDate", "entries", "mock", "eisa"] },
  { key: "close", points: ["archive"] },
];

/**
 * The cohort's tracker, on its own overview (Roland, 6 December 2026, D105):
 * "tracking info must guide you. It shows you what is supposed to be done,
 * what is completed and what is still outstanding", with the essential dates
 * from the calendar marked on it. Every point not done links to where it is
 * done; the first of them is marked as the next thing.
 */
export function CohortTrack({ life, t, day, canManage }: { life: CohortLifecycle; t: T; day: Day; canManage: boolean }) {
  // The same next thing as the step bar and the cohorts list (lib/cohort-lifecycle-shape.ts, nextPoint).
  const next = life.nextPoint;
  const done = life.track.filter((one) => one.state === "done").length;
  const overdue = life.track.filter((one) => one.state === "overdue").length;
  const current = life.learners.filter((learner) => !learner.left);
  const columns = ["enrolment", "induction", "standing", "eligibility", "mock", "outcome"] as const;

  return (
    <section id="tracker" data-page-section={t("track.title")} className="scroll-mt-28 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--muted)]">{t("track.title")}</h2>
        <p className="text-sm">
          {t("track.summary", { done, total: life.track.length })}
          {overdue > 0 ? <span className="ml-2 font-medium text-[var(--danger)]">{t("track.overdueCount", { count: overdue })}</span> : null}
        </p>
      </div>

      {/* Her countdown (D99): within 90 days and not yet sat. */}
      {life.eisa.due && life.cohort.eisaDate ? (
        <p
          role="status"
          className={`mt-3 rounded-md border px-4 py-2 text-sm ${
            life.counts.entered > 0 && life.counts.confirmed >= life.counts.entered
              ? "border-[var(--border)]"
              : "border-[var(--brand-accent)]/40 bg-[var(--brand-accent)]/5"
          }`}
        >
          {life.counts.entered === 0
            ? t("life.bannerNone", { days: life.eisa.days ?? 0, date: day(life.cohort.eisaDate) })
            : t("life.banner", { days: life.eisa.days ?? 0, date: day(life.cohort.eisaDate), confirmed: life.counts.confirmed, entered: life.counts.entered })}{" "}
          <Link href={`/cohorts/${life.cohort.id}/eisa#entries`} className="font-medium text-[var(--brand-primary)] hover:underline">
            {t("track.go")} →
          </Link>
        </p>
      ) : null}

      <div className="mt-4 space-y-5">
        {PARTS.map((part) => {
          const points = part.points.map((key) => life.track.find((one) => one.key === key)).filter((one): one is TrackPoint => Boolean(one));
          if (points.length === 0) return null;
          return (
            <div key={part.key}>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">{t(`track.part.${part.key}` as MessageKey)}</h3>
              <ol className="space-y-0">
                {points.map((one) => {
                  const isNext = one.key === next?.key;
                  const marker =
                    one.state === "done"
                      ? "border-[var(--success)] bg-[var(--success)] text-white"
                      : one.state === "overdue"
                        ? "border-[var(--danger)] text-[var(--danger)]"
                        : isNext
                          ? "border-[var(--brand-primary)] text-[var(--brand-primary)]"
                          : "border-[var(--border)] text-transparent";
                  return (
                    <li
                      key={one.key}
                      className={`grid grid-cols-[1.25rem_1fr_auto] items-start gap-x-3 rounded-md px-2 py-1.5 ${isNext ? "bg-[var(--brand-primary)]/5" : ""}`}
                    >
                      <span aria-hidden className={`mt-0.5 flex h-5 w-5 items-center justify-center rounded-full border-2 text-[10px] font-bold ${marker}`}>
                        {one.state === "done" ? "✓" : one.state === "overdue" ? "!" : ""}
                      </span>
                      <span className="min-w-0">
                        <span className={`block text-sm ${one.state === "done" ? "text-[var(--muted)]" : "font-medium"}`}>
                          {t(`track.${one.key}` as MessageKey)}
                          {isNext ? <span className="ml-2 text-xs font-semibold text-[var(--brand-primary)]">{t("track.next")}</span> : null}
                          {one.state === "overdue" ? <span className="ml-2 text-xs font-semibold text-[var(--danger)]">{t("track.overdue")}</span> : null}
                        </span>
                        {one.detail ? <span className="block text-xs text-[var(--muted)]">{t(one.detail.code as MessageKey, one.detail.values)}</span> : null}
                        {one.state !== "done" && canManage ? (
                          <Link href={one.href} className="text-xs font-medium text-[var(--brand-primary)] hover:underline">
                            {t(`track.do.${one.key}` as MessageKey)} →
                          </Link>
                        ) : null}
                      </span>
                      <span className="whitespace-nowrap text-right text-xs tabular-nums text-[var(--muted)]">
                        {one.date ? day(one.date, { short: true }) : ""}
                        {one.until ? ` – ${day(one.until, { short: true })}` : ""}
                      </span>
                    </li>
                  );
                })}
              </ol>
            </div>
          );
        })}
      </div>

      {/* Each learner's position (her section 3), folded so the tracker stays the thing seen first. */}
      {current.length > 0 ? (
        <details className="group mt-5 border-t border-[var(--border)] pt-4">
          <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-medium [&::-webkit-details-marker]:hidden">
            <span aria-hidden className="inline-block transition-transform group-open:rotate-90">›</span>
            {t("track.eachLearner", { count: current.length })}
            {life.counts.atRisk > 0 ? <span className="font-normal text-[var(--danger)]">· {t("track.d.standing", { atRisk: life.counts.atRisk, behind: life.counts.behind })}</span> : null}
          </summary>
          <div className="mt-3 overflow-x-auto">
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
                {current.map((learner) => (
                  <tr key={learner.userId} className="border-t border-[var(--border)]">
                    <td className="py-1.5 pr-3">
                      <Link href={`/people/${learner.userId}`} className="hover:underline">
                        {learner.name}
                      </Link>
                    </td>
                    {columns.map((column) => (
                      <td key={column} className="py-1.5 pr-3">
                        <FlagMark flag={learner.flags[column]} label={flagWords(t, learner.flags[column])} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 flex flex-wrap gap-x-4 text-sm">
            <a href={`/cohorts/${life.cohort.id}/export`} className="text-[var(--brand-primary)] hover:underline">
              {t("life.export")}
            </a>
            <Link href={`/cohorts/${life.cohort.id}/monitoring`} className="text-[var(--brand-primary)] hover:underline">
              {t("life.link.monitoring")} →
            </Link>
          </p>
        </details>
      ) : (
        <p className="mt-5 border-t border-[var(--border)] pt-4 text-sm">
          <Link href={`/cohorts/${life.cohort.id}/monitoring`} className="text-[var(--brand-primary)] hover:underline">
            {t("life.link.monitoring")} →
          </Link>
        </p>
      )}
    </section>
  );
}
