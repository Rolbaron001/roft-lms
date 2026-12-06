import Link from "next/link";
import { pageLocale, requirePermission, requireTenant, said } from "@/lib/request";
import { listCohorts, qualificationsForCohorts } from "@/lib/cohorts";
import { listCourses } from "@/lib/authoring";
import { maybe } from "@/lib/i18n/maybe";
import { EmptyState } from "@/components/empty-state";
import { AppShell, StatusBadge } from "@/components/app-shell";
import { NewCohort } from "./new-cohort";
import { RosterForm } from "@/app/people/roster-form";
import { Card, Guide } from "@/components/ui";
import { extensionState } from "@/lib/extensions";
import { vocabulary } from "@/lib/terms";
import { eligibleStaff, programmeStaffFor } from "@/lib/programme-staff";
import { AssignedNote } from "@/components/assigned-note";
import { lifecycleOverview } from "@/lib/cohort-lifecycle";
import { ALERT_EDGE, StageMark } from "@/components/lifecycle-bits";
import { stageWords } from "@/components/lifecycle-words";

/**
 * The cohorts a provider is running.
 *
 * The difference between a system that holds a programme and one that runs
 * it: a group with a start date, and every deadline measured from it.
 */
export default async function CohortsPage({ searchParams }: { searchParams: Promise<{ for?: string }> }) {
  // "?for=qualification:<id>" from a qualification's step map: the form opens
  // already walking it.
  const wanted = (await searchParams).for;
  const tenant = await requireTenant();
  const session = await requirePermission("enrolment:read_all");
  const { t, locale, day } = await pageLocale();
  const words = vocabulary(tenant.terminology, tenant.featureFlags, locale);

  // A cohort usually arrives as a spreadsheet of names, so the same import that
  // sits under People is offered here too - this is where somebody is when
  // they have one in front of them.
  // An SDF may import learners only (learner:create, job sheet D52 (6)).
  const canInvite = session.permissions.includes("user:invite") || session.permissions.includes("learner:create");
  const learnersOnly = !(session.permissions.includes("user:invite") && session.permissions.includes("user:manage_roles"));
  const extension = canInvite ? await said(await extensionState(session)) : null;
  const cohorts = await listCohorts(session);
  // What the separate tracker page used to show (D105, 6 December 2026): each
  // cohort's stage, where it stands, and the next thing due, with the four
  // figures across the top. The detail is on each cohort's own tracker.
  const overview = await lifecycleOverview(session);
  const lifeOf = new Map(overview.cohorts.map((one) => [one.cohort.id, one]));
  const kpis = [
    { key: "life.kpi.active" as const, value: overview.kpis.activeCohorts },
    { key: "life.kpi.pendingQcto" as const, value: overview.kpis.pendingQcto },
    { key: "life.kpi.eisaAlerts" as const, value: overview.kpis.eisaAlerts },
    { key: "life.kpi.atRisk" as const, value: overview.kpis.atRisk },
  ];

  // Only fetched for somebody who can actually start one: listCourses asks for
  // a permission a read-only viewer of this page does not necessarily hold.
  const canManage = session.permissions.includes("enrolment:manage");
  const courses = canManage ? await listCourses(session) : [];
  const walkable = canManage ? await qualificationsForCohorts(session) : [];
  // Who may facilitate, and whom each programme names (job sheet D27).
  const facilitators = canManage && session.permissions.includes("user:read") ? (await eligibleStaff(session)).facilitator : [];
  const named: Record<string, string[]> = {};
  if (facilitators.length) {
    for (const qualification of walkable) {
      named[`qualification:${qualification.id}`] = (await programmeStaffFor(session, { qualificationId: qualification.id })).filter((row) => row.capacity === "facilitator").map((row) => row.userId);
    }
    for (const course of courses.filter((one) => one.status === "published")) {
      named[`course:${course.id}`] = (await programmeStaffFor(session, { courseId: course.id })).filter((row) => row.capacity === "facilitator").map((row) => row.userId);
    }
  }

  return (
    <AppShell tenant={tenant} session={session}>
      <AssignedNote session={session} />
      <div className="mb-6">
        <h1 className="text-xl font-semibold">{words.many("cohort")}</h1>
        <p className="mt-1 max-w-2xl text-sm text-[var(--muted)]">{t("cohorts.intro")}</p>
        {canManage ? (
          <div className="max-w-2xl">
            <Guide
              label={t("cohortsGuide.label")}
              points={[
                t("cohortsGuide.1"),
                t("cohortsGuide.2"),
                t("cohortsGuide.3"),
                t("cohortsGuide.4"),
                t("cohortsGuide.5"),
                t("cohortsGuide.6"),
                t("cohortsGuide.7"),
                t("cohortsGuide.8"),
              ]}
            />
          </div>
        ) : null}
      </div>

      {canManage ? (
        <div className="mb-6">
          <NewCohort
            words={{
              cohort: words.lowerOne("cohort"),
              course: words.lowerOne("course"),
              courses: words.lowerMany("course"),
              Course: words.one("course"),
            }}
            courses={courses.map((course) => ({
              id: course.id,
              title: course.title,
              status: course.status,
              version: course.version,
            }))}
            qualifications={walkable}
            facilitators={facilitators}
            named={named}
            startWith={wanted && walkable.some((one) => `qualification:${one.id}` === wanted) ? wanted : undefined}
          />
        </div>
      ) : null}

      {cohorts.length === 0 ? (
        <EmptyState title={t("cohorts.noneTitle", { cohorts: words.lowerMany("cohort") })}>
          {canManage
            ? t("cohorts.none", { cohort: words.lowerOne("cohort"), course: words.lowerOne("course") })
            : t("cohorts.noneAssigned", { cohorts: words.lowerMany("cohort"), cohort: words.lowerOne("cohort") })}
        </EmptyState>
      ) : (
        <>
          {overview.cohorts.length > 0 ? (
            <ul className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {kpis.map((kpi) => (
                <li key={kpi.key} className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-3">
                  <span className="block text-2xl font-semibold tabular-nums">{kpi.value}</span>
                  <span className="mt-0.5 block text-sm text-[var(--muted)]">{t(kpi.key)}</span>
                </li>
              ))}
            </ul>
          ) : null}
          <ul className="space-y-2">
            {cohorts.map((cohort) => {
              const life = lifeOf.get(cohort.id);
              return (
                <li
                  key={cohort.id}
                  className={`flex flex-wrap items-center justify-between gap-3 rounded-md border border-[var(--border)] bg-[var(--surface)] px-4 py-3 ${life?.alert ? ALERT_EDGE[life.alert] : ""}`}
                >
                  <span className="text-sm">
                    <Link href={`/cohorts/${cohort.id}`} className="font-medium hover:underline">
                      {cohort.name}
                    </Link>
                    {cohort.code ? (
                      <span className="ml-2 font-mono text-xs text-[var(--muted)]">{cohort.code}</span>
                    ) : null}
                    <span className="block text-xs text-[var(--muted)]">
                      {t("cohorts.starts", { course: cohort.courseTitle, date: day(cohort.startDate) })}
                      {life ? ` · ${t("life.enrolment")}: ${life.counts.enrolled}/${life.counts.expected}` : ""}
                      {life?.cohort.clientName ? ` · ${life.cohort.clientName}` : ""}
                    </span>
                    {life ? (() => {
                      // Step 1 of what the cohort's own page lists, so the two never disagree.
                      const next = life.nextSteps[0] ?? life.nextPoint;
                      const overdue = life.track.filter((one) => one.state === "overdue").length;
                      return next ? (
                        <span className="mt-1 block text-xs">
                          <span className="text-[var(--muted)]">{t("life.nextHead")}: </span>
                          <Link href={next.href} className="font-medium text-[var(--brand-primary)] hover:underline">
                            {t(`track.do.${next.key}` as Parameters<typeof t>[0])}
                          </Link>
                          {overdue > 0 ? <span className="ml-2 font-medium text-[var(--danger)]">{t("track.overdueCount", { count: overdue })}</span> : null}
                        </span>
                      ) : null;
                    })() : null}
                  </span>
                  <span className="flex items-center gap-3">
                    {life ? (
                      <Link href={`/cohorts/${cohort.id}#tracker`} className="hover:opacity-80">
                        <StageMark stage={life.stage} label={stageWords(t, life.stage)} />
                      </Link>
                    ) : (
                      <StatusBadge
                        status={cohort.status}
                        label={maybe(t, `cohortStatus.${cohort.status}`) ?? undefined}
                      />
                    )}
                    <Link
                      href={`/cohorts/${cohort.id}`}
                      className="rounded-md border border-[var(--border)] px-3 py-1.5 text-sm font-medium"
                    >
                      {t("common.open")}
                    </Link>
                  </span>
                </li>
              );
            })}
          </ul>
        </>
      )}

      {canInvite ? (
        <div className="mt-6">
          <Card title={t("cohorts.roster")} description={t("cohorts.rosterIntro")}>
            <RosterForm
              extension={
                extension?.registered && session.permissions.includes("extension:use")
                  ? {
                      on: extension.on,
                      available: extension.availability?.available ?? false,
                    }
                  : null
              }
              cohorts={canManage ? cohorts.filter((one) => one.status !== "finished" && one.status !== "cancelled").map((one) => ({ id: one.id, name: one.name })) : []}
              learnersOnly={learnersOnly}
            />
          </Card>
        </div>
      ) : null}
    </AppShell>
  );
}
