"use client";

import { useActionState, useState } from "react";
import { useT } from "@/components/i18n";
import { sendWelcomeAction, type WelcomeState } from "./welcome-actions";

/**
 * Welcoming the cohort's learners (job sheet D91): everyone ticked, untick
 * those to leave out, an optional message, one button.
 */
export function WelcomeForm({
  cohortId,
  learners,
}: {
  cohortId: string;
  /** `state`: where the learner stands, already in words. */
  learners: { userId: string; name: string; email: string; state: string; done: boolean }[];
}) {
  const t = useT();
  const [state, action, pending] = useActionState<WelcomeState, FormData>(sendWelcomeAction, {});
  const [ticked, setTicked] = useState<Set<string>>(() => new Set(learners.map((one) => one.userId)));
  const toggle = (userId: string) =>
    setTicked((current) => {
      const next = new Set(current);
      if (next.has(userId)) next.delete(userId);
      else next.add(userId);
      return next;
    });

  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="cohortId" value={cohortId} />
      <div className="flex flex-wrap gap-3 text-xs">
        <button type="button" className="text-[var(--brand-primary)] hover:underline" onClick={() => setTicked(new Set(learners.map((one) => one.userId)))}>
          {t("welcome.all")}
        </button>
        <button type="button" className="text-[var(--brand-primary)] hover:underline" onClick={() => setTicked(new Set())}>
          {t("welcome.none")}
        </button>
      </div>
      <ul className="divide-y divide-[var(--border)] text-sm">
        {learners.map((one) => (
          <li key={one.userId} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
            <label className="flex items-center gap-2">
              <input type="checkbox" name="userId" value={one.userId} aria-label={one.name} checked={ticked.has(one.userId)} onChange={() => toggle(one.userId)} />
              <span>{one.name}</span>
              <span className="text-xs text-[var(--muted)]">{one.email}</span>
            </label>
            <span className={`text-xs ${one.done ? "text-[var(--success)]" : "text-[var(--muted)]"}`}>{one.state}</span>
          </li>
        ))}
      </ul>
      <label className="block text-sm">
        <span className="font-medium">{t("welcome.message")}</span>
        <span className="block text-xs text-[var(--muted)]">{t("welcome.messageHint")}</span>
        <textarea name="message" rows={4} maxLength={2000} className="mt-1 block w-full max-w-2xl rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm" />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={pending || ticked.size === 0}
          className="rounded-md bg-[var(--brand-primary)] px-4 py-2 text-sm font-medium text-white disabled:opacity-60"
        >
          {pending ? t("welcome.sending") : ticked.size === 1 ? t("welcome.sendOne") : t("welcome.send", { count: ticked.size })}
        </button>
        {state.notice ? <p className="text-sm text-[var(--success)]">{state.notice}</p> : null}
        {state.error ? (
          <p role="alert" className="text-sm text-[var(--danger)]">
            {state.error}
          </p>
        ) : null}
      </div>
    </form>
  );
}
