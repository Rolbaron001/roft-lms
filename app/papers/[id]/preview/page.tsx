import Link from "next/link";
import { GuideForm } from "./guide-form";
import { notFound, redirect } from "next/navigation";
import { pageT, requireSession, requireTenant } from "@/lib/request";
import { asPaperReader, guestMayOpenPaper } from "@/lib/guest";
import { previewPaper, PaperError } from "@/lib/papers";
import { captureOrigin, wayBackFrom } from "@/lib/capture";
import { AppShell, Card } from "@/components/app-shell";

/**
 * A paper as the learner will meet it, for the person who wrote it.
 *
 * Roland, 20 September: "Workbooks and assessments are supposed to be 'Built
 * into' the LMS ... screens with textboxes that a user types into, completes
 * checkboxes, etc. Is this working? How do I see it (outside of being a
 * learner)?"
 *
 * It was working, and nothing anywhere showed it. Capture read a workbook into
 * a paper, committed it, and redirected to a list. The only screen that ever
 * rendered a paper needed an enrolment and started a real attempt on arrival,
 * so seeing your own paper meant enrolling on it and beginning to sit it.
 *
 * A tested pipeline with no screen is a feature that does not exist. This is
 * the screen.
 *
 * It writes nothing - no attempt, no submission, no clock - and every control
 * is disabled, so it cannot be half-sat by accident. Because the reader is the
 * author, it also shows what a learner is never shown: which answer the
 * memorandum marks correct, what the marking guide says, and which questions
 * the platform can mark at all.
 */
export default async function PaperPreviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ from?: string; answers?: string }>;
}) {
  const { id } = await params;
  const { from, answers } = await searchParams;
  // Opened from "See it as a learner", the paper is shown as the learner sees
  // it: no correct answers, no marking guidance. Heidi and Cecilia took the
  // answers shown here for answers shown to learners (19 October 2026).
  const tenant = await requireTenant();
  const signedIn = await requireSession();
  // A Guest (D51) sees a paper only in a qualification open to guests, and
  // only as the learner sees it: never the answers or the marking guidance.
  const guest = !signedIn.permissions.includes("assessment:author");
  if (guest && !(await guestMayOpenPaper(signedIn, id))) redirect("/not-permitted");
  const session = guest ? asPaperReader(signedIn) : signedIn;
  const asLearner = guest || answers === "hide";
  const toggle = new URLSearchParams({ ...(from ? { from } : {}), ...(asLearner ? {} : { answers: "hide" }) }).toString();
  const t = await pageT();

  let paper;
  try {
    paper = await previewPaper(session, id);
  } catch (error) {
    if (error instanceof PaperError) notFound();
    throw error;
  }

  const items = paper.sections.flatMap((section) => section.items);
  const byApp = items.filter((item) => item.markedBy === "app").length;
  // Back to the very place it was opened from, where that place says so
  // (the learner's-eye preview passes its step). Roland, 5 October 2026:
  // closing an assessment "resets the page to the top". Only a path on this
  // site is followed.
  const origin = guest ? { href: "/", label: t("preview.guestBack") } : wayBackFrom(await captureOrigin(session, { paperId: id }));
  const back = from && from.startsWith("/") && !from.startsWith("//") ? { href: from, label: origin.label } : origin;

  return (
    <AppShell tenant={tenant} session={signedIn}>
      <div className="mb-6">
        {/*
          Back to where the work started, which after a commit is the
          qualification rather than the upload list. Roland, 22 September.
        */}
        <Link href={back.href} className="text-sm text-[var(--muted)] hover:underline">
          &larr; {back.label}
        </Link>
        <h1 className="mt-2 text-xl font-semibold">
          {paper.assessmentTitle}{" "}
          <span className="text-[var(--muted)]">&middot; {paper.paperCode}</span>
        </h1>
        <p className="mt-1 text-sm text-[var(--muted)]">
          {paper.purpose === "summative" ? t("preview.summative") : t("preview.formative")}
          {" · "}
          {items.length === 1 ? t("preview.oneQuestion") : t("preview.questions", { count: items.length })}
          {" · "}
          {t("preview.marks", { marks: paper.totalMarks })}
          {" · "}
          {t("preview.whoMarks", { app: byApp, assessor: items.length - byApp })}
          {" · "}
          {paper.timeLimitMinutes
            ? t("preview.minutes", { minutes: paper.timeLimitMinutes })
            : t("preview.untimed")}
          {" · "}
          {paper.status === "published" ? t("preview.published") : t("preview.draft")}
        </p>
      </div>

      {/*
        Said once, at the top, and meant. Somebody arriving from the commit
        screen has just come through a form that did write things, and needs to
        know that this one does not.
      */}
      <div className="mb-6 rounded-lg border-2 px-4 py-3" style={{ borderColor: "var(--brand-accent)" }}>
        <p className="text-sm font-medium" style={{ color: "var(--brand-accent)" }}>
          {t("preview.isPreview")}
        </p>
        <p className="mt-1 text-sm text-[var(--muted)]">
          {asLearner ? t("preview.asLearner") : t("preview.isPreviewIntro")}
        </p>
        {guest ? null : (
          <Link href={`/papers/${id}/preview${toggle ? `?${toggle}` : ""}`} className="mt-2 inline-block text-sm font-medium underline underline-offset-2">
            {asLearner ? t("preview.showAnswers") : t("preview.hideAnswers")}
          </Link>
        )}
      </div>

      {items.length === 0 ? (
        <Card>
          <p className="text-sm">{t("preview.empty")}</p>
        </Card>
      ) : null}

      <div className="space-y-5">
        {paper.sections.map((section) => (
          <section
            key={section.id}
            className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-5"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-base font-semibold">{section.title}</h2>
              {section.markTotal !== null ? (
                <span className="text-xs text-[var(--muted)]">
                  {t("preview.marks", { marks: section.markTotal })}
                </span>
              ) : null}
            </div>

            {section.instruction ? (
              <p className="mt-1 text-sm text-[var(--muted)]">{section.instruction}</p>
            ) : null}

            {section.stimulus ? (
              <div className="mt-4 whitespace-pre-wrap rounded-md border border-[var(--brand-accent)]/40 bg-[var(--brand-accent)]/5 p-4 text-sm leading-relaxed">
                {section.stimulus}
              </div>
            ) : null}

            <ol className="mt-4 space-y-6">
              {section.items.map((item, index) => (
                <li key={item.id}>
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p className="text-sm font-medium">
                      <span className="mr-2 tabular-nums text-[var(--muted)]">{index + 1}.</span>
                      {item.stem}
                    </p>
                    <span className="text-xs text-[var(--muted)]">
                      {item.points === 1 ? t("preview.oneMark") : t("preview.marks", { marks: item.points })}
                    </span>
                  </div>

                  {/*
                    The learner's half, rendered with the same controls the real
                    form uses and disabled throughout. Deliberately the controls
                    rather than a description of them: the question worth
                    answering here is "does this look right to answer", and a
                    list of question text cannot answer it.
                  */}
                  <div className="mt-2 pl-6">
                    {item.type === "matching" && item.matchPrompts && item.options ? (
                      <div className="space-y-2">
                        {item.matchPrompts.map((prompt) => (
                          <label key={prompt.id} className="grid gap-1 text-sm sm:grid-cols-[1fr_16rem] sm:items-center sm:gap-3">
                            <span>{prompt.text}</span>
                            <select disabled className="w-full rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm">
                              <option>{t("paper.matchChoose")}</option>
                            </select>
                          </label>
                        ))}
                      </div>
                    ) : item.type === "file_upload" ? (
                      <input type="file" disabled className="text-sm" />
                    ) : item.options ? (
                      <fieldset className="space-y-1.5" disabled>
                        <legend className="sr-only">{item.stem}</legend>
                        {item.type === "multiple_response" ? (
                          <p className="text-xs text-[var(--muted)]">{t("paper.chooseAll")}</p>
                        ) : null}
                        {item.options.map((option) => (
                          <label key={option.id} className="flex items-start gap-2 text-sm">
                            <input type={item.type === "multiple_response" ? "checkbox" : "radio"} name={item.id} className="mt-1" disabled />
                            <span>{option.text}</span>
                            {!asLearner && item.correctOptionIds?.includes(option.id) ? (
                              <span className="text-xs font-medium" style={{ color: "var(--success)" }}>
                                {t("preview.correct")}
                              </span>
                            ) : null}
                          </label>
                        ))}
                        {item.type === "true_false_justified" ? (
                          <textarea disabled rows={3} placeholder={t("paper.justifyHint")} className="mt-2 w-full rounded-md border border-[var(--border)] px-3 py-2 text-sm" />
                        ) : null}
                      </fieldset>
                    ) : item.type === "numeric" ? (
                      <input
                        type="number"
                        disabled
                        placeholder={t("preview.aNumber")}
                        className="w-40 rounded-md border border-[var(--border)] px-3 py-2 text-sm"
                      />
                    ) : (
                      <textarea
                        disabled
                        rows={item.type === "long_answer" ? 10 : 3}
                        placeholder={
                          item.type === "long_answer" ? t("paper.detail") : t("assess.yourAnswer")
                        }
                        className="w-full rounded-md border border-[var(--border)] px-3 py-2 text-sm leading-relaxed"
                      />
                    )}
                  </div>

                  {/*
                    The author's half. A parser that got question three's correct
                    answer wrong is invisible until a learner appeals, so the
                    answer sits beside the question rather than in the document
                    it was read from.
                  */}
                  {asLearner ? null : (
                  <div className="mt-3 ml-6 rounded-md border border-[var(--border)] bg-[var(--background)] px-3 py-2">
                    <p className="text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">
                      {item.markedBy === "app" ? t("preview.byApp") : t("preview.byAssessor")}
                    </p>
                    {item.markingGuide ? (
                      <p className="mt-1 whitespace-pre-wrap text-sm">{item.markingGuide}</p>
                    ) : item.markedBy === "app" ? (
                      <p className="mt-1 text-sm text-[var(--muted)]">{t("preview.tickedAbove")}</p>
                    ) : (
                      <p className="mt-1 text-sm" style={{ color: "var(--danger)" }}>
                        {t("preview.noGuide")}
                      </p>
                    )}
                    {/* Written here, where the gap is seen (D102). Not for a question the platform marks itself. */}
                    {item.markedBy === "assessor" ? <GuideForm paperId={id} itemId={item.id} current={item.markingGuide ?? null} /> : null}
                  </div>
                  )}
                </li>
              ))}
            </ol>
          </section>
        ))}
      </div>

      {items.length > 0 ? (
        <div className="mt-5">
          <Card title={t("common.declaration")}>
            <p className="text-sm text-[var(--muted)]">{t("preview.declarationIntro")}</p>
            <p className="mt-2 whitespace-pre-wrap text-sm">{paper.declarationText}</p>
          </Card>
        </div>
      ) : null}
    </AppShell>
  );
}
