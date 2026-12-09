"use client";

import { useActionState } from "react";
import { DateField } from "@/components/date-field";
import { useT } from "@/components/i18n";
import { MONITORING_AREAS, MONITORING_RATINGS } from "@/lib/monitoring-areas";
import { recordVisitAction, respondAction, type VisitState } from "./actions";

const inputClass =
  "w-full rounded-md border border-[var(--border)] bg-white px-3 py-2 text-sm outline-none focus:border-[var(--brand-accent)] focus:ring-2 focus:ring-[var(--brand-accent)]/30";

function Outcome({ state }: { state: VisitState }) {
  if (state.error) {
    return (
      <p role="alert" className="rounded-md border border-[var(--danger)]/30 bg-[var(--danger)]/5 px-3 py-2 text-sm text-[var(--danger)]">
        {state.error}
      </p>
    );
  }
  return state.notice ? <p className="text-sm text-[var(--success)]">{state.notice}</p> : null;
}

function RatingSelect({ name, label }: { name: string; label: string }) {
  const t = useT();
  return (
    <label className="flex items-center justify-between gap-3 text-sm">
      <span>{label}</span>
      <select name={name} defaultValue="" className="rounded-md border border-[var(--border)] bg-white px-2 py-1 text-sm">
        <option value="">{t("visit.notRated")}</option>
        {MONITORING_RATINGS.map((value) => (
          <option key={value} value={value}>
            {t(`visit.rating.${value}`)}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Records a monitoring visit once it has taken place (D122). */
export function RecordVisit({ cohortId }: { cohortId: string }) {
  const t = useT();
  const [state, action, pending] = useActionState<VisitState, FormData>(recordVisitAction, {});
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="cohortId" value={cohortId} />
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block space-y-1.5">
          <span className="block text-sm font-medium">{t("visit.date")}</span>
          <DateField name="visitedOn" required className={inputClass} />
        </label>
        <label className="block space-y-1.5">
          <span className="block text-sm font-medium">{t("visit.monitor")}</span>
          <input name="monitorName" maxLength={200} className={inputClass} />
        </label>
      </div>
      <fieldset className="space-y-2">
        <legend className="mb-1 text-sm font-medium">{t("visit.ratings")}</legend>
        {MONITORING_AREAS.map((area) => (
          <RatingSelect key={area} name={`rating.${area}`} label={t(`visit.area.${area}`)} />
        ))}
        <RatingSelect name="overall" label={t("visit.overall")} />
      </fieldset>
      <label className="block space-y-1.5">
        <span className="block text-sm font-medium">{t("visit.recommendations")}</span>
        <textarea name="recommendations" rows={4} maxLength={8000} className={inputClass} />
      </label>
      <button
        type="submit"
        disabled={pending}
        className="rounded-md bg-[var(--brand-primary)] px-4 py-2 text-sm font-medium text-white disabled:opacity-60"
      >
        {pending ? t("common.saving") : t("visit.record")}
      </button>
      <Outcome state={state} />
    </form>
  );
}

/** Says what was done about a visit's recommendations. */
export function Respond({ cohortId, visitId }: { cohortId: string; visitId: string }) {
  const t = useT();
  const [state, action, pending] = useActionState<VisitState, FormData>(respondAction, {});
  return (
    <form action={action} className="mt-2 space-y-2">
      <input type="hidden" name="cohortId" value={cohortId} />
      <input type="hidden" name="visitId" value={visitId} />
      <label className="block space-y-1.5">
        <span className="block text-sm font-medium">{t("visit.response")}</span>
        <textarea name="response" rows={3} required maxLength={8000} className={inputClass} />
      </label>
      <button
        type="submit"
        disabled={pending}
        className="rounded-md border border-[var(--border)] px-3 py-2 text-sm font-medium disabled:opacity-60"
      >
        {pending ? t("common.saving") : t("visit.saveResponse")}
      </button>
      <Outcome state={state} />
    </form>
  );
}
