import { pageLocale, requirePermission, requireTenant } from "@/lib/request";
import { maybe, type Translate } from "@/lib/i18n";
import { learnerCalendar, type CalendarEntry } from "@/lib/learner-calendar";
import { AppShell } from "@/components/app-shell";
import { PrintButton } from "@/components/print-button";

/**
 * A learner's own calendar and roll-out schedule (meeting of 3 December 2026,
 * job sheet D94): every class session, workplace session, due date and
 * external assessment date for the cohorts they are on, month by month, and
 * printable. A list rather than a month grid: it reads on a phone, prints on
 * A4, and a screen reader can follow it.
 */
export default async function MyCalendarPage() {
  const tenant = await requireTenant();
  const session = await requirePermission("enrolment:read_own");
  const { t, day } = await pageLocale();
  const calendar = await learnerCalendar(session);
  const today = new Date().toISOString().slice(0, 10);

  const upcoming = calendar.entries.filter((entry) => entry.date >= today);
  const past = calendar.entries.filter((entry) => entry.date < today);
  const severalCohorts = calendar.cohorts.length > 1;

  return (
    <AppShell tenant={tenant} session={session}>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold print:hidden">{t("myCalendar.title")}</h1>
          <h1 className="hidden text-xl font-semibold print:block">{t("myCalendar.printedFor", { name: `${session.firstName} ${session.lastName}` })}</h1>
          <p className="mt-1 text-sm text-[var(--muted)] print:hidden">{t("myCalendar.intro")}</p>
          {calendar.cohorts.length ? (
            <p className="mt-1 text-sm text-[var(--muted)]">{t("myCalendar.cohort", { cohorts: calendar.cohorts.map((one) => one.name).join(", ") })}</p>
          ) : null}
        </div>
        {calendar.entries.length ? <PrintButton label={t("myCalendar.print")} /> : null}
      </div>

      {calendar.entries.length === 0 ? (
        <p className="text-sm text-[var(--muted)]">{t("myCalendar.none")}</p>
      ) : (
        <div className="space-y-6">
          <Months entries={upcoming} t={t} day={day} today={today} severalCohorts={severalCohorts} />
          {past.length ? (
            <details className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-3 print:border-0 print:p-0" open={upcoming.length === 0}>
              <summary className="cursor-pointer text-sm font-semibold print:hidden">{t("myCalendar.showPast", { count: past.length })}</summary>
              <div className="mt-3">
                <Months entries={past} t={t} day={day} today={today} severalCohorts={severalCohorts} />
              </div>
            </details>
          ) : null}
        </div>
      )}
    </AppShell>
  );
}

type Day = (date: string | Date, options?: { short?: boolean }) => string;

function Months({ entries, t, day, today, severalCohorts }: { entries: CalendarEntry[]; t: Translate; day: Day; today: string; severalCohorts: boolean }) {
  const months = new Map<string, CalendarEntry[]>();
  for (const entry of entries) {
    const key = entry.date.slice(0, 7);
    months.set(key, [...(months.get(key) ?? []), entry]);
  }
  return (
    <div className="space-y-6">
      {[...months.entries()].map(([month, rows]) => (
        <section key={month} className="break-inside-avoid-page">
          <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-[var(--brand-primary)]">
            {new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" })}
          </h2>
          <table className="w-full text-sm">
            <tbody>
              {rows.map((entry, index) => (
                <tr key={`${entry.date}-${index}`} className={`border-t border-[var(--border)] ${entry.date === today ? "bg-[var(--brand-accent)]/10" : ""}`}>
                  <td className="w-40 py-2 pr-3 align-top whitespace-nowrap">
                    {entry.date === today ? <span className="font-semibold">{t("myCalendar.today")} </span> : null}
                    {day(entry.date, { short: true })}
                    {entry.time ? <span className="text-[var(--muted)]"> {entry.time.slice(0, 5)}</span> : null}
                  </td>
                  <td className="py-2 pr-3 align-top">
                    <span className={entry.type === "session" ? "" : "font-semibold"}>{label(t, entry)}</span>
                    {entry.where ? <span className="block text-xs text-[var(--muted)]">{entry.where}</span> : null}
                    {entry.candidateNumber ? (
                      <span className="block text-xs text-[var(--muted)]">
                        {t("myCalendar.candidate", { number: entry.candidateNumber })}
                      </span>
                    ) : null}
                    {severalCohorts ? <span className="block text-xs text-[var(--muted)]">{entry.cohortName}</span> : null}
                  </td>
                  <td className="py-2 text-right align-top print:hidden">
                    {entry.join && entry.date >= today ? (
                      <a
                        href={entry.join.href}
                        {...(entry.join.external ? { target: "_blank", rel: "noreferrer" } : {})}
                        className="text-[var(--brand-primary)] hover:underline"
                      >
                        {t("myCalendar.join")} →
                      </a>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
    </div>
  );
}

function label(t: Translate, entry: CalendarEntry): string {
  if (entry.type === "eisa") return t("myCalendar.eisa");
  if (entry.type === "due") return t("myCalendar.due", { title: entry.title ?? "" });
  if (entry.title) return entry.title;
  const kind = maybe(t, `session.kind.${entry.sessionKind}`) ?? entry.sessionKind ?? "";
  return entry.sequence ? `${kind} ${entry.sequence}` : kind;
}
