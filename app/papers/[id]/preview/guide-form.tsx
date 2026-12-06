"use client";

import { useActionState, useState } from "react";
import { useT } from "@/components/i18n";
import { setMarkingGuideAction, type GuideState } from "./actions";

/**
 * Adding or correcting one question's marking guide where the gap is seen
 * (6 December 2026, D102): the preview used to say "Add one" with nowhere to
 * do it.
 */
export function GuideForm({ paperId, itemId, current }: { paperId: string; itemId: string; current: string | null }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [state, action, saving] = useActionState<GuideState, FormData>(setMarkingGuideAction, {});

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="mt-1 text-sm font-medium text-[var(--brand-primary)] hover:underline">
        {current ? t("preview.changeGuide") : t("preview.addGuide")} →
      </button>
    );
  }
  return (
    <form action={action} className="mt-2 space-y-2">
      <input type="hidden" name="paperId" value={paperId} />
      <input type="hidden" name="itemId" value={itemId} />
      <textarea
        name="guide"
        rows={4}
        defaultValue={current ?? ""}
        placeholder={t("preview.guideHint")}
        className="w-full rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm"
      />
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={saving}
          className="rounded-md px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-60"
          style={{ background: "var(--brand-primary)" }}
        >
          {saving ? t("dateStyle.saving") : t("dateStyle.save")}
        </button>
        <button type="button" onClick={() => setOpen(false)} className="text-sm text-[var(--muted)] hover:underline">
          {t("preview.cancelGuide")}
        </button>
        {state.notice ? <p className="text-sm text-[var(--success)]">{state.notice}</p> : null}
        {state.error ? <p role="alert" className="text-sm text-[var(--danger)]">{state.error}</p> : null}
      </div>
    </form>
  );
}
