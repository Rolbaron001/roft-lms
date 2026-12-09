import Link from "next/link";
import { currentLocale, pageDates, pageT, requireCapability, requirePermission } from "@/lib/request";
import {
  registrationDue,
  upcomingSittings,
} from "@/lib/eisa-registration";
import {
  shouldAskForNextYear,
  sittingDatesNotice,
} from "@/lib/eisa-sitting-notice";
import { dateInZone } from "@/lib/timezone";
import { vocabulary } from "@/lib/terms";
import { AppShell } from "@/components/app-shell";
import { Card } from "@/components/ui";
import { SittingForm } from "./sitting-form";
import { cohortsAgainstSchedule } from "@/lib/eisa-schedule";

/**
 * The external assessment calendar, and who has to be registered by when.
 *
 * The dates arrive in an email from the assessment quality partner and
 * registration closes about three months ahead of a sitting. That gap is the
 * failure: a cohort finishing in November is entered for a sitting whose
 * deadline passed in August, and nobody notices until it has.
 */
export default async function EisaPage() {
  const tenant = await requireCapability("qualifications");
  const session = await requirePermission("enrolment:read_all");
  const t = await pageT();
  const { day } = await pageDates();
  const words = vocabulary(tenant.terminology, tenant.featureFlags, await currentLocale());

  const today = dateInZone(new Date(), tenant.timezone);
  const [sittings, due, againstSchedule] = await Promise.all([
    upcomingSittings(session, today),
    registrationDue(session, today),
    cohortsAgainstSchedule(session),
  ]);

  const urgent = due.filter((row) => row.urgent);

  // Heidi, 16 September: the dates "change every year and are only released in
  // December of each year". So an empty calendar is the ordinary state of
  // affairs for most of the year rather than something somebody neglected.
  const notice = sittingDatesNotice(today);
  const askForNextYear =
    sittings.length > 0 &&
    shouldAskForNextYear(
      today,
      sittings.map((sitting) => sitting.sittingDate),
    );
  const canManage = session.permissions.includes("enrolment:manage");

  return (
    <AppShell tenant={tenant} session={session}>
      <div className="mb-6">
        <h1 className="text-xl font-semibold">{t("eisa.title")}</h1>
        <p className="mt-1 max-w-2xl text-sm text-[var(--muted)]">{t("eisa.intro")}</p>
      </div>

      {urgent.length > 0 ? (
        <div className="mb-6">
          <Card
            title={t("eisa.registerNow", { count: urgent.length })}
            description={t("eisa.registerNowIntro")}
          >
            <ul className="space-y-1 text-sm">
              {urgent.map((row) => (
                <li key={`${row.sittingId}:${row.cohortId}`}>
                  <Link
                    href={`/eisa/${row.cohortId}?sitting=${row.sittingId}`}
                    className="font-medium hover:underline"
                  >
                    {row.cohortName}
                  </Link>
                  <span className="ml-2 text-[var(--danger)]">
                    {t("eisa.closes", { date: row.registrationCloses })}
                  </span>
                  <span className="ml-2 text-[var(--muted)]">
                    {t("eisa.for", { sitting: row.sittingName })}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      ) : null}

      <Card section={{ id: "sittings", label: t("eisa.sittings") }} title={t("eisa.sittings")} description={t("eisa.sittingsIntro")}>
        {sittings.length === 0 ? (
          <p className="text-sm text-[var(--muted)]">{notice.text}</p>
        ) : (
          <div className="overflow-x-auto">
            {/*
              December, and next year's letter should be out. Said here rather
              than as a warning banner: nothing is wrong yet, and a calendar
              that ends is the thing somebody is looking at anyway.
            */}
            {askForNextYear ? (
              <p className="mb-3 text-sm text-[var(--muted)]">{t("eisa.nextYear")}</p>
            ) : null}
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wide text-[var(--muted)]">
                  <th className="pb-2 pr-3">{t("eisa.sitting")}</th>
                  <th className="pb-2 pr-3">{t("eisa.qualification")}</th>
                  <th className="pb-2 pr-3">{t("eisa.registrationCloses")}</th>
                  <th className="pb-2">{t("eisa.date")}</th>
                </tr>
              </thead>
              <tbody>
                {sittings.map((sitting) => (
                  <tr key={sitting.id} className="border-t border-[var(--border)]">
                    <td className="py-2 pr-3">
                      {sitting.name}
                      {sitting.assessmentQualityPartner ? (
                        <span className="block text-xs text-[var(--muted)]">
                          {sitting.assessmentQualityPartner}
                        </span>
                      ) : null}
                    </td>
                    <td className="py-2 pr-3 text-[var(--muted)]">
                      {sitting.qualificationTitle ?? t("eisa.all")}
                    </td>
                    <td className="py-2 pr-3 tabular-nums">{sitting.registrationCloses}</td>
                    <td className="py-2 tabular-nums">{day(sitting.sittingDate, { short: true })}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {canManage ? (
          <div className="mt-4 border-t border-[var(--border)] pt-4">
            <SittingForm />
          </div>
        ) : null}
      </Card>

      {/* Each running cohort's end against the published sittings (D112). */}
      {sittings.length > 0 && againstSchedule.length > 0 ? (
        <div className="mt-6">
          <Card
            section={{ id: "cohort-sittings", label: t("sched.title") }}
            title={t("sched.title")}
            description={t("sched.intro")}
          >
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wide text-[var(--muted)]">
                  <th className="pb-2 pr-3">{t("sched.cohort")}</th>
                  <th className="pb-2 pr-3">{t("sched.ends")}</th>
                  <th className="pb-2 pr-3">{t("sched.sitting")}</th>
                  <th className="pb-2">{t("sched.state")}</th>
                </tr>
              </thead>
              <tbody>
                {againstSchedule.map((row) => (
                  <tr key={row.cohortId} className="border-t border-[var(--border)] align-top">
                    <td className="py-2 pr-3">
                      <Link href={`/cohorts/${row.cohortId}/eisa#eisa-dates`} className="hover:underline">
                        {row.cohortName}
                      </Link>
                    </td>
                    <td className="py-2 pr-3 tabular-nums">{row.endDate ? day(row.endDate, { short: true }) : "—"}</td>
                    <td className="py-2 pr-3">
                      {row.suggested ? `${row.suggested.name}, ${day(row.suggested.sittingDate, { short: true })}` : "—"}
                    </td>
                    <td className="py-2 text-[var(--muted)]">
                      {!row.endDate
                        ? t("sched.stateNoEnd")
                        : !row.suggested
                          ? t("sched.stateNone")
                          : row.matches
                            ? t("sched.stateSet")
                            : t("sched.stateToSet")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </div>
      ) : null}

      {due.length > 0 ? (
        <div className="mt-6">
          <Card
            title={t("eisa.toEnter", { cohorts: words.many("cohort") })}
            description={t("eisa.toEnterIntro")}
          >
            <ul className="space-y-1 text-sm">
              {due.map((row) => (
                <li key={`${row.sittingId}:${row.cohortId}`}>
                  <Link
                    href={`/eisa/${row.cohortId}?sitting=${row.sittingId}`}
                    className="hover:underline"
                  >
                    {row.cohortName}
                  </Link>
                  <span className="ml-2 text-[var(--muted)]">
                    {t("eisa.closesFor", { sitting: row.sittingName, date: row.registrationCloses })}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      ) : null}
    </AppShell>
  );
}
