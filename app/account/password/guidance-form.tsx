"use client";

import { useActionState } from "react";
import { useT } from "@/components/i18n";
import { chooseGuidanceAction, type LanguageState } from "./actions";

/**
 * A person turning the step-by-step guides on or off for themselves (job sheet
 * D77). On by default: Roland, 2 December 2026.
 */
export function GuidanceForm({ current }: { current: boolean }) {
  const t = useT();
  const [state, action, pending] = useActionState<LanguageState, FormData>(chooseGuidanceAction, {});

  return (
    <form action={action} className="space-y-3" data-own-sitting>
      <p className="text-xs text-[var(--muted)]">{t("account.guidanceIntro")}</p>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="guidance" defaultChecked={current} className="h-4 w-4" />
        {t("account.guidanceLabel")}
      </label>
      {state.notice ? <p className="text-sm text-[var(--success)]">{state.notice}</p> : null}
      <button
        type="submit"
        disabled={pending}
        className="rounded-md border border-[var(--border)] px-3 py-1.5 text-sm font-medium disabled:opacity-60"
      >
        {t("account.guidanceSave")}
      </button>
    </form>
  );
}
