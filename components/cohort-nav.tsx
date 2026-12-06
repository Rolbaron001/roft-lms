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
  const progress = life ? tabProgress(life.track) : null;
  const guided = session.guidance !== false;
  const canArchive = session.permissions.includes("records:manage");
  const open = tabOf(current);

  const sheetHref: Record<CohortSheet, string | null> = {
    overview: base,
    learners: `${base}/learners`,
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
      {guided && point ? (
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
      <ol className="flex flex-wrap gap-1 border-b border-[var(--border)]" role="list">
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
                className={`-mb-px flex items-center gap-2 rounded-t-md border px-3 py-2 text-sm ${
                  here
                    ? "border-[var(--border)] border-b-[var(--surface)] bg-[var(--surface)] font-semibold"
                    : "border-transparent text-[var(--muted)] hover:text-[var(--foreground)]"
                }`}
              >
                <span
                  aria-hidden
                  className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ${
                    done
                      ? "bg-[var(--success)] text-white"
                      : state && state.overdue > 0
                        ? "border-2 border-[var(--danger)] text-[var(--danger)]"
                        : "border border-[var(--border)]"
                  }`}
                >
                  {done ? "✓" : state && state.overdue > 0 ? "!" : index + 1}
                </span>
                <span>{t(`cohortTab.${tab.key}`)}</span>
                {state && state.total > 0 && !done ? (
                  <span className="text-xs font-normal tabular-nums text-[var(--muted)]">
                    {state.done}/{state.total}
                  </span>
                ) : null}
              </Link>
            </li>
          );
        })}
      </ol>

      {/* The open tab's sheets. */}
      <p className="flex flex-wrap gap-x-1 gap-y-1 rounded-b-lg border border-t-0 border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 text-sm">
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
