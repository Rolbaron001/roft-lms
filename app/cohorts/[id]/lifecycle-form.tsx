"use client";

import { useActionState } from "react";
import { lifecycleAction, type LifecycleState } from "./lifecycle-actions";

/**
 * A form for one life-cycle record (job sheet D99). The fields are drawn by
 * the page; this only sends them and shows what came back.
 */
export function LifecycleForm({
  cohortId,
  intent,
  submit,
  working,
  disabled = false,
  className = "space-y-3",
  children,
}: {
  cohortId: string;
  intent: "expected" | "activate" | "entries" | "learner";
  submit: string;
  working: string;
  disabled?: boolean;
  className?: string;
  children?: React.ReactNode;
}) {
  const [state, act, pending] = useActionState<LifecycleState, FormData>(lifecycleAction, {});

  return (
    <form action={act} className={className}>
      <input type="hidden" name="cohortId" value={cohortId} />
      <input type="hidden" name="intent" value={intent} />
      {children}
      <div>
        <button
          type="submit"
          disabled={pending || disabled}
          className={
            intent === "activate"
              ? "rounded-md px-4 py-2 text-sm font-semibold text-white transition hover:opacity-90 disabled:opacity-50"
              : "rounded-md border border-[var(--border)] px-3 py-1.5 text-sm disabled:opacity-60"
          }
          style={intent === "activate" ? { background: "var(--brand-primary)" } : undefined}
        >
          {pending ? working : submit}
        </button>
      </div>
      {state.error ? (
        <p role="alert" className="rounded-md border border-[var(--danger)]/30 bg-[var(--danger)]/5 px-3 py-2 text-sm text-[var(--danger)]">
          {state.error}
        </p>
      ) : null}
      {state.notice ? (
        <p className="rounded-md border border-[var(--success)]/30 bg-[var(--success)]/5 px-3 py-2 text-sm text-[var(--success)]">{state.notice}</p>
      ) : null}
    </form>
  );
}
