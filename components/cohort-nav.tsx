import Link from "next/link";
import { pageT, requireSession } from "@/lib/request";
import { cohortLifecycleOnce } from "@/lib/cohort-lifecycle";
import { COHORT_TABS, tabOf, tabProgress, type CohortSheet } from "@/lib/cohort-lifecycle-shape";
import { AttentionMascot } from "./tenant-illustration";

export type CohortPage = CohortSheet;

/**
 * The cohort as a workspace of four tabs (Roland, 6 December 2026: "Just do
 * the 4.2 spreadsheet version"), as section 4.2 of the lifecycle
 * specification lays it out: Setup and enrolment; Rollout and facilitation
 * plan; Delivery and assessment; EISA readiness and closeout.
 *
 * It replaced a seven-step bar with a fifteen-point tracker beneath it, which
 * took a whole page to say what to do next. Now one line says that, with the
 * mascot and a button straight to it (testing session of 1 December: "your
 * little mascot must tell me where I must be"); each tab shows how much of it
 * is done and whether anything in it is overdue; and the open tab lists its
 * sheets, the cohort's existing pages.
 */
export async function CohortNav({ cohortId, current }: { cohortId: string; current: CohortPage }) {
  const t = await pageT();
  const session = await requireSession();
  const base = `/cohorts/${cohortId}`;
  const life = await cohortLifecycleOnce(session, cohortId).catch(() => null);
  const point = life?.nextPoint ?? null;
  const steps = life?.nextSteps ?? [];
  const progress = life ? tabProgress(life.track) : null;
  const guided = session.guidance !== false;
  const canArchive = session.permissions.includes("records:manage");
  const open = tabOf(current);

  const sheetHref: Record<CohortSheet, string | null> = {
    overview: base,
    learners: `${base}/learners`,
    checklist: session.permissions.includes("checklist:manage") ? `${base}/checklist` : null,
    plan: `${base}/plan`,
    sessions: `${base}/sessions`,
    induction: `${base}/induction`,
    file: `${base}/file`,
    run: `${base}/today`,
    results: `${base}/results`,
    eisa: `${base}/eisa`,
    monitoring: `${base}/monitoring`,
    archive: canArchive ? `${base}/archive` : null,
  };

  return (
    <nav aria-label={t("cohortNav.label")} className="mb-6">
      {/* The one next thing, the same as the cohorts list names (D105). */}
      {/* More than one thing to do: numbered, in the order they are done, each with its link (Roland, 6 December 2026). */}
      {guided && steps.length > 1 ? (
        <div className="mb-3 flex gap-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-3">
          <AttentionMascot height={36} />
          <div className="min-w-0 flex-1 text-sm">
            <p className="font-semibold">{t("cohortNav.stepsHead", { count: steps.length })}</p>
            <ol className="mt-1.5 space-y-1.5">
              {steps.map((one, index) => (
                <li key={one.key} className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <span
                    aria-hidden
                    className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ${
                      index === 0 ? "bg-[var(--brand-primary)] text-white" : "border border-[var(--border)]"
                    }`}
                  >
                    {index + 1}
                  </span>
                  <span className="min-w-0 flex-1">
                    {t(`track.why.${one.key}` as Parameters<typeof t>[0])}
                    {one.state === "overdue" ? <span className="ml-2 text-xs font-semibold text-[var(--danger)]">{t("track.overdue")}</span> : null}
                  </span>
                  <Link
                    href={one.href}
                    className={
                      index === 0
                        ? "rounded-md px-3 py-1 text-sm font-medium text-white"
                        : "text-sm font-medium text-[var(--brand-primary)] hover:underline"
                    }
                    style={index === 0 ? { background: "var(--brand-primary)" } : undefined}
                  >
                    {t(`track.do.${one.key}` as Parameters<typeof t>[0])} →
                  </Link>
                </li>
              ))}
            </ol>
          </div>
        </div>
      ) : guided && point ? (
        <div className="mb-3 flex flex-wrap items-center gap-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-2">
          <AttentionMascot height={36} />
          <p className="min-w-0 flex-1 text-sm">
            <span className="font-semibold">{t("cohortNav.next")}</span> {t(`track.why.${point.key}` as Parameters<typeof t>[0])}
            {point.state === "overdue" ? <span className="ml-2 text-xs font-semibold text-[var(--danger)]">{t("track.overdue")}</span> : null}
          </p>
          <Link href={point.href} className="rounded-md px-3 py-1.5 text-sm font-medium text-white" style={{ background: "var(--brand-primary)" }}>
            {t(`track.do.${point.key}` as Parameters<typeof t>[0])} →
          </Link>
        </div>
      ) : null}

      {/* The four tabs, each with how far it has got. */}
      {/* Each tab a box of its own, the open one joined to its sheets below (Roland, 6 December: "make the tabs a bit more apparent"). */}
      <ol className="grid grid-cols-2 gap-1.5 border-b-2 border-[var(--brand-primary)] md:grid-cols-4" role="list">
        {COHORT_TABS.map((tab, index) => {
          const here = tab.key === open;
          const state = progress?.[tab.key];
          const done = state ? state.total > 0 && state.done === state.total : false;
          const first = tab.sheets.map((sheet) => sheetHref[sheet]).find((href): href is string => Boolean(href)) ?? base;
          return (
            <li key={tab.key}>
              <Link
                href={first}
                aria-current={here ? "page" : undefined}
                className={`flex h-full items-center gap-2 rounded-t-lg border-2 border-b-0 px-3 py-2.5 text-sm leading-tight ${
                  here
                    ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] font-semibold text-white"
                    : "border-[var(--border)] bg-[var(--surface)] text-[var(--foreground)] hover:border-[var(--brand-primary)]/50 hover:bg-[var(--brand-primary)]/5"
                }`}
              >
                <span
                  aria-hidden
                  className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ${
                    done
                      ? "bg-[var(--success)] text-white"
                      : state && state.overdue > 0
                        ? here
                          ? "bg-white text-[var(--danger)]"
                          : "border-2 border-[var(--danger)] text-[var(--danger)]"
                        : here
                          ? "border border-white/80 text-white"
                          : "border border-[var(--border)]"
                  }`}
                >
                  {done ? "✓" : state && state.overdue > 0 ? "!" : index + 1}
                </span>
                <span>{t(`cohortTab.${tab.key}`)}</span>
                {state && state.total > 0 && !done ? (
                  <span className={`text-xs font-normal tabular-nums ${here ? "text-white/80" : "text-[var(--muted)]"}`}>
                    {state.done}/{state.total}
                  </span>
                ) : null}
              </Link>
            </li>
          );
        })}
      </ol>

      {/* The open tab's sheets. */}
      <p className="flex flex-wrap gap-x-1 gap-y-1 rounded-b-lg border-2 border-t-0 border-[var(--brand-primary)] bg-[var(--surface)] px-2 py-1.5 text-sm">
        {COHORT_TABS.find((tab) => tab.key === open)!.sheets.map((sheet) => {
          const href = sheetHref[sheet];
          if (!href) return null;
          return sheet === current ? (
            <span key={sheet} aria-current="page" className="rounded-md bg-[var(--brand-primary)] px-2.5 py-1 font-medium text-white">
              {t(`cohortSheet.${sheet}`)}
            </span>
          ) : (
            <Link key={sheet} href={href} className="rounded-md px-2.5 py-1 hover:bg-[var(--border)]/40">
              {t(`cohortSheet.${sheet}`)}
            </Link>
          );
        })}
      </p>
    </nav>
  );
}
