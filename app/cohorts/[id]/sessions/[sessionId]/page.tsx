import Link from "next/link";
import { notFound } from "next/navigation";
import { currentLocale, pageDates, requirePermission, requireTenant } from "@/lib/request";
import { catalogueFor, translator } from "@/lib/i18n";
import { dateLocale } from "@/lib/i18n/locales";
import { maybe } from "@/lib/i18n/maybe";
import { I18nProvider } from "@/components/i18n";
import { sessionRegister, SchedulingError } from "@/lib/scheduling";
import { Card } from "@/components/ui";
import { RegisterForm } from "./register-form";
import { Sitting } from "./sitting";
import { SetUpSitting, SittingInvigilator, SittingStatus } from "./set-up-sitting";
import { withTenant } from "@/db/client";
import { PlanNotes } from "./plan-notes";
import { coursePlanFor } from "@/lib/course-plan";
import { HeldForm } from "./held-form";
import {
  assessments,
  cohortSessions,
  cohorts,
  invigilatedSittings,
  userRoles,
  users,
} from "@/db/schema";
import { cohortTrainers, papersState, sittingRegister } from "@/lib/invigilation";
import { and, eq, inArray, ne } from "drizzle-orm";
import { cohortCourseIds } from "@/lib/schedule";
import { heldInClassroom } from "@/lib/classroom";
import { meetingCreatedIn } from "@/lib/meetings";
import { RoundStrip } from "@/components/daily-round";

/**
 * One session's register.
 *
 * The page a facilitator opens with the cohort in front of them, so it holds
 * one thing and no navigation to get lost in. Without the page frame there is
 * no phrase provider either, so this page supplies its own: the forms on it
 * run in the browser and ask for their phrases there.
 */
export default async function SessionRegisterPage({
  params,
}: {
  params: Promise<{ id: string; sessionId: string }>;
}) {
  const { id, sessionId } = await params;
  const tenant = await requireTenant();
  const session = await requirePermission("attendance:record");
  const locale = await currentLocale();
  const t = translator(locale);
  const dates = await pageDates();

  let register;
  try {
    register = await sessionRegister(session, sessionId);
  } catch (error) {
    if (error instanceof SchedulingError) notFound();
    throw error;
  }

  const marked = register.lines.filter((line) => line.status !== null).length;
  // The meeting the LMS created in Google Meet or Teams, whose attendance it can read (D41).
  const meetingService = await meetingCreatedIn(session, sessionId);

  // A supervised sitting, if one has been set up at this session. Looked up by
  // the session rather than passed in, so the invigilator reaches the room
  // from the same page as the register and does not have to know it exists.
  const sittingId = await withTenant(session.organisationId, async (tx) => {
    const [row] = await tx
      .select({ id: invigilatedSittings.id })
      .from(invigilatedSittings)
      .where(eq(invigilatedSittings.sessionId, sessionId));
    return row?.id ?? null;
  });

  const [notes] = await withTenant(session.organisationId, (tx) =>
    tx
      .select({
        agenda: cohortSessions.agenda,
        resources: cohortSessions.resources,
        proceedings: cohortSessions.proceedings,
        deliveryMode: cohortSessions.deliveryMode,
        meetingUrl: cohortSessions.meetingUrl,
        liveClassMethod: cohortSessions.liveClassMethod,
        status: cohortSessions.status,
      })
      .from(cohortSessions)
      .where(eq(cohortSessions.id, sessionId)),
  );

  // The course's own plan for this lecture, offered while nothing is written (D136 (7)).
  const coursePlan = !notes?.agenda && !notes?.resources ? await coursePlanFor(session, sessionId) : null;

  const supervised = sittingId
    ? await sittingRegister(session, sittingId)
    : null;

  // What could be supervised here, and who could supervise it. Read only when
  // there is no sitting yet, because that is the only case that offers the
  // choice - and a session that already has one should not pay for the query.
  // Only where a sitting is actually allowed. The library refuses one on an
  // ordinary lecture - correctly, since a register nobody intended under rules
  // nobody announced is worse than no register - but offering the form on an
  // induction and then refusing it teaches people that the button lies. So the
  // offer follows the same rule as the refusal.
  const supervisable =
    register.session.kind === "summative" ||
    register.session.kind === "mock_eisa";

  const canSetUp =
    session.permissions.includes("session:manage") && supervisable;

  // Read whenever the invigilator can be chosen: on setting up, or on an
  // existing sitting.
  const options =
    !canSetUp
      ? { assessments: [], invigilators: [] }
      : await withTenant(session.organisationId, async (tx) => {
          const [cohort] = await tx
            .select({ courseId: cohorts.courseId, qualificationId: cohorts.qualificationId })
            .from(cohorts)
            .where(eq(cohorts.id, id));
          // One course, or every study unit of a qualification cohort.
          const courseIds = cohort ? await cohortCourseIds(tx, cohort) : [];

          const papers = courseIds.length
            ? await tx
                .select({ id: assessments.id, title: assessments.title })
                .from(assessments)
                .where(
                  and(
                    inArray(assessments.courseId, courseIds),
                    eq(assessments.status, "published"),
                  ),
                )
                .orderBy(assessments.title)
            : [];

          // Anybody who could run the room. Not filtered to one role: a
          // facilitator, an assessor or the administrator all invigilate in a
          // small provider, and naming who may is the provider's business.
          const staff = await tx
            .select({
              id: users.id,
              firstName: users.firstName,
              lastName: users.lastName,
            })
            .from(users)
            .innerJoin(userRoles, eq(userRoles.userId, users.id))
            .where(
              and(
                eq(users.status, "active"),
                ne(userRoles.role, "learner"),
              ),
            )
            .orderBy(users.lastName);

          // Nobody who trained the cohort may invigilate its final
          // assessment (Assessment Policy 6.2.9, D123); the library refuses
          // them, so they are not offered.
          const trainers = await cohortTrainers(tx, id);
          const seen = new Set<string>(trainers);
          return {
            assessments: papers.map((row) => ({
              id: row.id,
              label: row.title,
            })),
            invigilators: staff
              .filter((row) => !seen.has(row.id) && seen.add(row.id))
              .map((row) => ({
                id: row.id,
                label: `${row.firstName} ${row.lastName}`,
              })),
          };
        });

  const kind = maybe(t, `register.kind.${register.session.kind}`);

  return (
    <I18nProvider messages={catalogueFor(locale)} dates={dateLocale(locale)} dateSettings={dates.settings}>
    <main className="mx-auto max-w-4xl px-6 py-8">
      <Link href={`/cohorts/${id}`} className="text-sm text-[var(--muted)] hover:underline">
        {t("register.back")}
      </Link>

      {/* The facilitator's round (D77): what is next once this register is marked. */}
      <div className="mt-3">
        <RoundStrip role="instructor" here={`/cohorts/${id}/sessions/${sessionId}`} />
      </div>

      <h1 className="mt-2 text-xl font-semibold">
        {register.session.title ?? kind ?? t("register.session")}
      </h1>
      <p className="mt-1 text-sm text-[var(--muted)]">
        {kind ?? register.session.kind} · {dates.day(register.session.date)} ·{" "}
        {t("register.marked", { marked, total: register.lines.length })}
      </p>
      {notes && heldInClassroom(tenant.liveClassMethod, notes) ? (
        <p className="mt-2 text-sm">
          <Link href={`/classroom/${sessionId}`} className="font-medium text-[var(--brand-accent)] hover:underline">
            {t("register.openClassroom")}
          </Link>
        </p>
      ) : null}

      {notes && notes.status === "scheduled" && notes.deliveryMode !== "in_person" && session.permissions.includes("session:manage") ? (
        <div className="mt-6">
          <Card section={{ id: "held", label: t("heldBy.title") }} title={t("heldBy.title")} description={t("heldBy.intro")}>
            <HeldForm
              cohortId={id}
              sessionId={sessionId}
              usual={tenant.liveClassMethod}
              current={notes.liveClassMethod}
              meetingUrl={notes.meetingUrl}
              classroomOffered={tenant.classroomAllowance !== 0}
            />
          </Card>
        </div>
      ) : null}

      {supervised ? (
        <div className="mt-6">
          <Card section={{ id: "sitting", label: t("register.supervised") }} title={t("register.supervised")} description={t("register.supervisedIntro")}>
            {canSetUp ? (
              <div className="mb-4 space-y-3">
                <SittingStatus
                  cohortId={id}
                  sessionId={sessionId}
                  sittingId={supervised.sitting.id}
                  status={supervised.sitting.status}
                />
                <SittingInvigilator
                  cohortId={id}
                  sessionId={sessionId}
                  sittingId={supervised.sitting.id}
                  current={supervised.sitting.invigilatorId}
                  invigilators={options.invigilators}
                />
              </div>
            ) : null}

            <Sitting
              cohortId={id}
              sessionId={sessionId}
              zone={tenant.timezone}
              sitting={{
                id: supervised.sitting.id,
                status: supervised.sitting.status,
                assessmentTitle: supervised.sitting.assessmentTitle,
                scheduledDate: supervised.sitting.scheduledDate,
                startTime: supervised.sitting.startTime,
                closesAfter: supervised.sitting.closesAfter,
                arriveBeforeMinutes: supervised.sitting.arriveBeforeMinutes,
                cameraRequired: supervised.sitting.cameraRequired,
                permittedMaterials: supervised.sitting.permittedMaterials,
                declarationText: supervised.sitting.declarationText,
                meetingUrl: supervised.sitting.meetingUrl,
                venue: supervised.sitting.venue,
                deliveryMode: supervised.sitting.deliveryMode,
                papers: papersState({
                  status: supervised.sitting.status,
                  closedAt: supervised.sitting.closedAt,
                  disposedAt: supervised.sitting.papersDisposedAt,
                  now: new Date(),
                }),
                papersDisposal: supervised.sitting.papersDisposal,
                papersDisposedAt: supervised.sitting.papersDisposedAt?.toISOString() ?? null,
              }}
              lines={supervised.lines}
              incidents={supervised.incidents}
            />
          </Card>
        </div>
      ) : canSetUp ? (
        <div className="mt-6">
          <Card title={t("register.supervised")} description={t("register.canInvigilate")}>
            <SetUpSitting
              cohortId={id}
              sessionId={sessionId}
              assessments={options.assessments}
              invigilators={options.invigilators}
            />
          </Card>
        </div>
      ) : null}

      <div id="register" className="mt-6 scroll-mt-20">
        <Card title={t("register.title")} description={t("register.intro")}>
          {register.lines.some((line) => line.fromClassroom) ? (
            <p role="status" className="mb-4 rounded-md border border-[var(--warning)] bg-[var(--background)] p-3 text-sm">
              {t("register.fromClassroom")}
            </p>
          ) : null}
          <RegisterForm cohortId={id} sessionId={sessionId} lines={register.lines} meetingService={meetingService} />
        </Card>
      </div>

      {/* The facilitation plan (job sheet D20): the facilitator writes the
          agenda, resources and proceedings; the rest comes from the record. */}
      <div id="plan" className="mt-6 scroll-mt-20">
        <Card title={t("plan.title")} description={t("plan.intro")}>
          {coursePlan ? (
            <p className="mb-3 rounded-md border border-[var(--border)] px-3 py-2 text-sm">
              {t("plan.fromCourse", { document: coursePlan.documentTitle, lecture: coursePlan.lecture })}
            </p>
          ) : null}
          <PlanNotes
            cohortId={id}
            sessionId={sessionId}
            agenda={notes?.agenda ?? coursePlan?.agenda ?? null}
            resources={notes?.resources ?? coursePlan?.resources ?? null}
            proceedings={notes?.proceedings ?? null}
          />
        </Card>
      </div>
    </main>
    </I18nProvider>
  );
}
