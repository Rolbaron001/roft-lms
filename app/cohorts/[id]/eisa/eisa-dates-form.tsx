"use client";

import { useActionState } from "react";
import { DateField } from "@/components/date-field";
import { useT } from "@/components/i18n";
import { eisaDatesAction, type EisaDatesState } from "./actions";

const field =
  "rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none focus:border-[var(--brand-accent)] focus:ring-2 focus:ring-[var(--brand-accent)]/30";

/** The cohort's EISA dates and note (job sheet D99). A blank date clears it. */
export function EisaDatesForm({
  cohortId,
  registrationCloses,
  eisaDate,
  note,
  mockPassMark,
  assessmentCentreCode,
  preparation,
}: {
  cohortId: string;
  registrationCloses: string | null;
  eisaDate: string | null;
  note: string | null;
  mockPassMark: number;
  assessmentCentreCode: string | null;
  preparation: string | null;
}) {
  const t = useT();
  const [state, act, working] = useActionState<EisaDatesState, FormData>(eisaDatesAction, {});

  return (
    <form action={act} className="space-y-3">
      <input type="hidden" name="cohortId" value={cohortId} />
      <div className="grid gap-3 sm:grid-cols-4">
        <label className="block space-y-1.5">
          <span className="block text-sm font-medium">{t("cohortView.eisaRegistrationCloses")}</span>
          <DateField name="registrationCloses" defaultValue={registrationCloses ?? ""} className={`${field} w-full`} />
        </label>
        <label className="block space-y-1.5">
          <span className="block text-sm font-medium">{t("cohortView.eisaDate")}</span>
          <DateField name="eisaDate" defaultValue={eisaDate ?? ""} className={`${field} w-full`} />
        </label>
        <label className="block space-y-1.5">
          <span className="block text-sm font-medium">{t("cohortView.eisaNote")}</span>
          <input name="note" defaultValue={note ?? ""} className={`${field} w-full`} />
        </label>
        <label className="block space-y-1.5">
          <span className="block text-sm font-medium">{t("life.passMark")}</span>
          <input name="mockPassMark" type="number" min={1} max={100} step={1} defaultValue={mockPassMark} className={`${field} w-full`} />
        </label>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block space-y-1.5">
          <span className="block text-sm font-medium">{t("eisaLeisa.centre")}</span>
          <input name="assessmentCentreCode" defaultValue={assessmentCentreCode ?? ""} className={`${field} w-full`} />
          <span className="block text-xs text-[var(--muted)]">{t("eisaLeisa.centreHint")}</span>
        </label>
        <label className="block space-y-1.5">
          <span className="block text-sm font-medium">{t("eisaLeisa.preparation")}</span>
          {/* Keyed to the saved value: the form's reset after saving would otherwise show the old choice. */}
          <select key={preparation ?? "4"} name="preparation" defaultValue={preparation ?? "4"} className={`${field} w-full`}>
            <option value="4">{t("eisaLeisa.preparation4")}</option>
            <option value="5">{t("eisaLeisa.preparation5")}</option>
          </select>
          <span className="block text-xs text-[var(--muted)]">{t("eisaLeisa.preparationHint")}</span>
        </label>
      </div>
      <button type="submit" disabled={working} className="rounded-md border border-[var(--border)] px-3 py-2 text-sm disabled:opacity-60">
        {working ? t("cohortView.saving") : t("cohortView.save")}
      </button>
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
