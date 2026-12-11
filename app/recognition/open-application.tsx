"use client";
import { DateField } from "@/components/date-field";

import { useActionState } from "react";
import { openApplicationAction, type RecognitionState } from "./actions";
import { useT } from "@/components/i18n";

const inputClass =
  "rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 text-sm";

type Option = { id: string; label: string };

/**
 * Opening an RPL application.
 *
 * Deliberately small. The application is a container: it says who is applying
 * against which qualification and when, and everything of substance - the
 * advisory, the judgements, the moderation - attaches to it afterwards. Asking
 * for more here would be asking somebody to decide things they have not
 * assessed yet.
 */
export function OpenApplication({
  learners,
  qualifications,
}: {
  learners: Option[];
  qualifications: Option[];
}) {
  const t = useT();
  const [state, action, saving] = useActionState<RecognitionState, FormData>(
    openApplicationAction,
    {},
  );
  const kept = state.values ?? {};

  if (learners.length === 0 || qualifications.length === 0) {
    return <p className="text-sm text-[var(--muted)]">{t("rpl.needsBoth")}</p>;
  }

  return (
    <form key={state.attempt ?? 0} action={action} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="block text-sm">
          <span className="text-[var(--muted)]">{t("rpl.learner")}</span>
          <select
            name="learnerId"
            required
            defaultValue={kept.learnerId}
            className={`${inputClass} mt-1 block w-full`}
          >
            <option value="">{t("rpl.choose")}</option>
            {learners.map((row) => (
              <option key={row.id} value={row.id}>
                {row.label}
              </option>
            ))}
          </select>
        </label>

        <label className="block text-sm">
          <span className="text-[var(--muted)]">{t("rpl.qualification")}</span>
          <select
            name="qualificationId"
            required
            defaultValue={kept.qualificationId}
            className={`${inputClass} mt-1 block w-full`}
          >
            <option value="">{t("rpl.choose")}</option>
            {qualifications.map((row) => (
              <option key={row.id} value={row.id}>
                {row.label}
              </option>
            ))}
          </select>
        </label>

        <label className="block text-sm">
          <span className="text-[var(--muted)]">{t("rpl.appliedOn")}</span>
          <DateField
            name="appliedOn"
            required
            defaultValue={kept.appliedOn}
            className={`${inputClass} mt-1 block w-full`}
          />
        </label>

        <label className="block text-sm">
          <span className="text-[var(--muted)]">{t("rpl.assessedBy")}</span>
          <select
            name="assessedBy"
            defaultValue={kept.assessedBy ?? "provider"}
            className={`${inputClass} mt-1 block w-full`}
          >
            <option value="provider">{t("rpl.assessedByProvider")}</option>
            <option value="assessment_partner">{t("rpl.assessedByPartner")}</option>
          </select>
        </label>
      </div>

      {state.error ? <p className="text-sm text-[var(--danger)]">{state.error}</p> : null}
      {state.notice ? <p className="text-sm text-[var(--muted)]">{state.notice}</p> : null}

      <button
        type="submit"
        disabled={saving}
        className="rounded-md bg-[var(--brand-primary)] px-4 py-2 text-sm font-medium text-white disabled:opacity-60"
      >
        {saving ? t("rpl.opening") : t("rpl.openButton")}
      </button>
    </form>
  );
}
