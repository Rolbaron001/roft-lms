import Link from "next/link";
import { localeFor, pageDates, requireSession, requireTenant } from "@/lib/request";
import { maybe, translator, type Translate } from "@/lib/i18n";
import { vocabulary } from "@/lib/terms";
import { myEnrolments } from "@/lib/enrolment";
import { listMyCertificates } from "@/lib/certificates";
import { listStatementsFor } from "@/lib/statement-of-results";
import { myLearningPaths } from "@/lib/learning-paths";
import { learnerQualifications } from "@/lib/learner-qualification";
import { AppShell, Card, StatusBadge, menuSections } from "@/components/app-shell";
import { Shortcuts } from "@/components/shortcuts";
import { feedbackOwedBy } from "@/lib/feedback";
import { learnerBadges } from "@/lib/badges";
import { listAssessorQueue, listModerationQueue } from "@/lib/assessment";
import { adminDashboard } from "@/lib/dashboard";
import { PageNav } from "@/components/page-nav";
import { AdminDashboardView } from "./admin-dashboard";
import { RoleDashboardView } from "./role-dashboard";
import { chooseRoleAction } from "./role-actions";
import { RoleButton } from "@/components/role-button";
import { RoleIntro } from "./role-intro";
import { accessEndsFor, isGuest, qualificationsOpenToGuests } from "@/lib/guest";
import { introFor, introsFor } from "@/lib/role-intros";
import { displayRoles, roleLabelKey } from "@/lib/roles";
import { besideAdministrator, combineDashboards, type RoleDashboard } from "@/lib/dashboard-kit";
import { adminRound, roundFromDashboard, type DailyRound } from "@/lib/daily-round";
import { DailyRoundGuide } from "@/components/daily-round";
import { FacilitatorJourney, mostPressing } from "@/components/facilitator-journey";
import { AssessorCohorts } from "@/components/assessor-cohorts";
import { assessorCohorts } from "@/lib/assessor-cohorts";
import { facilitatorJourneys } from "@/lib/facilitator-journey";
import { learnerJourneys } from "@/lib/learner-journey";
import { LearnerJourneyCards } from "@/components/learner-journey";
import {
  assessorDashboard,
  coachDashboard,
  facilitatorCohorts,
  facilitatorDashboard,
  learnerDashboard,
  managerDashboard,
  moderatorDashboard,
  platformDashboard,
  sdfDashboard,
  verifierDashboard,
} from "@/lib/role-dashboards";

function dueLabel(t: Translate, dueDate: Date | null, status: string): string | null {
  if (!dueDate || status === "completed") return null;

  const days = Math.ceil(
    (dueDate.getTime() - Date.now()) / (1000 * 60 * 60 * 24),
  );

  if (days < 0) {
    return Math.abs(days) === 1 ? t("home.overdueOne") : t("home.overdueMany", { days: Math.abs(days) });
  }
  if (days === 0) return t("home.dueToday");
  if (days === 1) return t("home.dueTomorrow");
  return t("home.dueIn", { days });
}

export default async function HomePage() {
  const tenant = await requireTenant();
  const session = await requireSession();
  // In the person's language (job sheet D9).
  const locale = localeFor(tenant, session);
  const t = translator(locale);
  const { day } = await pageDates();
  const date = (at: Date) => day(at);
  const words = vocabulary(tenant.terminology, tenant.featureFlags, locale);

  // A Guest (D51) holds none of a learner's or staff member's own records, so
  // their home is the introduction and what has been opened to them.
  if (isGuest(session)) {
    const open = await qualificationsOpenToGuests(session);
    const endsAt = (await accessEndsFor(session))?.toISOString().slice(0, 10) ?? null;
    return (
      <AppShell tenant={tenant} session={session}>
        <div className="mb-6">
          <h1 className="text-xl font-semibold">
            {session.firstName} {session.lastName}
          </h1>
          <div className="mt-2 flex flex-wrap gap-2">
            <span className="rounded-full px-3 py-1 text-xs font-medium text-white" style={{ background: "var(--brand-primary)" }}>
              {t("role.guest")}
            </span>
          </div>
          {endsAt ? <p className="mt-2 text-xs text-[var(--muted)]">{t("guestHome.ends", { date: day(endsAt) })}</p> : null}
        </div>
        <RoleIntro intros={["guest"]} permissions={session.permissions} t={t} />
        <section id="open-to-guests" className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4">
          <h2 className="text-sm font-semibold">{t("guestHome.title")}</h2>
          <p className="mt-1 text-xs text-[var(--muted)]">{t("guestHome.intro")}</p>
          {open.length === 0 ? (
            <p className="mt-3 text-sm text-[var(--muted)]">{t("guestHome.none")}</p>
          ) : (
            <ul className="mt-3 space-y-2">
              {open.map((qualification) => (
                <li key={qualification.id}>
                  <Link href={`/qualifications/${qualification.id}/learner`} className="block rounded-md border border-[var(--border)] px-3 py-2 text-sm hover:border-[var(--brand-accent)]">
                    <span className="font-medium">{qualification.title}</span>
                    {qualification.saqaId ? <span className="text-[var(--muted)]"> · SAQA {qualification.saqaId}</span> : null}
                    {qualification.nqfLevel ? <span className="text-[var(--muted)]"> · NQF {qualification.nqfLevel}</span> : null}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </AppShell>
    );
  }

  // Feedback forms this person still owes. On the front page rather than behind
  // a notification, because a form nobody sees is a response rate nobody has.
  const owed = await feedbackOwedBy(session, session.userId);

  // Badges. On the front page rather than a profile nobody visits, because the
  // whole point is that recognition arrives on the day the work is finished
  // and is seen - formal certification is months away and the client has lost
  // learners in that gap.
  const earned = await learnerBadges(session, session.userId);
  // The Statement of Results is the document a learner is required to carry to
  // the external assessment, so the place they look for it is their own front
  // page. It was reachable only from the readiness screen, which is staff-side:
  // the learner could open their own statement but had no link that led there.
  const [enrolments, certificates, paths, statements] = await Promise.all([
    myEnrolments(session),
    listMyCertificates(session),
    myLearningPaths(session),
    listStatementsFor(session, session.userId),
  ]);

  // Courses reached through a programme are shown inside it, so they are not
  // listed twice under "My learning".
  const inAPath = new Set(
    paths.flatMap((path) => path.steps.map((step) => step.courseId)),
  );

  // Work waiting for this person, where their role gives them any. The queues
  // are in the menu and always were; the front page said nothing about them,
  // so an assessor signing in saw only their own learning. Found by the walk
  // of 26 September.
  const [toAssess, toModerate] = await Promise.all([
    session.permissions.includes("assessment:assess")
      ? listAssessorQueue(session).then((rows) => rows.length)
      : 0,
    session.permissions.includes("assessment:moderate")
      ? listModerationQueue(session).then((rows) => rows.length)
      : 0,
  ]);

  // A study unit is shown inside its qualification (Roland, 5 October 2026),
  // so it is not listed again on its own.
  const myQualifications = await learnerQualifications(session);
  const inAQualification = new Set(myQualifications.flatMap((one) => one.enrolmentIds));
  const standalone = enrolments.filter((row) => !inAPath.has(row.courseId) && !inAQualification.has(row.enrolmentId));
  const outstanding = standalone.filter((row) => row.status !== "completed");
  const finished = standalone.filter((row) => row.status === "completed");

  // An administrator opens on the provider's dashboard (job sheet D25). Their
  // own learning, if they have any, follows it.
  const isAdministrator = session.permissions.includes("tenant:manage_settings") && session.permissions.includes("enrolment:read_all");
  const dashboard = isAdministrator ? await adminDashboard(session, { leisaTargetHours: tenant.leisaTargetHours }) : null;
  const hasOwnLearning = standalone.length + paths.length + myQualifications.length + statements.length + certificates.length + earned.length > 0;

  // Every other role's dashboard, combined into one for a person with several
  // (job sheet D25). The administrator's covers what a skills development
  // facilitator would see, so it is not repeated. One that fails is left out
  // rather than taking the home page down with it.
  const kit = { t, day, now: new Date() };
  const roles = session.roles;
  // Every role the person holds, for the badges, even while working in one;
  // the Facilitator / Assessor pair as one badge where the provider combines them.
  const combined = tenant.combinedFacilitatorAssessor;
  const held = displayRoles(session.heldRoles ?? session.roles, combined);
  const builders: [boolean, () => Promise<RoleDashboard>][] = [
    [roles.includes("platform_owner"), () => platformDashboard(session, kit)],
    [roles.includes("instructor"), () => facilitatorDashboard(session, kit)],
    [roles.includes("assessor"), () => assessorDashboard(session, kit)],
    [roles.includes("moderator"), () => moderatorDashboard(session, kit)],
    [roles.includes("skills_development_facilitator") && !isAdministrator, () => sdfDashboard(session, kit, tenant.leisaTargetHours)],
    [roles.includes("workplace_coach"), () => coachDashboard(session, kit)],
    [roles.includes("line_manager"), () => managerDashboard(session, kit)],
    [roles.includes("external_verifier"), () => verifierDashboard(session, kit)],
  ];
  const parts = (
    await Promise.all(
      builders
        .filter(([wanted]) => wanted)
        .map(([, build]) =>
          build().catch((error: unknown) => {
            console.error("A dashboard could not be built", error);
            return null;
          }),
        ),
    )
  ).filter((part): part is RoleDashboard => part !== null);
  const combinedParts = parts.length ? combineDashboards(parts) : null;
  // Beside the administrator's own, without the sections it already covers (D137).
  const staffDashboard = combinedParts && dashboard ? besideAdministrator(combinedParts) : combinedParts;
  // The learner's own: what to do now, above their qualification and courses.
  const learnerView =
    roles.includes("learner") || (!dashboard && !staffDashboard && hasOwnLearning)
      ? await learnerDashboard(session, kit).catch((error: unknown) => {
          console.error("The learner's dashboard could not be built", error);
          return null;
        })
      : null;
  const anyDashboard = Boolean(dashboard || staffDashboard || learnerView);
  // Each programme from enrolment to certificate, numbered (D137).
  const programmes = learnerView
    ? await learnerJourneys(session, myQualifications, kit.now).catch((error: unknown) => {
        console.error("The learner's programmes could not be built", error);
        return [];
      })
    : [];
  const shownAsJourney = new Set(programmes.map((one) => one.qualificationId));
  // The facilitator's lecture-by-lecture steps (D136), above the lists.
  const journeys = roles.includes("instructor")
    ? await facilitatorCohorts(session)
        .then((rows) => facilitatorJourneys(session, rows, kit.now))
        .catch((error: unknown) => {
          console.error("The facilitator's steps could not be built", error);
          return [];
        })
    : [];

  // The assessor's cohorts, each with its progress (D137).
  const assessorCards = roles.includes("assessor") && session.permissions.includes("assessment:assess")
    ? await listAssessorQueue(session)
        .then((queue) => assessorCohorts(session, queue.map((row) => ({ submissionId: row.submissionId, href: `/assess/${row.submissionId}` })), kit.now))
        .catch((error: unknown) => {
          console.error("The assessor's cohorts could not be built", error);
          return [];
        })
    : [];
  // The moderator's cohorts: what is sampled, and when each summative's results go (D137).
  const moderatorCards = roles.includes("moderator") && session.permissions.includes("assessment:moderate")
    ? await listModerationQueue(session)
        .then((queue) =>
          assessorCohorts(session, queue.map((row) => ({ submissionId: row.submissionId, href: `/moderate#decision-${row.decisionId}` })), kit.now, "moderator"),
        )
        .catch((error: unknown) => {
          console.error("The moderator's cohorts could not be built", error);
          return [];
        })
    : [];

  // Each role's daily round (D77), worked out from the dashboards just built.
  const roleName = (role: string) => maybe(t, `role.${role}`) ?? role;
  const rounds = [
    ...(dashboard ? [adminRound(dashboard, t, roleName("tenant_admin"))] : []),
    ...[...parts, ...(learnerView ? [learnerView] : [])].map((part) => roundFromDashboard(part, t, roleName(part.role), session.permissions)),
  ]
    .filter((round): round is DailyRound => round !== null)
    // The facilitator's journey (D136) says the facilitator's next step; one mascot, not two.
    .filter((round) => !(journeys.length > 0 && round.role === "instructor"));

  return (
    <AppShell tenant={tenant} session={session}>
      <div className="mb-6">
        {anyDashboard ? <p className="text-sm text-[var(--muted)]">{day(new Date())}</p> : null}
        <h1 className="text-xl font-semibold">
          {session.firstName} {session.lastName}
        </h1>
        {/* The person's roles. With more than one, each badge chooses to work
            in that role alone, and "All assigned roles" returns to the lot
            (Heidi, 30 October 2026). Kept on the sitting: signing out drops it. */}
        {held.length > 1 && !session.viewAs ? (
          <>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {held.map((role) => {
                const label = maybe(t, roleLabelKey(role, combined)) ?? role;
                const current = session.actingRole === role || (combined && role === "instructor" && session.actingRole === "assessor");
                const filled = current || !session.actingRole;
                return (
                  <form key={role} action={chooseRoleAction}>
                    <input type="hidden" name="role" value={role} />
                    <RoleButton
                      disabled={current}
                      ariaPressed={current}
                      ariaLabel={current ? t("acting.current", { role: label }) : t("acting.choose", { role: label })}
                      pendingLabel={t("acting.switching")}
                      className={`rounded-full border px-3 py-1 text-xs font-medium ${filled ? "text-white" : "bg-[var(--surface)] text-[var(--brand-primary)] hover:bg-[var(--background)]"} ${current ? "ring-2 ring-[var(--brand-accent)] ring-offset-1" : ""}`}
                      style={{ borderColor: "var(--brand-primary)", ...(filled ? { background: "var(--brand-primary)" } : {}) }}
                    >
                      {label}
                    </RoleButton>
                  </form>
                );
              })}
              {session.actingRole ? (
                <form action={chooseRoleAction}>
                  <input type="hidden" name="role" value="" />
                  <RoleButton pendingLabel={t("acting.switching")} className="rounded-full border border-dashed px-3 py-1 text-xs font-medium text-[var(--brand-primary)] hover:bg-[var(--background)]" style={{ borderColor: "var(--brand-primary)" }}>
                    {t("acting.all")}
                  </RoleButton>
                </form>
              ) : null}
            </div>
            {session.actingRole ? null : <p className="mt-1.5 text-xs text-[var(--muted)]">{t("acting.hint")}</p>}
          </>
        ) : (
          <div className="mt-2 flex flex-wrap gap-2">
            {displayRoles(session.roles, combined).map((role) => (
              <span
                key={role}
                className="rounded-full px-3 py-1 text-xs font-medium text-white"
                style={{ background: "var(--brand-primary)" }}
              >
                {maybe(t, roleLabelKey(role, combined)) ?? role}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Who you are here and what you can do (Heidi, 13 November 2026). */}
      <RoleIntro
        intros={introsFor(displayRoles(session.roles, combined), combined)}
        permissions={session.permissions}
        t={t}
        switchTo={
          held.length > 1 && !session.viewAs && !session.actingRole
            ? Object.fromEntries(held.map((role) => [introFor(role, combined), role]))
            : undefined
        }
        shortcuts={journeyShortcuts(journeys)}
      />

      {/* A facilitator named on no cohort is told so, and where that is done (17 December 2026). */}
      {roles.includes("instructor") && journeys.length === 0 ? (
        <p className="mb-6 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          {t("intro.noCohorts")}{" "}
          <Link href="/cohorts" className="font-medium underline underline-offset-2">
            {t("intro.noCohortsLink")}
          </Link>
        </p>
      ) : null}

      {/* The facilitator's lecture-by-lecture steps (D136); its mascot only where no daily round shows one. */}
      <FacilitatorJourney journeys={journeys} mascot={rounds.length === 0} />

      {/* What the day's routine is, what is done, and the one next thing (D77). */}
      <DailyRoundGuide rounds={rounds} />

      {/* The learner's programmes, enrolment to certificate (D137); the round above carries the mascot. */}
      {programmes.length ? (
        <div id="journey" className="scroll-mt-24">
          <LearnerJourneyCards journeys={programmes} />
        </div>
      ) : null}

      {/* The assessor's cohorts: settled decisions, releases and the oldest work waiting (D137). */}
      <AssessorCohorts cohorts={assessorCards} />
      {/* The same for a moderator, unless the assessor's cards already show these cohorts. */}
      {assessorCards.length === 0 ? <AssessorCohorts cohorts={moderatorCards} role="moderator" /> : null}

      {anyDashboard ? <PageNav /> : null}

      {/* Shortcuts: the role's own, then the pages this person has been using (Roland, 19 November 2026). */}
      <Shortcuts
        groups={menuSections(tenant, session)}
        fixed={
          dashboard
            ? [
                { href: "/cohorts", label: t("dash.action.newCohort"), primary: true },
                { href: "/people", label: t("dash.action.people") },
                { href: "/qualifications", label: t("dash.action.qualification") },
              ]
            : []
        }
      />

      {dashboard ? <AdminDashboardView data={dashboard} t={t} day={day} /> : null}

      {staffDashboard ? (
        <div className={dashboard ? "mt-10" : undefined}>
          <RoleDashboardView
            data={staffDashboard}
            todayTitle={dashboard ? t("dash.alsoYours") : (staffDashboard.heading?.title ?? t("rd.needsYou"))}
            todayIntro={staffDashboard.heading?.intro ?? t("rd.needsYouIntro")}
            nothing={t("rd.nothing")}
          />
        </div>
      ) : null}

      {learnerView && !dashboard && !staffDashboard ? (
        <div className="mb-6">
          <RoleDashboardView data={learnerView} todayTitle={t("rd.toDo")} todayIntro={t("rd.toDoIntro")} nothing={t("rd.nothing")} />
        </div>
      ) : null}

      <div className={dashboard || staffDashboard ? (hasOwnLearning || owed.length > 0 ? "mt-10 space-y-6" : "hidden") : "space-y-6"}>
        {(dashboard || staffDashboard) && (hasOwnLearning || owed.length > 0) ? <h2 className="text-lg font-semibold">{t("dash.ownLearning")}</h2> : null}
        {toAssess + toModerate > 0 && !anyDashboard ? (
          <Card title={t("home.waiting")}>
            <ul className="space-y-2 text-sm">
              {toAssess > 0 ? (
                <li>
                  <Link href="/assess" className="font-medium hover:underline">
                    {toAssess === 1 ? t("home.assessOne") : t("home.assessMany", { count: toAssess })}
                  </Link>
                </li>
              ) : null}
              {toModerate > 0 ? (
                <li>
                  <Link href="/moderate" className="font-medium hover:underline">
                    {toModerate === 1 ? t("home.moderateOne") : t("home.moderateMany", { count: toModerate })}
                  </Link>
                </li>
              ) : null}
            </ul>
          </Card>
        ) : null}

        {/* A learner's forms are on the round and in To do now already. */}
        {owed.length > 0 && !learnerView ? (
          <Card
            title={owed.length === 1 ? t("home.feedbackOne") : t("home.feedbackMany")}
            description={t("home.feedbackIntro")}
          >
            <ul className="space-y-2 text-sm">
              {owed.map((request) => (
                <li key={request.id}>
                  <Link
                    href={`/feedback/${request.id}`}
                    className="font-medium hover:underline"
                  >
                    {request.assessmentTitle ?? t("home.feedbackProgramme")}
                  </Link>
                  <span className="ml-2 text-[var(--muted)]">
                    {request.cohortName}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        ) : null}

        {earned.length > 0 ? (
          <Card
            title={t("home.earned")}
            description={t("home.earnedIntro")}
          >
            <ul className="flex flex-wrap gap-3">
              {earned.map((badge) => (
                <li
                  key={badge.id}
                  className="rounded-lg border border-[var(--border)] px-4 py-3"
                >
                  <p className="text-sm font-medium">
                    <span className="mr-2" aria-hidden>
                      {badge.glyph}
                    </span>
                    {badge.name}
                  </p>
                  <p className="mt-1 text-xs text-[var(--muted)]">
                    {badge.earnedOn} · {badge.reference}
                  </p>
                </li>
              ))}
            </ul>
          </Card>
        ) : null}

        {paths.map((path) => (
          <Card key={path.enrolmentId} title={path.title}>
            {path.description ? (
              <p className="mb-4 text-sm text-[var(--muted)]">
                {path.description}
              </p>
            ) : null}

            <p className="mb-4 text-sm">
              <span className="font-medium">
                {t("home.pathFinished", { done: path.completedSteps, total: path.totalSteps })}
              </span>{" "}
              <span className="text-[var(--muted)]">
                {words.lowerMany("course")} {t("home.pathCourses")}
                {path.status === "completed" ? `: ${t("home.pathComplete")}` : ""}
              </span>
            </p>

            <ol className="space-y-2">
              {path.steps.map((step, index) => {
                const locked = step.state === "locked";
                const done = step.state === "completed";

                const inner = (
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <span className="flex items-center gap-3 text-sm">
                      <span
                        aria-hidden
                        className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
                        style={
                          done
                            ? { background: "var(--success)", color: "white" }
                            : locked
                              ? {
                                  background: "var(--border)",
                                  color: "var(--muted)",
                                }
                              : {
                                  background: "var(--brand-primary)",
                                  color: "white",
                                }
                        }
                      >
                        {done ? "✓" : index + 1}
                      </span>
                      <span className={locked ? "text-[var(--muted)]" : ""}>
                        {step.title}
                      </span>
                    </span>

                    <span className="text-xs text-[var(--muted)]">
                      {done
                        ? t("home.step.finished")
                        : locked
                          ? index === 0
                            ? t("home.step.notStarted")
                            : t("home.step.afterPrevious")
                          : step.state === "in_progress"
                            ? t("home.step.inProgress")
                            : t("home.step.ready")}
                    </span>
                  </div>
                );

                return (
                  <li key={step.courseId}>
                    {step.enrolmentId ? (
                      <Link
                        href={`/learn/${step.enrolmentId}`}
                        className="block rounded-md border border-[var(--border)] px-4 py-3 transition hover:border-[var(--brand-accent)]"
                      >
                        {inner}
                      </Link>
                    ) : (
                      <div className="rounded-md border border-dashed border-[var(--border)] px-4 py-3">
                        {inner}
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>
          </Card>
        ))}

        {myQualifications.filter((one) => !shownAsJourney.has(one.id)).map((qualification) => {
          const completed = qualification.units.filter((unit) => unit.state === "completed").length;
          const next = qualification.units.find((unit) => unit.state === "in_progress" || unit.state === "open");
          return (
            <Card key={qualification.id} title={t("learnQual.myQualification")}>
              <Link href={`/learn/qualification/${qualification.id}`} className="text-lg font-semibold underline-offset-2 hover:underline">
                {qualification.title}
              </Link>
              <p className="mt-1 text-sm text-[var(--muted)]">
                {[qualification.saqaId ? t("learnQual.saqa", { id: qualification.saqaId }) : null, qualification.cohortName].filter(Boolean).join(" · ")}
              </p>
              <div className="mt-3 flex items-center gap-3">
                <div className="h-2 flex-1 rounded-full bg-[var(--border)]">
                  <div className="h-2 rounded-full bg-[var(--brand-accent)]" style={{ width: `${qualification.units.length ? Math.round((completed / qualification.units.length) * 100) : 0}%` }} />
                </div>
                <span className="shrink-0 text-xs text-[var(--muted)]">{t("learnQual.unitsDone", { done: completed, total: qualification.units.length })}</span>
              </div>
              <ul className="mt-4 divide-y divide-[var(--border)]">
                {qualification.units.map((unit) => (
                  <li key={unit.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-sm">
                    <span>
                      <span className="font-medium">{unit.code}</span> {unit.title}
                    </span>
                    {unit.id === next?.id && unit.enrolmentId ? (
                      <Link href={`/learn/${unit.enrolmentId}`} className="rounded-md px-3 py-1.5 text-sm font-semibold text-white" style={{ background: "var(--brand-primary)" }}>
                        {t("learnQual.continue")}
                      </Link>
                    ) : (
                      <span className="text-xs text-[var(--muted)]">
                        {unit.state === "completed"
                          ? t("learnQual.state.completed")
                          : unit.state === "in_progress"
                            ? t("learnQual.state.inProgress", { done: unit.done, total: unit.total })
                            : unit.state === "open"
                              ? t("learnQual.state.open")
                              : unit.state === "waiting_cohort"
                                ? t("learnQual.state.waitingCohort")
                                : unit.state === "waiting_release"
                                  ? t("learnQual.state.waitingRelease")
                                  : t("learnQual.state.notEnrolled")}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </Card>
          );
        })}

        <Card title={t("home.myLearning")}>
          {standalone.length === 0 ? (
            <p className="text-sm text-[var(--muted)]">
              {paths.length > 0 ? t("home.nothingOutside") : t("home.nothingYet")}
            </p>
          ) : (
            <div className="space-y-3">
              {[...outstanding, ...finished].map((enrolment) => {
                const percentage =
                  enrolment.totalLessons === 0
                    ? 0
                    : Math.round(
                        (enrolment.completedLessons / enrolment.totalLessons) *
                          100,
                      );
                const due = dueLabel(t, enrolment.dueDate, enrolment.status);
                const overdue = enrolment.status === "overdue";

                return (
                  <Link
                    key={enrolment.enrolmentId}
                    href={`/learn/${enrolment.enrolmentId}`}
                    className="block rounded-lg border border-[var(--border)] p-4 transition hover:border-[var(--brand-accent)]"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-medium">{enrolment.courseTitle}</p>
                        {due ? (
                          <p
                            className={`mt-0.5 text-xs ${
                              overdue
                                ? "font-medium text-[var(--danger)]"
                                : "text-[var(--muted)]"
                            }`}
                          >
                            {due}
                          </p>
                        ) : null}
                      </div>
                      <StatusBadge
                        status={enrolment.status}
                        label={maybe(t, `status.${enrolment.status}`) ?? undefined}
                      />
                    </div>

                    <div className="mt-3 flex items-center gap-3">
                      <div
                        className="h-2 flex-1 overflow-hidden rounded-full bg-[var(--border)]"
                        role="progressbar"
                        aria-valuenow={percentage}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-label={t("home.progress", { title: enrolment.courseTitle })}
                      >
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${percentage}%`,
                            background:
                              percentage === 100
                                ? "var(--success)"
                                : "var(--brand-accent)",
                          }}
                        />
                      </div>
                      <span className="shrink-0 text-xs text-[var(--muted)]">
                        {t("home.lessonsOf", { done: enrolment.completedLessons, total: enrolment.totalLessons })}
                      </span>
                    </div>
                  </Link>
                );
              })}
            </div>
          )}
        </Card>

        {statements.length > 0 ? (
          <Card
            section={{ id: "statements", label: t("home.statements") }}
            title={t("home.statements")}
            description={t("home.statementsIntro")}
          >
            <ul className="space-y-2">
              {statements.map((statement) => (
                <li key={statement.id}>
                  <Link
                    href={`/statements/${statement.id}`}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-[var(--border)] px-4 py-3 transition hover:border-[var(--brand-accent)]"
                  >
                    <span className="text-sm">
                      <span className="font-medium">{t("home.statement")}</span>
                      <span className="block font-mono text-xs text-[var(--muted)]">
                        {statement.verificationReference}
                      </span>
                    </span>
                    <span className="text-xs text-[var(--muted)]">
                      {statement.revokedAt ? (
                        <span className="font-medium text-[var(--danger)]">{t("home.withdrawn")}</span>
                      ) : (
                        t("home.issued", { date: date(statement.issuedAt) })
                      )}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        ) : null}

        {certificates.length > 0 ? (
          <Card title={t("home.certificates")}>
            <ul className="space-y-2">
              {certificates.map((certificate) => (
                <li key={certificate.id}>
                  <Link
                    href={`/certificates/${certificate.id}`}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-[var(--border)] px-4 py-3 transition hover:border-[var(--brand-accent)]"
                  >
                    <span className="text-sm">
                      <span className="font-medium">{certificate.title}</span>
                      <span className="block font-mono text-xs text-[var(--muted)]">
                        {certificate.reference}
                      </span>
                    </span>
                    <span className="text-xs text-[var(--muted)]">
                      {certificate.revokedAt ? (
                        <span className="font-medium text-[var(--danger)]">{t("home.withdrawn")}</span>
                      ) : (
                        t("home.issued", { date: date(certificate.issuedAt) })
                      )}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        ) : null}
      </div>
    </AppShell>
  );
}

/**
 * Where each numbered step of the facilitator's introduction goes: that step
 * of the lecture in hand, taken from the cohort cards (17 December 2026).
 * The most pressing cohort's, else the one whose lecture comes soonest.
 */
function journeyShortcuts(journeys: Awaited<ReturnType<typeof facilitatorJourneys>>) {
  const pick = mostPressing(journeys) ?? [...journeys].filter((j) => j.session).sort((a, b) => a.session!.date.localeCompare(b.session!.date))[0];
  if (!pick) return undefined;
  return Object.fromEntries(pick.steps.filter((s) => s.key !== "schedule").map((s) => [s.key, s.href]));
}
