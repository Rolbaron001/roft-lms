import Link from "next/link";
import { AttentionMascot } from "./tenant-illustration";
import { currentSession, guided, pageDates, pageT, requireTenant } from "@/lib/request";
import { maybe } from "@/lib/i18n";
import { roleLabelKey } from "@/lib/roles";
import type { Role } from "@/lib/rbac";
import { nextInRounds, roundFromDashboard, type DailyRound } from "@/lib/daily-round";
import { assessorDashboard, facilitatorDashboard, moderatorDashboard } from "@/lib/role-dashboards";

/**
 * The daily round on the home page (job sheet D77): how much of the day's
 * routine is done, the one next thing with its button, and, folded away
 * beneath, every step of each role's round with a tick or a count.
 *
 * Folded because a person holding several roles has a long round, and Heidi
 * asked on 9 September that the screens not become cluttered. Open for a
 * person with one role, whose round is short.
 *
 * Off, with the other guides, when the person has turned guidance off.
 */
export async function DailyRoundGuide({ rounds }: { rounds: DailyRound[] }) {
  if (rounds.length === 0 || !(await guided())) return null;
  const t = await pageT();
  const steps = rounds.flatMap((round) => round.steps);
  const done = steps.filter((step) => step.done).length;
  const next = nextInRounds(rounds);

  return (
    <section id="daily-round" aria-label={t("round.label")} className="mb-6 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4">
      <div className="flex flex-wrap items-center gap-3">
        <AttentionMascot height={56} />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">
            {t("round.title")} <span className="font-normal text-[var(--muted)]">{t("progress.done", { done, total: steps.length })}</span>
          </p>
          {next ? (
            <p className="mt-0.5 text-sm">
              <span className="font-medium">{t("round.next", { title: next.title })}</span>{" "}
              <span className="text-[var(--muted)]">{next.state}</span>
              {next.hint ? <span className="mt-0.5 block text-xs text-[var(--muted)]">{next.hint}</span> : null}
            </p>
          ) : (
            <p className="mt-0.5 text-sm text-[var(--success)]">{t("round.allDone")}</p>
          )}
        </div>
        {next ? (
          <Link href={next.href} className="rounded-md px-3 py-1.5 text-sm font-medium text-white" style={{ background: "var(--brand-primary)" }}>
            {next.action} →
          </Link>
        ) : null}
      </div>

      <details className="mt-3 border-t border-[var(--border)] pt-2" open={rounds.length === 1}>
        <summary className="cursor-pointer text-xs text-[var(--muted)]">{t("round.show")}</summary>
        <div className="mt-3 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {rounds.map((round) => (
            <div key={round.role}>
              <p className="text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">{round.label}</p>
              <ol className="mt-1.5 space-y-1.5">
                {round.steps.map((step, index) => (
                  <li key={step.key}>
                    <Link href={step.href} aria-current={step === next ? "step" : undefined} className="group flex items-start gap-2 text-sm">
                      <span
                        aria-hidden
                        className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs ${
                          step.done
                            ? "bg-[var(--success)]/20 text-[var(--success)]"
                            : step === next
                              ? "bg-[var(--brand-accent)] text-white"
                              : "border border-[var(--border)] text-[var(--muted)]"
                        }`}
                      >
                        {step.done ? "✓" : index + 1}
                      </span>
                      <span className="min-w-0">
                        <span className={`block group-hover:underline ${step.done ? "text-[var(--muted)]" : "font-medium"}`}>{step.title}</span>
                        <span className="block text-xs text-[var(--muted)]">{step.state}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ol>
            </div>
          ))}
        </div>
      </details>
    </section>
  );
}

const BUILDERS = {
  instructor: facilitatorDashboard,
  assessor: assessorDashboard,
  moderator: moderatorDashboard,
} as const;

/**
 * One line on a work page (the marking queue, the moderation queue, a class
 * register): where this role's round stands and the next thing in it, so a
 * person who finishes here is told where to go, without going back to Home.
 * When the next step is this page, the line says so and has no button.
 */
export async function RoundStrip({ role, here }: { role: keyof typeof BUILDERS; here: string }) {
  const session = await currentSession();
  if (!session || !session.roles.includes(role as Role) || !(await guided())) return null;
  const tenant = await requireTenant();
  const t = await pageT();
  const { day } = await pageDates();
  const part = await BUILDERS[role](session, { t, day, now: new Date(), light: true }).catch((error: unknown) => {
    console.error("The daily round could not be built", error);
    return null;
  });
  if (!part) return null;
  const label = maybe(t, roleLabelKey(role as Role, tenant.combinedFacilitatorAssessor)) ?? role;
  const round = roundFromDashboard(part, t, label, session.permissions);
  if (!round) return null;
  const done = round.steps.filter((step) => step.done).length;
  const next = nextInRounds([round]);
  const isHere = next ? next.href.split(/[?#]/)[0] === here : false;

  return (
    <aside aria-label={t("round.label")} className="mb-6 flex flex-wrap items-center gap-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5">
      <AttentionMascot height={40} />
      <p className="min-w-0 flex-1 text-sm">
        <span className="text-[var(--muted)]">{t("round.stripTitle", { role: label, done, total: round.steps.length })}</span>{" "}
        {next ? (
          <>
            <span className="font-medium">{isHere ? t("round.hereNow", { title: next.title }) : t("round.next", { title: next.title })}</span>{" "}
            <span className="text-[var(--muted)]">{next.state}</span>
          </>
        ) : (
          <span className="text-[var(--success)]">{t("round.roleDone")}</span>
        )}
      </p>
      <Link href="/#daily-round" className="text-xs text-[var(--muted)] underline-offset-2 hover:underline">
        {t("round.whole")}
      </Link>
      {next && !isHere ? (
        <Link href={next.href} className="rounded-md px-3 py-1.5 text-sm font-medium text-white" style={{ background: "var(--brand-primary)" }}>
          {next.action} →
        </Link>
      ) : null}
    </aside>
  );
}
