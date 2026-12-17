import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { localeFor, pageDates, requireSession, requireTenant, said } from "@/lib/request";
import { unitChecklist } from "@/lib/pre-assessment";
import { PreAssessmentForm } from "./pre-assessment-form";
import { translator } from "@/lib/i18n";
import { EnrolmentError, getEnrolmentForDelivery } from "@/lib/enrolment";
import { listCourseAssessments } from "@/lib/assessment";
import { AppShell } from "@/components/app-shell";
import { CoursePlayer } from "./course-player";
import { StepList } from "./step-list";
import { StudyUnitView } from "./study-unit-view";
import { stepsForLearner } from "@/lib/spine";
import { learnerQualifications } from "@/lib/learner-qualification";
import { UnitNextStep } from "@/components/learner-journey";

export default async function LearnPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ doc?: string }>;
}) {
  const { id } = await params;
  const { doc } = await searchParams;
  const tenant = await requireTenant();
  const session = await requireSession();

  let delivery;
  try {
    delivery = await getEnrolmentForDelivery(session, id);
  } catch (error) {
    if (error instanceof EnrolmentError) {
      if (error.code === "not_permitted") {
        redirect("/not-permitted");
      }
      notFound();
    }
    throw error;
  }

  // A course with a spine is walked in order. One without is not gated at
  // all, and is listed the way it always was — gating is something a course
  // opts into by having a spine, not something imposed on every course that
  // existed before it.
  // What holds a step closed is written by lib/ in English (D9 stage 5).
  const steps = await said(
    await stepsForLearner(session, delivery.course.id, delivery.enrolment.userId),
  );

  // Only published assessments are offered; a draft is unfinished by
  // definition and its questions may still change.
  const assessments =
    steps.length > 0
      ? []
      : (await listCourseAssessments(session, delivery.course.id)).filter(
          (assessment) => assessment.status === "published",
        );

  const locale = localeFor(tenant, session);
  const t = translator(locale);

  // A study unit opens as its own page (Roland's design, 5 October 2026).
  if (delivery.course.studyUnitId) {
    // The pre-assessment checklist, where the provider has it on (D32).
    const checklist = await unitChecklist(session, delivery.course.id, delivery.enrolment.userId);
    // The next study unit, for when this one is finished (D137).
    let nextUnit: { code: string; href: string } | null = null;
    let programmeHref = "/";
    if (delivery.isOwn) {
      const held = (await learnerQualifications(session).catch(() => [])).find((one) => one.enrolmentIds.includes(id));
      if (held) {
        programmeHref = `/learn/qualification/${held.id}`;
        const following = held.units.find((unit) => unit.enrolmentId && unit.enrolmentId !== id && unit.state !== "completed");
        if (following?.enrolmentId) nextUnit = { code: following.code, href: `/learn/${following.enrolmentId}` };
      }
    }
    return (
      <AppShell tenant={tenant} session={session}>
        {!delivery.isOwn ? (
          <p className="mb-4 rounded-md border border-[var(--brand-accent)]/40 bg-[var(--brand-accent)]/10 px-3 py-2 text-sm">{t("learn.notYours")}</p>
        ) : null}
        <p className="mb-2 text-right text-sm">
          <Link href={`/discussions/${delivery.course.id}`} className="font-medium text-[var(--brand-accent)] underline-offset-2 hover:underline">
            {t("discuss.link")} →
          </Link>
        </p>
        {checklist?.owed && delivery.isOwn ? (
          <PreAssessmentForm checklist={checklist.checklist} courseId={delivery.course.id} enrolmentId={id} unitTitle={delivery.course.title} />
        ) : checklist?.owed ? (
          <p className="mb-4 rounded-md border border-[var(--border)] px-3 py-2 text-sm">{t("pre.notYet")}</p>
        ) : checklist?.confirmedAt ? (
          <p className="mb-4 text-sm text-[var(--muted)]">{t("pre.done", { date: (await pageDates()).day(checklist.confirmedAt) })}</p>
        ) : null}
        <StudyUnitView
          session={session}
          enrolmentId={id}
          studyUnitId={delivery.course.studyUnitId}
          steps={steps}
          isOwn={delivery.isOwn}
          t={t}
          dateLocale={locale}
          chosenDoc={doc ?? null}
          basePath={`/learn/${id}`}
          nextStep={delivery.isOwn ? <UnitNextStep steps={steps} enrolmentId={id} nextUnit={nextUnit} programmeHref={programmeHref} /> : null}
        />
      </AppShell>
    );
  }

  const percentage =
    delivery.totalLessons === 0
      ? 0
      : Math.round((delivery.completedLessons / delivery.totalLessons) * 100);

  return (
    <AppShell tenant={tenant} session={session}>
      <div className="mb-6">
        <Link href="/" className="text-sm text-[var(--muted)] hover:underline">
          {t("learn.back")}
        </Link>
        <div className="mt-2 flex flex-wrap items-baseline justify-between gap-3">
          <h1 className="text-xl font-semibold">{delivery.course.title}</h1>
          <Link href={`/discussions/${delivery.course.id}`} className="text-sm font-medium text-[var(--brand-accent)] underline-offset-2 hover:underline">
            {t("discuss.link")} →
          </Link>
        </div>
        {delivery.course.description ? (
          <p className="mt-2 max-w-2xl text-sm text-[var(--muted)]">
            {delivery.course.description}
          </p>
        ) : null}

        {!delivery.isOwn ? (
          <p className="mt-3 rounded-md border border-[var(--brand-accent)]/40 bg-[var(--brand-accent)]/10 px-3 py-2 text-sm">
            {t("learn.notYours")}
          </p>
        ) : null}
      </div>

      {steps.length > 0 ? (
        <StepList
          steps={steps}
          enrolmentId={id}
          isOwn={delivery.isOwn}
        />
      ) : null}

      {assessments.length > 0 ? (
        <section className="mb-6 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-5">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--muted)]">
            {t("learn.assessments")}
          </h2>
          <ul className="mt-3 space-y-2">
            {assessments.map((assessment) => (
              <li
                key={assessment.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-[var(--border)] px-4 py-3"
              >
                <span className="text-sm">
                  <span className="font-medium">{assessment.title}</span>
                  <span className="block text-xs text-[var(--muted)]">
                    {assessment.purpose === "summative" ? t("learn.counts") : t("learn.practice")}{" "}
                    · {t("learn.passMark", { mark: assessment.passMark })}
                  </span>
                </span>
                {delivery.isOwn ? (
                  <Link
                    href={`/learn/${id}/assessment/${assessment.id}`}
                    className="rounded-md px-3 py-1.5 text-sm font-semibold text-white"
                    style={{ background: "var(--brand-primary)" }}
                  >
                    {t("learn.start")}
                  </Link>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <CoursePlayer
        enrolmentId={id}
        sections={delivery.sections.map((section) => ({
          id: section.id,
          title: section.title,
          lessons: section.lessons.map((lesson) => ({
            id: lesson.id,
            title: lesson.title,
            contentType: lesson.contentType,
            body: lesson.body,
            externalUrl: lesson.externalUrl,
            durationMinutes: lesson.durationMinutes,
            state: lesson.state,
            mediaMimeType: lesson.mediaMimeType,
            mediaFilename: lesson.mediaFilename,
            mediaSizeBytes: lesson.mediaSizeBytes,
          })),
        }))}
        completedLessons={delivery.completedLessons}
        totalLessons={delivery.totalLessons}
        percentage={percentage}
        canRecordProgress={delivery.isOwn}
      />
    </AppShell>
  );
}
