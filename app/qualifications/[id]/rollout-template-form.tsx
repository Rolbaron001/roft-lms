"use client";

import { useActionState } from "react";
import { useT } from "@/components/i18n";
import { qualificationTemplateAction, type QualificationTemplateState } from "./rollout-template-actions";

/**
 * The qualification's roll-out template (D95): the schedule its cohorts are
 * drafted from. Checked first, kept on the second press.
 */
export function RolloutTemplateForm({
  qualificationId,
  current,
}: {
  qualificationId: string;
  current: { filename: string; firstDate: string | null; classes: number; gaps: string[]; saved: string } | null;
}) {
  const t = useT();
  const [state, act, pending] = useActionState<QualificationTemplateState, FormData>(qualificationTemplateAction, {});
  const preview = state.preview;
  const gaps = preview?.gaps ?? (state.done ? [] : current?.gaps ?? []);
  return (
    <form action={act} className="space-y-3">
      <input type="hidden" name="qualificationId" value={qualificationId} />
      {current ? (
        <p className="text-sm">{t("qualTemplate.current", { filename: current.filename, classes: current.classes, saved: current.saved })}</p>
      ) : (
        <p className="text-sm text-[var(--muted)]">{t("qualTemplate.none")}</p>
      )}
      <input name="file" type="file" accept=".xlsx" required className="block text-sm" />
      <div className="flex flex-wrap gap-2">
        <button type="submit" name="mode" value="check" disabled={pending} className="rounded-md border border-[var(--border)] px-3 py-1.5 text-sm font-medium disabled:opacity-60">
          {t("rolloutImport.check")}
        </button>
        {preview ? (
          <button type="submit" name="mode" value="save" disabled={pending} className="rounded-md px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-60" style={{ background: "var(--brand-primary)" }}>
            {current ? t("qualTemplate.replace") : t("qualTemplate.keep")}
          </button>
        ) : null}
      </div>
      {state.error ? <p role="alert" className="text-sm text-[var(--danger)]">{state.error}</p> : null}
      {state.done ? <p className="text-sm text-[var(--success)]">{state.done}</p> : null}
      {preview ? (
        <p className="text-sm">
          {t("qualTemplate.read", { classes: preview.classes, workbooks: preview.workbooks, summatives: preview.summatives, first: preview.firstDate ?? "" })}
        </p>
      ) : null}
      {gaps.length > 0 ? (
        <div className="rounded-md border border-[var(--warning)]/40 bg-[var(--warning)]/10 px-3 py-2 text-sm">
          <p className="font-semibold">{t("rolloutTemplate.gaps")}</p>
          <ul className="mt-1 list-disc pl-5">
            {gaps.map((gap) => (
              <li key={gap}>{gap}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </form>
  );
}
