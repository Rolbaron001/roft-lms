import Link from "next/link";
import { notFound } from "next/navigation";
import { cohortAttendance, cohortSchedule, sessionChoices } from "@/lib/scheduling";
import { cohortClassNotes } from "@/lib/classroom-record";
import { cohortAnnouncementList } from "@/lib/announcements";
import { AnnounceForm } from "./announce-form";
import { RosterForm } from "@/app/people/roster-form";
import { cohortLeisa } from "@/lib/statutory-notification";
import { CohortLeisa } from "./leisa";
import { WelcomeForm } from "./welcome-form";
import { welcomeStatus } from "@/lib/welcome";
import { CohortFacilitator } from "./cohort-facilitator";
import { cohortGrid, cohortTaskList, taskProgress } from "@/lib/tracker";
import { cohortWem } from "@/lib/wem-tracker";
import { CohortTasks } from "./tasks";
import { RemoveCohort } from "./remove-cohort";
import { cohortUsage } from "@/lib/cohort-removal";
import { Rollout } from "./rollout";
import { Feedback } from "./feedback";
import { cohortFeedback, HOURS_TO_RESPOND } from "@/lib/feedback";
import { pageLocale, requirePermission, requireTenant, said } from "@/lib/request";
import { CohortError, getCohort, listCohorts } from "@/lib/cohorts";
import { templateForCohort } from "@/lib/rollout-templates";
import { blockedLearners, waitingOnProvider } from "@/lib/spine";
import { listPeople } from "@/lib/people";
import { stepTimings } from "@/lib/programme-reports";
import { vocabulary } from "@/lib/terms";
import { maybe } from "@/lib/i18n/maybe";
import { Rich } from "@/components/rich-text";
import { AppShell, Card } from "@/components/app-shell";
import { Guide } from "@/components/ui";
import { CohortNav } from "@/components/cohort-nav";
import { eisaWindow } from "@/lib/cohort-journey";
import { EisaDatesForm } from "./eisa/eisa-dates-form";
import {
  AddMember,
  RemoveMember,
  ReleaseControls,
  RolloutImport,
  TemplateDraft,
  Reschedule,
  ScheduleEditor,
} from "./cohort-controls";

/** Which compartment of the cohort a page shows (job sheet D74). */
export type CohortPart = "overview" | "learners" | "plan" | "sessions" | "induction" | "today" | "eisa" | "results";

/**
 * One cohort, one compartment at a time (job sheet D74, testing session of 1
 * December 2026). The cohort used to be a single long page with every card on
 * it; Heidi and Roland could not tell where one step ended and the next began.
 * Now each step of setting up and running a cohort is its own page, with the
 * guide at the top of each saying what is done and what comes next.
 *
 * Each compartment loads only what it shows, which also makes the day-to-day
 * page quicker (D76): the old page read attendance, the results grid, the
 * work-experience tracker and feedback every time anyone opened the cohort.
 *
 * The plan page passes its planner as `children`, shown above the date cards.
 *
 * The assessment grid uses the client's own words, from the consolidated cohort
 * workbook they run today, kept short because these sit in grid cells: C and
 * NYC are what an assessor writes. They are in the catalogue like any other
 * phrase (cohort.grid.*), so a language that abbreviates differently can.
 */
export async function CohortView({
  id,
  part,
  children,
}: {
  id: string;
  part: CohortPart;
  children?: React.ReactNode;
}) {
  const tenant = await requireTenant();
  const session = await requirePermission("enrolment:read_all");
  const { t, locale, day } = await pageLocale();
  const words = vocabulary(tenant.terminology, tenant.featureFlags, locale);

  let detail;
  try {
    detail = await getCohort(session, id);
  } catch (error) {
    if (error instanceof CohortError) notFound();
    throw error;
  }
  const cohortId = detail.cohort.id;
  const active = detail.members.filter((member) => member.leftAt === null);

  const canManage = session.permissions.includes("enrolment:manage");
  const canSchedule = session.permissions.includes("session:manage");
  const canRegister = session.permissions.includes("attendance:record");
  const canStatutory = session.permissions.includes("report:statutory");
  const canReadReports = session.permissions.includes("report:tenant");
  const scheduled = detail.cohort.releaseMode !== "open";
  const is = (...parts: CohortPart[]) => parts.includes(part);

  const removal = is("overview") && canManage ? await cohortUsage(session, cohortId).catch(() => null) : null;

  // Only what this compartment shows is read.
  const choices = is("overview", "sessions") ? await sessionChoices(session, cohortId) : null;
  const rollout = is("overview", "sessions", "induction", "eisa") ? await cohortSchedule(session, cohortId) : [];
  // The sessions the induction and EISA steps point to (D99).
  const ofKind = (...kinds: string[]) => rollout.filter((row) => kinds.includes(row.kind));
  const blocked = is("overview", "today")
    ? await said((await Promise.all(detail.courseIds.map((courseId) => blockedLearners(session, courseId)))).flat())
    : [];

  const canWelcome = canManage && (session.permissions.includes("user:invite") || session.permissions.includes("learner:create"));
  // The welcome gives the learners access, so it belongs to the induction (D99).
  const welcome = is("induction") && canWelcome ? await welcomeStatus(session, cohortId) : null;
  const leisa = is("learners") && canStatutory ? await said(await cohortLeisa(session, cohortId)) : null;
  const leisaGaps = leisa
    ? [...new Set(leisa.problems.map((problem) => problem.learner))].map((learner) => ({
        learner,
        userId: leisa.due.find((row) => `${row.firstName} ${row.lastName}` === learner)?.userId ?? null,
        fields: leisa.problems.filter((problem) => problem.learner === learner).map((problem) => problem.field),
      }))
    : [];
  // Only somebody who can change the register needs the list of who could join
  // it, and listPeople asks for a permission a read-only viewer may not hold.
  const onCohort = new Set(active.map((member) => member.userId));
  const candidates =
    is("learners") && canManage
      ? (await listPeople(session)).filter(
          (person) => person.status === "active" && person.roles.includes("learner") && !onCohort.has(person.id),
        )
      : [];

  // The programme's roll-out template, for drafting this cohort's calendar (D95).
  const template = is("plan") && canManage ? await templateForCohort(session, cohortId).catch(() => null) : null;
  const todayIso = new Date().toISOString().slice(0, 10);
  const runningNow = is("today")
    ? (await listCohorts(session)).filter(
        (one) =>
          one.startDate <= todayIso &&
          (!one.endDate || one.endDate >= todayIso) &&
          one.status !== "cancelled" &&
          one.status !== "finished",
      )
    : [];
  const announcements = is("today") ? await cohortAnnouncementList(session, cohortId) : [];
  const classNotes = is("today") ? await cohortClassNotes(session, cohortId) : [];
  const tasks = is("today") ? await cohortTaskList(session, cohortId) : [];
  const timings = is("today")
    ? (await Promise.all(detail.courseIds.map((courseId) => stepTimings(session, cohortId, courseId)))).flat()
    : [];
  const stalled = timings.filter((row) => row.inProgress > 0);

  const attendance = is("results") ? await cohortAttendance(session, cohortId) : null;
  const grid = is("results") ? await cohortGrid(session, cohortId) : null;
  const wem = is("results") ? await cohortWem(session, cohortId) : null;
  const feedbackRequests = is("results") && canReadReports ? await cohortFeedback(session, cohortId) : [];

  const how = t("guide.how");
  const guide = (keys: Parameters<typeof t>[0][]) => <Guide label={how} points={keys.map((key) => t(key))} />;
  const inductions = ofKind("induction", "workplace_induction");
  const mocks = ofKind("mock_eisa");
  const eisa = eisaWindow(detail.cohort.eisaDate, todayIso);
  const eisaState = !detail.cohort.eisaDate
    ? t("cohortView.eisaNoDate")
    : eisa.sat
      ? t("cohortView.eisaSat", { date: day(detail.cohort.eisaDate) })
      : eisa.due
        ? t("cohortView.eisaDue", { date: day(detail.cohort.eisaDate) })
        : t("cohortView.eisaOn", { date: day(detail.cohort.eisaDate) });
  // Sessions of one kind, each a way into its own page; or how to add one.
  const sessionList = (rows: typeof rollout, empty: string) =>
    rows.length === 0 ? (
      <p className="text-sm text-[var(--muted)]">
        {empty}{" "}
        <Link href={`/cohorts/${cohortId}/sessions`} className="text-[var(--brand-primary)] hover:underline">
          {t("cohortNav.step.sessions")} →
        </Link>
      </p>
    ) : (
      <ul className="space-y-1 text-sm">
        {rows.map((row) => (
          <li key={row.id}>
            <Link href={`/cohorts/${cohortId}/sessions/${row.id}`} className="hover:underline">
              {day(row.scheduledDate)}
              {row.startTime ? ` · ${row.startTime.slice(0, 5)}` : ""} · {row.title ?? t(`session.kind.${row.kind}` as Parameters<typeof t>[0])}
            </Link>
          </li>
        ))}
      </ul>
    );
  const learnerCount =
    active.length === 1
      ? t("cohort.oneLearner", { learner: words.lowerOne("learner") })
      : t("cohort.learners", { count: active.length, learners: words.lowerMany("learner") });

  return (
    <AppShell tenant={tenant} session={session}>
      <div className="mb-4">
        <Link href={part === "overview" ? "/cohorts" : `/cohorts/${cohortId}`} className="text-sm text-[var(--muted)] hover:underline">
          {part === "overview" ? t("cohort.back", { cohorts: words.many("cohort") }) : t("cohortView.back", { cohort: detail.cohort.name })}
        </Link>
        <h1 className="mt-2 text-xl font-semibold">{detail.cohort.name}</h1>
        <p className="mt-1 text-sm text-[var(--muted)]">
          {t("cohort.starts", { date: day(detail.cohort.startDate) })} · {learnerCount}
        </p>
        {detail.qualificationTitle ? (
          <p className="mt-1 text-sm text-[var(--muted)]">{t("cohort.walksQualification", { qualification: detail.qualificationTitle })}</p>
        ) : null}
        {choices ? (
          <p className="mt-1 text-sm text-[var(--muted)]">
            <CohortFacilitator
              cohortId={cohortId}
              current={detail.cohort.facilitatorId ?? null}
              facilitators={choices.facilitators}
              canChange={canManage}
            />
          </p>
        ) : null}
        {!scheduled ? <p className="mt-1 text-sm text-[var(--muted)]">{t("cohort.openAll")}</p> : null}
        {/* Delete while nothing has happened on it, or cancel (Roland, 2 December 2026). */}
        {removal ? (
          <div className="mt-3">
            <RemoveCohort cohortId={cohortId} name={detail.cohort.name} holds={removal.holds} removes={removal.removes} cancelled={removal.cancelled} />
          </div>
        ) : null}
      </div>

      <CohortNav cohortId={cohortId} current={part === "today" ? "run" : part} />

      <div className="space-y-6">
        {/* The overview: one line per step, each a way in. */}
        {is("overview") ? (
          <ul className="grid gap-3 sm:grid-cols-2">
            {[
              { key: "learners" as const, href: "learners", state: learnerCount },
              {
                key: "plan" as const,
                href: "plan",
                state:
                  detail.steps.length === 0
                    ? t("cohortView.noItems")
                    : t("cohortView.dated", { count: detail.steps.filter((step) => step.opensAt || step.dueAt).length, total: detail.steps.length }),
              },
              { key: "sessions" as const, href: "sessions", state: t("cohortView.sessions", { count: rollout.length }) },
              {
                key: "induction" as const,
                href: "induction",
                state: inductions.length === 0 ? t("cohortView.noInduction") : t("cohortView.inductionOn", { date: day(inductions[0].scheduledDate) }),
              },
              {
                key: "run" as const,
                href: "today",
                // Only those waiting on a release, not on their own earlier work (D93).
                state: blocked.some(waitingOnProvider)
                  ? t("cohortView.heldUp", { count: new Set(blocked.filter(waitingOnProvider).map((one) => one.userId)).size })
                  : t("cohortView.noneHeldUp"),
              },
              { key: "eisa" as const, href: "eisa", state: eisaState },
            ].map((item) => (
              <li key={item.key}>
                <Link
                  href={`/cohorts/${cohortId}/${item.href}`}
                  className="block rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-3 hover:bg-[var(--border)]/30"
                >
                  <span className="block font-semibold">{t(`cohortNav.step.${item.key}`)} →</span>
                  <span className="mt-0.5 block text-sm text-[var(--muted)]">{item.state}</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : null}

        {is("learners") ? (
          <Card
            section={{ id: "learners", label: t("cohortNav.section.learners") }}
            title={t("cohort.members", { count: active.length })}
            description={t("cohort.membersIntro", { course: words.lowerOne("course") })}
            guide={canManage ? guide(["cohortGuide.learners.1", "cohortGuide.learners.2", "cohortGuide.learners.3"]) : undefined}
          >
            {detail.members.length === 0 ? (
              <p className="text-sm text-[var(--muted)]">{t("cohort.nobody")}</p>
            ) : (
              <ul className="space-y-1 text-sm">
                {detail.members.map((member) => (
                  <li
                    key={member.userId}
                    className={`flex flex-wrap items-center justify-between gap-2 ${member.leftAt ? "opacity-60" : ""}`}
                  >
                    <span>
                      <Link href={`/people/${member.userId}`} className="hover:underline">
                        {member.firstName} {member.lastName}
                      </Link>
                      <span className="ml-2 text-xs text-[var(--muted)]">
                        {member.email}
                        {member.leftAt ? t("cohort.leftOn", { date: day(member.leftAt) }) : ""}
                      </span>
                    </span>
                    {canManage && !member.leftAt ? (
                      <RemoveMember cohortId={cohortId} userId={member.userId} name={`${member.firstName} ${member.lastName}`} />
                    ) : null}
                  </li>
                ))}
              </ul>
            )}

            {/* A list of learners straight into this cohort (job sheet D52 (6)), the LEISA included (D72). */}
            {canManage && (session.permissions.includes("user:invite") || session.permissions.includes("learner:create")) ? (
              <div className="mt-4 border-t border-[var(--border)] pt-4">
                <p className="text-sm font-medium">{t("cohort.addFromSheet")}</p>
                <p className="mb-2 text-xs text-[var(--muted)]">{t("cohort.addFromSheetIntro")}</p>
                <RosterForm extension={null} cohortId={cohortId} learnersOnly />
              </div>
            ) : null}

            {canManage ? (
              <div className="mt-4 border-t border-[var(--border)] pt-4">
                <AddMember
                  cohortId={cohortId}
                  candidates={candidates.map((person) => ({
                    id: person.id,
                    firstName: person.firstName,
                    lastName: person.lastName,
                    email: person.email,
                  }))}
                />
              </div>
            ) : null}
          </Card>
        ) : null}

        {/* The welcome, with each learner's link to set a password (D91). */}
        {/*
          Induction (D99, Heidi's fourth stage): the induction on the calendar,
          and the welcome that gives each learner access. Both already
          existed; here they are together, where the life cycle puts them.
        */}
        {is("induction") ? (
          <Card
            section={{ id: "induction", label: t("cohortNav.step.induction") }}
            title={t("cohortView.inductionTitle")}
            description={t("cohortView.inductionIntro")}
          >
            {sessionList(inductions, t("cohortView.noInductionHow"))}
          </Card>
        ) : null}

        {/*
          The external assessment (D99, Heidi's sixth and seventh stages): the
          dates, the registration list from 90 days before, the mock and the
          readiness. Each is an existing page; this step gathers them.
        */}
        {is("eisa") ? (
          <>
            <Card
              section={{ id: "eisa-dates", label: t("cohortView.eisaDates") }}
              title={t("cohortView.eisaDates")}
              description={eisaState}
              guide={guide(["cohortGuide.eisa.1", "cohortGuide.eisa.2", "cohortGuide.eisa.3"])}
            >
              {canManage ? (
                <EisaDatesForm
                  cohortId={cohortId}
                  registrationCloses={detail.cohort.eisaRegistrationDate}
                  eisaDate={detail.cohort.eisaDate}
                  note={detail.cohort.eisaNote}
                />
              ) : (
              <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
                <dt className="text-[var(--muted)]">{t("cohortView.eisaRegistrationCloses")}</dt>
                <dd>{detail.cohort.eisaRegistrationDate ? day(detail.cohort.eisaRegistrationDate) : "—"}</dd>
                <dt className="text-[var(--muted)]">{t("cohortView.eisaDate")}</dt>
                <dd>{detail.cohort.eisaDate ? day(detail.cohort.eisaDate) : "—"}</dd>
                {detail.cohort.eisaNote ? (
                  <>
                    <dt className="text-[var(--muted)]">{t("cohortView.eisaNote")}</dt>
                    <dd>{detail.cohort.eisaNote}</dd>
                  </>
                ) : null}
              </dl>
              )}
              <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm">
                <Link href={`/eisa/${cohortId}`} className="text-[var(--brand-primary)] hover:underline">
                  {t("cohortView.eisaRegister")} →
                </Link>
                {detail.cohort.qualificationId ? (
                  <Link href={`/readiness/${detail.cohort.qualificationId}`} className="text-[var(--brand-primary)] hover:underline">
                    {t("cohortView.eisaReadiness")} →
                  </Link>
                ) : null}
              </p>
            </Card>
            <Card section={{ id: "mock", label: t("session.kind.mock_eisa") }} title={t("session.kind.mock_eisa")} description={t("cohortView.mockIntro")}>
              {sessionList(mocks, t("cohortView.noMockHow"))}
            </Card>
          </>
        ) : null}

        {is("induction") && welcome && welcome.length > 0 ? (
          <Card
            section={{ id: "welcome", label: t("welcome.section") }}
            title={t("welcome.title")}
            description={t("welcome.intro")}
            guide={guide(["welcome.guide.1", "welcome.guide.2", "welcome.guide.3"])}
          >
            <WelcomeForm
              cohortId={cohortId}
              learners={welcome.map((row) => ({
                userId: row.userId,
                name: `${row.firstName} ${row.lastName}`,
                email: row.email,
                done: Boolean(row.usedAt || row.lastLoginAt),
                state: row.usedAt
                  ? t("welcome.state.set", { date: day(row.usedAt) })
                  : row.lastLoginAt
                    ? t("welcome.state.signedIn", { date: day(row.lastLoginAt) })
                    : row.sentAt
                      ? row.expiresAt && row.expiresAt < new Date()
                        ? t("welcome.state.expired", { date: day(row.sentAt) })
                        : t("welcome.state.sent", { date: day(row.sentAt) })
                      : t("welcome.state.notSent"),
              }))}
            />
          </Card>
        ) : null}

        {is("learners") && leisa ? (
          <Card
            section={{ id: "leisa", label: t("cohortNav.section.leisa") }}
            title={t("leisa.title")}
            description={t("leisa.intro")}
            guide={guide(["leisa.guide.1", "leisa.guide.2", "leisa.guide.3"])}
          >
            <CohortLeisa
              cohortId={cohortId}
              cohortName={detail.cohort.name}
              targetHours={tenant.leisaTargetHours}
              learners={leisa.due.map((row) => ({
                userId: row.userId,
                name: `${row.firstName} ${row.lastName}`,
                state: row.state,
                dueOn: row.dueOn,
                notifiedOn: row.notifiedOn,
                inductionOn: row.inductionOn,
                kind: row.kind,
              }))}
              gaps={leisaGaps}
            />
          </Card>
        ) : null}

        {is("plan") ? children : null}

        {is("plan") && canManage && detail.steps.length > 0 && scheduled ? (
          <Card
            section={{ id: "rollout", label: t("rolloutImport.title") }}
            title={t("rolloutImport.title")}
            description={t("rolloutImport.intro")}
            guide={guide(["cohortGuide.rollout.1", "cohortGuide.rollout.2", "cohortGuide.rollout.3", "cohortGuide.rollout.4"])}
          >
            <div className="space-y-4">
              {template ? <TemplateDraft cohortId={cohortId} template={{ programme: template.programme, filename: template.filename, gaps: template.gaps }} /> : null}
              <RolloutImport cohortId={cohortId} hasTemplate={Boolean(template)} />
            </div>
          </Card>
        ) : null}

        {is("plan") && canManage ? (
          <Card section={{ id: "move", label: t("cohort.move") }} title={t("cohort.move")} description={t("cohort.moveIntro")}>
            <Reschedule cohortId={cohortId} startDate={detail.cohort.startDate} />
          </Card>
        ) : null}

        {is("plan") ? (
          <Card
            section={{ id: "release", label: t("cohort.release", { course: words.one("course") }) }}
            title={t("cohort.release", { course: words.one("course") })}
            description={t("cohort.releaseIntro")}
            guide={guide(["cohortGuide.release.1", "cohortGuide.release.2"])}
          >
            {canManage ? (
              <ScheduleEditor
                cohortId={cohortId}
                startDate={detail.cohort.startDate}
                steps={detail.steps.map((step) => ({
                  id: step.id,
                  title: step.title,
                  kind: step.kind,
                  opensAfterDays: step.opensAfterDays,
                  dueAfterDays: step.dueAfterDays,
                  closesAfterDays: step.closesAfterDays,
                }))}
              />
            ) : detail.steps.length === 0 ? (
              <p className="text-sm text-[var(--muted)]">{t("cohort.noSteps", { course: words.lowerOne("course") })}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs uppercase tracking-wide text-[var(--muted)]">
                      <th className="pb-2">{t("cohort.step")}</th>
                      <th className="pb-2">{t("cohort.opens")}</th>
                      <th className="pb-2">{t("cohort.due")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detail.steps.map((step) => (
                      <tr key={step.id} className="border-t border-[var(--border)]">
                        <td className="py-2">{step.title ?? step.kind}</td>
                        <td className="py-2 tabular-nums">
                          {step.opensAt ? day(step.opensAt, { short: true }) : "—"}
                          {step.opensAfterDays !== null ? (
                            <span className="ml-2 text-xs text-[var(--muted)]">{t("cohort.day", { day: step.opensAfterDays })}</span>
                          ) : null}
                        </td>
                        <td className="py-2 tabular-nums">
                          {step.dueAt ? day(step.dueAt, { short: true }) : "—"}
                          {step.dueAfterDays !== null ? (
                            <span className="ml-2 text-xs text-[var(--muted)]">{t("cohort.day", { day: step.dueAfterDays })}</span>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        ) : null}

        {is("sessions") && choices ? (
          <Card
            section={{ id: "sessions", label: t("cohortNav.section.sessions") }}
            title={t("cohort.rollout")}
            description={t("cohort.rolloutIntro")}
            guide={guide(["cohortGuide.sessions.1", "cohortGuide.sessions.2", "cohortGuide.sessions.3", "cohortGuide.sessions.4"])}
          >
            <Rollout
              zone={tenant.timezone}
              cohortId={cohortId}
              sessions={rollout}
              canManage={canSchedule}
              canRegister={canRegister}
              choices={choices}
            />
          </Card>
        ) : null}

        {/* Every cohort running now, each a way in (Roland, 3 December 2026, D96). */}
        {is("today") && runningNow.length > 1 ? (
          <nav aria-label={t("cohortView.runningNow")} className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-3">
            <p className="text-sm font-semibold">{t("cohortView.runningNow")}</p>
            <p className="text-xs text-[var(--muted)]">{t("cohortView.runningNowIntro")}</p>
            <ul className="mt-2 flex flex-wrap gap-2 text-sm">
              {runningNow.map((one) => (
                <li key={one.id}>
                  {one.id === cohortId ? (
                    <span aria-current="page" className="inline-block rounded-md bg-[var(--brand-primary)] px-2.5 py-1 text-white">
                      {one.name}
                    </span>
                  ) : (
                    <Link href={`/cohorts/${one.id}/today`} className="inline-block rounded-md border border-[var(--border)] px-2.5 py-1 hover:bg-[var(--border)]/30">
                      {one.name}
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          </nav>
        ) : null}

        {/* Running it: what needs doing today, then how the cohort is getting on. */}
        {is("today") && canManage && detail.steps.length > 0 && scheduled ? (
          <Card
            section={{ id: "release", label: t("cohortNav.section.today") }}
            title={t("cohort.reachTitle")}
            description={t("cohort.reachIntro")}
            guide={guide(["cohortGuide.today.1", "cohortGuide.today.2", "cohortGuide.today.3"])}
          >
            <ReleaseControls
              cohortId={cohortId}
              steps={detail.steps.map((step) => ({
                id: step.id,
                title: step.title,
                kind: step.kind,
                released: step.released,
                releasedAt: step.releasedAt,
                opensAt: step.opensAt,
              }))}
            />
          </Card>
        ) : null}

        {is("today") && blocked.length > 0 ? (
          <Card
            section={{ id: "waiting", label: t("cohortNav.section.waiting") }}
            title={t("cohort.waiting", { count: blocked.length })}
            description={t("cohort.waitingIntro")}
            guide={guide(["cohortGuide.waiting.1", "cohortGuide.waiting.2"])}
          >
            <ul className="space-y-2">
              {blocked.map((row) => (
                <li key={row.userId} className="rounded-md border border-[var(--border)] px-4 py-3 text-sm">
                  <span className="font-medium">
                    {row.firstName} {row.lastName}
                  </span>
                  <span className="mt-0.5 block">
                    <Rich text={t("cohort.stuckAt")} parts={{ step: <strong>{row.stepTitle}</strong> }} />
                  </span>
                  <span className="mt-0.5 block text-xs text-[var(--muted)]">{row.blockedBy.join(" ")}</span>
                </li>
              ))}
            </ul>
          </Card>
        ) : null}

        {is("today") && timings.some((row) => row.opened > 0) ? (
          <Card section={{ id: "progress", label: t("cohortNav.section.progress") }} title={t("cohort.progress")} description={t("cohort.progressIntro")}>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs uppercase tracking-wide text-[var(--muted)]">
                    <th className="pb-2">{t("cohort.step")}</th>
                    <th className="pb-2">{t("cohort.opened")}</th>
                    <th className="pb-2">{t("cohort.finished")}</th>
                    <th className="pb-2">{t("cohort.stillOn")}</th>
                    <th className="pb-2">{t("cohort.median")}</th>
                    <th className="pb-2">{t("cohort.longest")}</th>
                  </tr>
                </thead>
                <tbody>
                  {timings.map((row) => (
                    <tr key={row.stepId} className="border-t border-[var(--border)]">
                      <td className="py-2 pr-3">{row.title}</td>
                      <td className="py-2 pr-3 tabular-nums">{row.opened}</td>
                      <td className="py-2 pr-3 tabular-nums">{row.completed}</td>
                      <td className="py-2 pr-3 tabular-nums">{row.inProgress > 0 ? <strong>{row.inProgress}</strong> : row.inProgress}</td>
                      <td className="py-2 pr-3 tabular-nums">{row.medianDays === null ? "—" : row.medianDays}</td>
                      <td className="py-2 tabular-nums">{row.longestDays === null ? "—" : row.longestDays}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {stalled.length > 0 ? (
              <p className="mt-3 text-sm text-[var(--muted)]">
                {stalled.length === 1
                  ? t("cohort.stalledOne", { steps: stalled.map((row) => row.title).join(", ") })
                  : t("cohort.stalledMany", { count: stalled.length, steps: stalled.map((row) => row.title).join(", ") })}
              </p>
            ) : null}
          </Card>
        ) : null}

        {/* The facilitator's announcements to the cohort (job sheet D52 (1)). */}
        {is("today") && (canSchedule || announcements.length > 0) ? (
          <Card section={{ id: "announcements", label: t("cohortNav.section.announcements") }} title={t("announce.title")} description={t("announce.intro")}>
            {canSchedule ? <AnnounceForm cohortId={cohortId} /> : null}
            {announcements.length > 0 ? (
              <ul className="mt-4 divide-y divide-[var(--border)] text-sm">
                {announcements.map((entry) => (
                  <li key={entry.id} className="py-2">
                    <p className="flex flex-wrap items-baseline justify-between gap-3">
                      <Link href={`/announcements/${entry.id}`} className="font-medium hover:underline">
                        {entry.subject}
                      </Link>
                      <span className="text-xs text-[var(--muted)]">
                        {day(entry.postedAt)}
                        {entry.author ? ` · ${entry.author}` : ""}
                        {entry.emailed ? ` · ${t("announce.emailed")}` : ""}
                      </span>
                    </p>
                    <p className="mt-0.5 line-clamp-2 whitespace-pre-line text-[var(--muted)]">{entry.body}</p>
                  </li>
                ))}
              </ul>
            ) : null}
          </Card>
        ) : null}

        {/* The cohort's class notes (job sheet D41, phase C). */}
        {is("today") && classNotes.length > 0 ? (
          <Card section={{ id: "class-notes", label: t("cohortNav.section.classNotes") }} title={t("notes.list")} description={t("notes.listIntro")}>
            <ul className="divide-y divide-[var(--border)] text-sm">
              {classNotes.map((entry) => (
                <li key={entry.sessionId} className="flex flex-wrap items-baseline justify-between gap-3 py-2">
                  <Link
                    href={entry.publishedAt ? `/classroom/${entry.sessionId}/notes` : `/classroom/${entry.sessionId}/record`}
                    className="font-medium hover:underline"
                  >
                    {entry.title ?? maybe(t, `session.kind.${entry.kind}`) ?? entry.kind}
                    {!entry.title && entry.sequence && entry.kind === "lecture" ? ` ${entry.sequence}` : ""}
                  </Link>
                  <span className="text-xs text-[var(--muted)]">
                    {day(entry.scheduledDate)}
                    {entry.publishedAt ? "" : ` · ${t("notes.waiting")}`}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        ) : null}

        {is("today") ? (
          <Card section={{ id: "tasks", label: t("cohortNav.section.tasks") }} title={t("cohort.work")} description={t("cohort.workIntro")}>
            <CohortTasks cohortId={cohortId} tasks={tasks} progress={taskProgress(tasks)} canManage={canSchedule} />
          </Card>
        ) : null}

        {/* Attendance and results: how the cohort is getting on. */}
        {is("results") && attendance && grid && wem ? (
          <>
            {attendance.countable === 0 && grid.assessments.length === 0 && wem.modules.length === 0 ? (
              <p className="text-sm text-[var(--muted)]">{t("cohortView.nothingYet")}</p>
            ) : null}

            {attendance.countable > 0 ? (
              <Card section={{ id: "attendance", label: t("cohortNav.section.attendance") }} title={t("cohort.attendance")} description={t("cohort.attendanceIntro")}>
                <p className="mb-3 text-sm text-[var(--muted)]">
                  {t("cohort.held", { held: attendance.held, countable: attendance.countable })}
                  {attendance.targetPercent !== null ? ` ${t("cohort.target", { percent: attendance.targetPercent })}` : ""}
                </p>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left text-xs uppercase tracking-wide text-[var(--muted)]">
                        <th className="pb-2">{words.one("learner")}</th>
                        <th className="pb-2">{t("cohort.present")}</th>
                        <th className="pb-2">{t("cohort.absent")}</th>
                        <th className="pb-2">{t("cohort.excused")}</th>
                        <th className="pb-2">{t("cohort.toDate")}</th>
                        <th className="pb-2">{t("cohort.overall")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {attendance.learners.map((line) => (
                        <tr key={line.userId} className="border-t border-[var(--border)]">
                          <td className="py-2 pr-3">{line.name}</td>
                          <td className="py-2 pr-3 tabular-nums">{line.present}</td>
                          <td className="py-2 pr-3 tabular-nums">{line.absent}</td>
                          <td className="py-2 pr-3 tabular-nums">{line.excused}</td>
                          <td className={`py-2 pr-3 tabular-nums ${line.belowTarget ? "font-semibold text-[var(--danger)]" : ""}`}>
                            {line.toDatePercent}%
                            {line.belowTarget ? <span className="ml-1 text-xs font-normal">{t("cohort.belowTarget")}</span> : null}
                          </td>
                          <td className="py-2 tabular-nums">{line.overallPercent}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            ) : null}

            {grid.assessments.length > 0 && grid.learners.length > 0 ? (
              <Card section={{ id: "results", label: t("cohortNav.section.results") }} title={t("cohort.assessment")} description={t("cohort.assessmentIntro")}>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left text-xs uppercase tracking-wide text-[var(--muted)]">
                        <th className="pb-2 pr-3">{words.one("learner")}</th>
                        {grid.assessments.map((column) => (
                          <th key={column.id} className="pb-2 pr-3">
                            <span className="block">{column.title}</span>
                            {column.dueOn ? <span className="block font-normal normal-case tabular-nums">{day(column.dueOn, { short: true })}</span> : null}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {grid.learners.map((row) => (
                        <tr key={row.userId} className="border-t border-[var(--border)]">
                          <td className="py-2 pr-3 whitespace-nowrap">
                            {row.name}
                            {row.leftAt ? <span className="ml-2 text-xs text-[var(--muted)]">{t("cohort.left")}</span> : null}
                          </td>
                          {row.cells.map((cell) => (
                            <td key={cell.assessmentId} className="py-2 pr-3 whitespace-nowrap" title={cell.on ?? undefined}>
                              {cell.status === "not_started" ? "—" : (maybe(t, `cohort.grid.${cell.status}`) ?? cell.status)}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="mt-3 text-xs text-[var(--muted)]">{t("cohort.absentNote")}</p>
              </Card>
            ) : null}

            {/* Work experience, from the logbooks (D20). */}
            {wem.modules.length > 0 && wem.learners.length > 0 ? (
              <Card
                section={{ id: "wem", label: t("cohortNav.section.wem") }}
                title={t("wem.title")}
                description={t("wem.intro")}
                guide={guide(["wem.guide.1", "wem.guide.2", "wem.guide.3"])}
              >
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left text-xs uppercase tracking-wide text-[var(--muted)]">
                        <th className="pb-2 pr-3">{words.one("learner")}</th>
                        {wem.modules.map((module) => (
                          <th key={module.id} className="pb-2 pr-3" title={module.title}>
                            <span className="block">{module.code}</span>
                            {module.notionalHours ? (
                              <span className="block font-normal normal-case">{t("wem.notional", { hours: module.notionalHours })}</span>
                            ) : null}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {wem.learners.map((row) => (
                        <tr key={row.userId} className="border-t border-[var(--border)]">
                          <td className="py-2 pr-3 whitespace-nowrap">{row.name}</td>
                          {row.cells.map((cell) => (
                            <td key={cell.moduleId} className={`py-2 pr-3 whitespace-nowrap ${cell.stage === "none" ? "text-[var(--muted)]" : ""}`}>
                              {t(`wem.stage.${cell.stage}`)}
                              {cell.hours !== null ? <span className="ml-1 tabular-nums text-[var(--muted)]">· {t("wem.hours", { hours: cell.hours })}</span> : null}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            ) : null}

            {canReadReports ? (
              <Card
                section={{ id: "feedback", label: t("cohortNav.section.feedback") }}
                title={t("cohort.feedback", { programme: words.one("programme") })}
                description={t("cohort.feedbackIntro", { hours: HOURS_TO_RESPOND })}
              >
                <Feedback
                  cohortId={cohortId}
                  zone={tenant.timezone}
                  assessments={grid.assessments.map((column) => ({ id: column.id, title: column.title }))}
                  requests={feedbackRequests}
                  canAsk={canManage}
                />
              </Card>
            ) : null}
          </>
        ) : null}
      </div>
    </AppShell>
  );
}
