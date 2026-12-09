"use client";

import { useActionState } from "react";
import { useT } from "@/components/i18n";
import { DateField } from "@/components/date-field";
import { setAccreditationAction, type AccreditationState } from "./dates-actions";

const inputClass =
  "w-full rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-sm outline-none focus:border-[var(--brand-accent)]";

/** The accreditation letter's details for this programme (D121). */
export function AccreditationForm({
  qualificationId,
  current,
}: {
  qualificationId: string;
  current: { number: string | null; letterDate: string | null; start: string | null; end: string | null };
}) {
  const t = useT();
  const [state, action, pending] = useActionState<AccreditationState, FormData>(setAccreditationAction, {});
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-4">
      <input type="hidden" name="qualificationId" value={qualificationId} />
      <label className="block space-y-1">
        <span className="block text-xs font-medium">{t("accr.number")}</span>
        <input name="number" defaultValue={current.number ?? ""} className={inputClass} />
      </label>
      <label className="block space-y-1">
        <span className="block text-xs font-medium">{t("accr.letterDate")}</span>
        <DateField name="letterDate" defaultValue={current.letterDate ?? ""} className={inputClass} />
      </label>
      <label className="block space-y-1">
        <span className="block text-xs font-medium">{t("accr.start")}</span>
        <DateField name="start" defaultValue={current.start ?? ""} className={inputClass} />
      </label>
      <label className="block space-y-1">
        <span className="block text-xs font-medium">{t("accr.end")}</span>
        <DateField name="end" defaultValue={current.end ?? ""} className={inputClass} />
      </label>
      <div className="flex items-center gap-3 sm:col-span-4">
        <button
          type="submit"
          disabled={pending}
          className="rounded-md border border-[var(--border)] px-3 py-1.5 text-sm font-medium disabled:opacity-60"
        >
          {pending ? t("life.saving") : t("life.save")}
        </button>
        {state.error ? (
          <span role="alert" className="text-sm text-[var(--danger)]">
            {state.error}
          </span>
        ) : state.notice ? (
          <span role="status" className="text-sm text-[var(--muted)]">
            {state.notice}
          </span>
        ) : null}
      </div>
    </form>
  );
}
