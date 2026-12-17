import Link from "next/link";
import { AttentionMascot } from "@/components/tenant-illustration";
import { nextStudioStep, type StudioStep } from "./steps";

/**
 * The studio project's steps, the way a cohort's are set out: the mascot says
 * what to do now, one button goes straight to it, and the numbered steps show
 * where the project stands from start to end.
 */
export function StudioGuide({ steps, actions }: { steps: StudioStep[]; actions?: Partial<Record<StudioStep["key"], React.ReactNode>> }) {
  const next = nextStudioStep(steps);
  const done = steps.filter((s) => s.done).length;
  return (
    <section aria-label="Your next step" className="mb-6 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
      <div className="flex gap-4">
        <AttentionMascot height={56} />
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold uppercase tracking-wide text-[var(--brand-primary)]">
            Step {steps.indexOf(next) + 1} of {steps.length} · {done} done
          </p>
          <p className="mt-0.5 text-base font-bold">{next.label}</p>
          <p className="mt-1 max-w-3xl text-sm">{next.prompt}</p>
          {/* The step done right here where it can be (approving), rather than a jump to it (17 December 2026). */}
          {actions?.[next.key] ? (
            <div className="mt-3">{actions[next.key]}</div>
          ) : next.button ? (
            <Link href={next.href} className="mt-3 inline-block rounded-md bg-[var(--brand-primary)] px-4 py-2 text-sm font-medium text-white hover:opacity-90">
              {next.button} →
            </Link>
          ) : null}
        </div>
      </div>
      <ol className="mt-4 grid gap-1.5 border-t border-[var(--border)] pt-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
        {steps.map((s, i) => {
          const current = s === next;
          return (
            <li key={s.key} className="flex items-center gap-2">
              <span
                aria-hidden
                className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ${
                  s.done ? "bg-[var(--success)] text-white" : current ? "bg-[var(--brand-primary)] text-white" : "border border-[var(--border)] text-[var(--muted)]"
                }`}
              >
                {s.done ? "✓" : i + 1}
              </span>
              {s.button && !s.done ? (
                <Link href={s.href} className={current ? "font-semibold text-[var(--brand-primary)] hover:underline" : "text-[var(--muted)] hover:underline"}>
                  {s.label}
                </Link>
              ) : (
                // Done is shown by the green tick alone: a line through it read as a printing fault (Heidi, 17 December 2026).
                <span className="text-[var(--muted)]">{s.label}</span>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
