import Link from "next/link";
import { pageDates, pageT, requireSession } from "@/lib/request";
import { qualificationNavigation } from "@/lib/qualification-build";
import { loadProgrammeSteps } from "@/lib/programme-steps";
import { HintText, hintId } from "./hint";
import { NextStepGuide } from "./progress-map";

/**
 * A way round a qualification once it is loaded. Roland, 2 October 2026:
 * "once everything is uploaded there needs to be a way to browse the
 * qualification. Maybe a floating menu bar that can take one to the Study
 * Units, Workbooks, etc."
 *
 * On every page that belongs to a qualification: its own page, each study
 * unit's, the learner's-eye preview and the check before it goes live. It
 * stays at the top as the page scrolls, and marks where you are. Kept to one
 * quiet line, so it guides without crowding (design restraint).
 */
export async function QualificationNav({
  qualificationId,
  current,
}: {
  qualificationId: string;
  /** "overview", "preview", "verify", or a study unit's course id. */
  current: string;
}) {
  const t = await pageT();
  const session = await requireSession();
  const { units } = await qualificationNavigation(session, qualificationId);
  const base = `/qualifications/${qualificationId}`;
  // Hover hints only while the person has guidance on (D77).
  const showHints = session.guidance !== false;

  // Each item says where it goes on hover and focus (D70, Roland, 1 December 2026).
  const link = (href: string, label: string, active: boolean, wanted?: string) => {
    const hint = showHints ? wanted : undefined;
    return (
    <span key={href} className="group relative">
      <Link
        href={href}
        aria-current={active ? "page" : undefined}
        aria-describedby={hint ? hintId("nav", href) : undefined}
        className={`inline-block whitespace-nowrap rounded px-2 py-1 ${
          active ? "bg-[var(--brand-primary)] text-white" : "text-[var(--foreground)] hover:bg-[var(--border)]/40"
        }`}
      >
        {label}
      </Link>
      {hint ? <HintText id={hintId("nav", href)} text={hint} /> : null}
    </span>
    );
  };

  const steps = current === "overview" ? null : await loadProgrammeSteps(session, qualificationId, t, (await pageDates()).day).catch(() => null);

  return (
    <>
    <nav
      aria-label={t("qualNav.label")}
      className="sticky top-0 z-20 -mx-4 mb-6 flex flex-wrap items-center gap-1 border-b border-[var(--border)] bg-[var(--background)]/95 px-4 py-2 text-sm backdrop-blur"
    >
      {link(base, t("qualNav.overview"), current === "overview", t("qualNav.hint.overview"))}
      <span className="ml-2 text-xs uppercase tracking-wide text-[var(--muted)]">{t("qualNav.units")}</span>
      {units.map((unit) =>
        unit.courseId
          ? link(`/courses/${unit.courseId}`, unit.code, current === unit.courseId, t("qualNav.hint.unit", { unit: `${unit.code} ${unit.title}` }))
          : (
              <span key={unit.code} className="px-2 py-1 text-[var(--muted)]" title={t("qualNav.notBuilt")}>
                {unit.code}
              </span>
            ),
      )}
      <span aria-hidden className="mx-1 text-[var(--muted)]">·</span>
      {link(`${base}#documents`, t("qualNav.documents"), false, t("qualNav.hint.documents"))}
      {/* Which unit each document is in and which guide each paper has (D60). */}
      {link(`${base}/map`, t("qualNav.map"), current === "map", t("qualNav.hint.map"))}
      {link(`${base}/verify#assessments`, t("qualNav.assessments"), false, t("qualNav.hint.assessments"))}
      {link(`${base}/learner`, t("qualNav.learner"), current === "preview", t("qualNav.hint.learner"))}
      {link(`${base}/verify`, t("qualNav.verify"), current === "verify", t("qualNav.hint.verify"))}
    </nav>
    {/* The next thing to do, on every programme page but the Overview, which
        has the whole step map (D66, 1 December 2026). */}
    {steps ? (
      <NextStepGuide
        steps={steps}
        overviewHref={base}
        herePath={current === "verify" ? `${base}/verify` : current === "map" ? `${base}/map` : current === "preview" ? `${base}/learner` : undefined}
      />
    ) : null}
    </>
  );
}
