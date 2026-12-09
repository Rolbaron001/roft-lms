import Link from "next/link";
import { pageDates, pageT } from "@/lib/request";
import type { programmeDates } from "@/lib/programme-dates";
import { applyCircularAction } from "./dates-actions";

const FIELD_KEYS = {
  registrationStartDate: "progDates.start",
  registrationEndDate: "progDates.end",
  lastEnrolmentDate: "progDates.lastEnrolment",
  lastAchievementDate: "progDates.lastAchievement",
} as const;

/**
 * The programme's registration dates, what is about to run out, and what the
 * QCTO's circulars change, with Apply (job sheet D120). Shown only where there
 * is something to say, so a programme with no dates and no circular adds
 * nothing to the page.
 */
export async function RegistrationDates({
  qualificationId,
  dates,
}: {
  qualificationId: string;
  dates: Awaited<ReturnType<typeof programmeDates>>;
}) {
  const t = await pageT();
  const { day } = await pageDates();
  const shown = (value: string | null) => (value ? day(new Date(`${value}T00:00:00Z`)) : "—");
  const pending = dates.circulars.filter((finding) => finding.differences.length > 0 || finding.change.kind === "deregistered");
  const any = dates.registrationEnd || dates.lastEnrolment || dates.lastAchievement || dates.notices.length || pending.length;
  if (!any) return null;

  return (
    <section className="mt-3 space-y-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 text-sm">
      <h2 className="font-semibold">{t("progDates.title")}</h2>
      <p className="text-xs text-[var(--muted)]">{t("progDates.explain")}</p>
      <p className="text-[var(--muted)]">
        {[
          `${t("progDates.end")}: ${shown(dates.registrationEnd)}`,
          dates.lastEnrolment ? `${t("progDates.lastEnrolment")}: ${shown(dates.lastEnrolment)}` : null,
          dates.lastAchievement ? `${t("progDates.lastAchievement")}: ${shown(dates.lastAchievement)}` : null,
        ]
          .filter(Boolean)
          .join(" · ")}
      </p>

      {dates.notices.map((notice) => (
        <p
          key={`${notice.key}-${notice.cohortId ?? ""}`}
          className={notice.level === "warning" ? "text-[var(--danger)]" : "text-[var(--muted)]"}
        >
          {t(`progDates.${notice.key}`, {
            ...notice.values,
            date: notice.values.date ? shown(notice.values.date) : "",
            end: notice.values.end ? shown(notice.values.end) : "",
          })}
          {notice.cohortId ? (
            <>
              {" "}
              <Link href={`/cohorts/${notice.cohortId}/plan`} className="text-[var(--brand-primary)] hover:underline">
                {t("progDates.openCohort")} →
              </Link>
            </>
          ) : null}
        </p>
      ))}

      {pending.map((finding) => (
        <div key={`${finding.documentId}-${finding.change.id}`} className="rounded-md border border-[var(--brand-accent)]/40 p-3">
          <p>
            <Link href={`/library/read/regulator/${finding.documentId}`} className="font-medium text-[var(--brand-primary)] hover:underline">
              {finding.circular}
            </Link>
            {finding.issuedOn ? <span className="text-[var(--muted)]"> · {shown(finding.issuedOn)}</span> : null}
          </p>
          {finding.change.kind === "deregistered" ? (
            <p className="mt-1 text-[var(--danger)]">
              {t("progDates.deregistered", { reason: finding.change.reason || "—" })}
            </p>
          ) : (
            <>
              <ul className="mt-1 space-y-0.5">
                {finding.differences.map((difference) => (
                  <li key={difference.field}>
                    {t("progDates.change", {
                      field: t(FIELD_KEYS[difference.field]),
                      now: shown(difference.now),
                      becomes: shown(difference.becomes),
                    })}
                  </li>
                ))}
              </ul>
              <form action={applyCircularAction} className="mt-2">
                <input type="hidden" name="qualificationId" value={qualificationId} />
                <input type="hidden" name="documentId" value={finding.documentId} />
                <button type="submit" className="rounded-md border border-[var(--border)] px-3 py-1.5 text-sm">
                  {t("progDates.apply")}
                </button>
              </form>
            </>
          )}
        </div>
      ))}
    </section>
  );
}
