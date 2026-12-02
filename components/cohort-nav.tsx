import Link from "next/link";
import { pageT, requireSession } from "@/lib/request";
import { COHORT_STEPS, cohortJourney, type CohortStepKey } from "@/lib/cohort-journey";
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
  const journey = await cohortJourney(session, cohortId);
  const base = `/cohorts/${cohortId}`;
  const canArchive = session.permissions.includes("records:manage");
  const guided = session.guidance !== false;

  const href: Record<CohortStepKey, string | null> = {
    learners: `${base}/learners`,
    plan: `${base}/plan`,
    sessions: `${base}/sessions`,
    payment: `${base}/payment`,
    run: `${base}/today`,
    archive: canArchive ? `${base}/archive` : null,
  };
  const places: { key: "overview" | "results" | "file"; href: string }[] = [
    { key: "overview", href: base },
    { key: "results", href: `${base}/results` },
    { key: "file", href: `${base}/file` },
  ];
  const next = journey.next;
  const nextHref = next ? href[next] : null;

  return (
    <nav aria-label={t("cohortNav.label")} className="mb-6 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-3">
      <ol className="flex flex-wrap items-center gap-x-1 gap-y-1.5 text-sm">
        {COHORT_STEPS.map((step, index) => {
          const done = journey.done[step];
          const isNext = next === step;
          const here = current === step;
          const marker = (
            <span
              aria-hidden
              className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ${
                done
                  ? "bg-[var(--success)] text-white"
                  : isNext
                    ? "border-2 border-[var(--brand-accent)] text-[var(--foreground)]"
                    : "border border-[var(--border)] text-[var(--muted)]"
              }`}
            >
              {done ? "✓" : index + 1}
            </span>
          );
          const text = (
            <>
              {marker}
              <span>{t(`cohortNav.step.${step}`)}</span>
              <span className="sr-only">{done ? t("cohortNav.done") : isNext ? t("cohortNav.isNext") : ""}</span>
            </>
          );
          const target = href[step];
          return (
            <li key={step} className="flex items-center gap-1">
              {index > 0 ? <span aria-hidden className="px-0.5 text-[var(--muted)]">›</span> : null}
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
                  {guided ? <HintText id={hintId("cohort-step", index)} text={t(`cohortNav.hint.${step}`)} align={index > 3 ? "right" : "left"} /> : null}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap px-2 py-1 text-[var(--muted)]">{text}</span>
              )}
            </li>
          );
        })}
      </ol>

      {/* The one next thing, with the mascot, and its button (D74, D77). */}
      {guided && next ? (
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
