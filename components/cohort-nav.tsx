import Link from "next/link";
import { pageT, requireSession } from "@/lib/request";
import { ADMINISTER_STEPS, COHORT_STEPS, PLAN_STEPS, cohortJourney, type CohortStepKey } from "@/lib/cohort-journey";
import { cohortLifecycleOnce } from "@/lib/cohort-lifecycle";
import { stepsDone, TRACK_STEP } from "@/lib/cohort-lifecycle-shape";
import { HintText, hintId } from "./hint";
import { AttentionMascot } from "./tenant-illustration";

export type CohortPage = CohortStepKey | "overview" | "results" | "file";

/**
 * The guide on every page of a cohort (Roland, 8 October 2026: "we need to add
 * step-by-step navigation ... throughout the LMS"; testing session of 1
 * December: "there needs to be a step by step, and your little mascot must
 * tell me where I must be").
 *
 * Each step is its own page with a clear end (job sheet D74). The cohort used
 * to be one long page, with a list of its sections whose highlight moved as
 * the page scrolled: Roland found it jumped while he was reading, and nobody
 * could tell what came next once the learners were in. Now the bar shows
 * every step, ticks what the platform holds, marks the page you are on, and
 * says the one next thing with a button to it (none where you are already
 * there). Beneath it, the cohort's other places: its overview, results and
 * file.
 */
export async function CohortNav({ cohortId, current }: { cohortId: string; current: CohortPage }) {
  const t = await pageT();
  const session = await requireSession();
  const base = `/cohorts/${cohortId}`;
  // Ticks and the next thing come from the cohort's tracker (D105), so the bar,
  // the tracker and the cohorts list always agree (Roland, 6 December 2026).
  // The older reading stands in only if the tracker cannot be read.
  const life = await cohortLifecycleOnce(session, cohortId).catch(() => null);
  const journey = life
    ? {
        done: stepsDone(life.track),
        running: Boolean(life.cohort.activatedAt) && !life.facts.archived && !life.facts.cancelled,
      }
    : await cohortJourney(session, cohortId);
  const point = life?.nextPoint ?? null;
  const canArchive = session.permissions.includes("records:manage");
  const guided = session.guidance !== false;

  const href: Record<CohortStepKey, string | null> = {
    learners: `${base}/learners`,
    plan: `${base}/plan`,
    sessions: `${base}/sessions`,
    induction: `${base}/induction`,
    run: `${base}/today`,
    eisa: `${base}/eisa`,
    archive: canArchive ? `${base}/archive` : null,
  };
  const places: { key: "overview" | "results" | "file"; href: string }[] = [
    { key: "overview", href: base },
    { key: "results", href: `${base}/results` },
    { key: "file", href: `${base}/file` },
  ];
  const next: CohortStepKey | null = life ? (point ? TRACK_STEP[point.key] : null) : (journey as Awaited<ReturnType<typeof cohortJourney>>).next;
  const nextHref = point ? point.href : next ? href[next] : null;

  return (
    <nav aria-label={t("cohortNav.label")} className="mb-6 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-3">
      {/* Two parts (D96): planning the delivery, then administering it. */}
      <div className="flex flex-wrap items-start gap-x-6 gap-y-2">
      {([["plan", PLAN_STEPS], ["administer", ADMINISTER_STEPS]] as const).map(([group, steps]) => (
      <div key={group} className="min-w-0">
      <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">{t(`cohortNav.group.${group}`)}</p>
      <ol className="flex flex-wrap items-center gap-x-1 gap-y-1.5 text-sm">
        {steps.map((step, position) => {
          const index = COHORT_STEPS.indexOf(step);
          const done = journey.done[step];
          const isNext = next === step;
          const here = current === step;
          // Running it is a state, not a step to finish: under way while it runs.
          const underWay = step === "run" && !done && journey.running;
          const marker = (
            <span
              aria-hidden
              className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ${
                done
                  ? "bg-[var(--success)] text-white"
                  : underWay
                    ? "bg-[var(--brand-accent)] text-white"
                    : here
                      ? "border border-white/70 text-white"
                      : isNext
                      ? "border-2 border-[var(--brand-accent)] text-[var(--foreground)]"
                      : "border border-[var(--border)] text-[var(--muted)]"
              }`}
            >
              {done ? "✓" : underWay ? "↻" : index + 1}
            </span>
          );
          const text = (
            <>
              {marker}
              <span>{t(`cohortNav.step.${step}`)}</span>
              <span className="sr-only">{done ? t("cohortNav.done") : underWay ? t("cohortNav.underWay") : isNext ? t("cohortNav.isNext") : ""}</span>
            </>
          );
          const target = href[step];
          return (
            <li key={step} className="flex items-center gap-1">
              {position > 0 ? <span aria-hidden className="px-0.5 text-[var(--muted)]">›</span> : null}
              {target ? (
                <span className="group relative">
                  <Link
                    href={target}
                    aria-current={here ? "page" : undefined}
                    aria-describedby={guided ? hintId("cohort-step", index) : undefined}
                    className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-1 ${
                      here ? "bg-[var(--brand-primary)] text-white" : "hover:bg-[var(--border)]/40"
                    }`}
                  >
                    {text}
                  </Link>
                  {guided ? <HintText id={hintId("cohort-step", index)} text={t(`cohortNav.hint.${step}`)} align={index > 4 ? "right" : "left"} /> : null}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap px-2 py-1 text-[var(--muted)]">{text}</span>
              )}
            </li>
          );
        })}
      </ol>
      </div>
      ))}
      </div>

      {/* The one next thing, with the mascot, and its button (D74, D77). */}
      {guided && point ? (
        // The tracker's next point, in words, with the button straight to where it is done.
        <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-[var(--border)] pt-3">
          <AttentionMascot height={44} />
          <p className="min-w-0 flex-1 text-sm">
            <span className="font-semibold">{t("cohortNav.next")}</span> {t(`track.why.${point.key}` as Parameters<typeof t>[0])}
            {point.state === "overdue" ? <span className="ml-2 text-xs font-semibold text-[var(--danger)]">{t("track.overdue")}</span> : null}
          </p>
          <Link href={point.href} className="rounded-md px-3 py-1.5 text-sm font-medium text-white" style={{ background: "var(--brand-primary)" }}>
            {t(`track.do.${point.key}` as Parameters<typeof t>[0])} →
          </Link>
        </div>
      ) : guided && !life && next ? (
        <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-[var(--border)] pt-3">
          <AttentionMascot height={44} />
          <p className="min-w-0 flex-1 text-sm">
            <span className="font-semibold">{t("cohortNav.next")}</span> {t(`cohortNav.nextText.${next}`)}
          </p>
          {nextHref && current !== next ? (
            <Link href={nextHref} className="rounded-md px-3 py-1.5 text-sm font-medium text-white" style={{ background: "var(--brand-primary)" }}>
              {t(`cohortNav.go.${next}`)} →
            </Link>
          ) : null}
        </div>
      ) : null}

      <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 border-t border-[var(--border)] pt-2 text-sm">
        {places.map((place) =>
          current === place.key ? (
            <span key={place.key} aria-current="page" className="font-semibold">
              {t(`cohortNav.place.${place.key}`)}
            </span>
          ) : (
            <Link key={place.key} href={place.href} className="text-[var(--brand-primary)] underline-offset-2 hover:underline">
              {t(`cohortNav.place.${place.key}`)}
            </Link>
          ),
        )}
      </p>
    </nav>
  );
}
