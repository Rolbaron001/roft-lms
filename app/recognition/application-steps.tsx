"use client";

import { useActionState, type ReactNode } from "react";
import { DateField } from "@/components/date-field";
import { useT } from "@/components/i18n";
import {
  decideAppealAction,
  lodgeAppealAction,
  recordAdvisoryAction,
  recordDiagnosticAction,
  recordJudgementAction,
  type RecognitionState,
} from "./actions";

const inputClass = "rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 text-sm";

/**
 * The steps of one RPL application, each offered when it is next (job sheet
 * D128): the diagnostic assessment, the advisory session, a judgement per
 * module, then any appeal. The library refuses a step out of order; these
 * forms only offer the one that is due.
 */
function StepForm({
  action,
  applicationId,
  button,
  children,
}: {
  action: (previous: RecognitionState, formData: FormData) => Promise<RecognitionState>;
  applicationId: string;
  button: string;
  children: ReactNode;
}) {
  const t = useT();
  const [state, act, saving] = useActionState<RecognitionState, FormData>(action, {});
  return (
    <form action={act} className="mt-2 space-y-2">
      <input type="hidden" name="applicationId" value={applicationId} />
      {children}
      <button
        type="submit"
        disabled={saving}
        className="rounded-md bg-[var(--brand-primary)] px-4 py-2 text-sm font-medium text-white disabled:opacity-60"
      >
        {saving ? t("assessing.recording") : button}
      </button>
      {state.error ? <p className="text-sm text-[var(--danger)]">{state.error}</p> : null}
      {state.notice ? <p className="text-sm text-[var(--success)]">{state.notice}</p> : null}
    </form>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block text-sm">
      <span className="text-[var(--muted)]">{label}</span>
      <span className="mt-1 block">{children}</span>
    </label>
  );
}

export function DiagnosticStep({ applicationId }: { applicationId: string }) {
  const t = useT();
  return (
    <StepForm action={recordDiagnosticAction} applicationId={applicationId} button={t("rpl.recordDiagnostic")}>
      <Field label={t("rpl.diagnosticOn")}>
        <DateField name="on" required className={inputClass} />
      </Field>
      <fieldset className="flex flex-wrap gap-4 text-sm">
        <label className="flex items-center gap-2">
          <input type="radio" name="approved" value="yes" defaultChecked />
          {t("rpl.diagnosticApproved")}
        </label>
        <label className="flex items-center gap-2">
          <input type="radio" name="approved" value="no" />
          {t("rpl.diagnosticNotApproved")}
        </label>
      </fieldset>
      <Field label={t("rpl.diagnosticNote")}>
        <textarea name="note" required rows={2} className={`${inputClass} w-full`} />
      </Field>
    </StepForm>
  );
}

export function AdvisoryStep({ applicationId }: { applicationId: string }) {
  const t = useT();
  return (
    <StepForm action={recordAdvisoryAction} applicationId={applicationId} button={t("rpl.recordAdvisory")}>
      <Field label={t("rpl.advisedOn")}>
        <DateField name="advisedOn" required className={inputClass} />
      </Field>
      <Field label={t("rpl.adviceGiven")}>
        <textarea name="adviceGiven" required rows={3} className={`${inputClass} w-full`} />
      </Field>
    </StepForm>
  );
}

export function JudgementStep({
  applicationId,
  modules,
}: {
  applicationId: string;
  modules: { id: string; code: string | null; title: string }[];
}) {
  const t = useT();
  return (
    <StepForm action={recordJudgementAction} applicationId={applicationId} button={t("rpl.recordJudgement")}>
      <Field label={t("rpl.judgeModule")}>
        <select name="curriculumModuleId" required className={`${inputClass} w-full`}>
          {modules.map((one) => (
            <option key={one.id} value={one.id}>
              {[one.code, one.title].filter(Boolean).join(" ")}
            </option>
          ))}
        </select>
      </Field>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="competent" />
        {t("rpl.judgedCompetent")}
      </label>
      <Field label={t("rpl.rationale")}>
        <textarea name="rationale" required rows={3} className={`${inputClass} w-full`} />
      </Field>
      <Field label={t("rpl.judgedOn")}>
        <DateField name="judgedOn" required className={inputClass} />
      </Field>
    </StepForm>
  );
}

export function LodgeAppealStep({ applicationId }: { applicationId: string }) {
  const t = useT();
  return (
    <StepForm action={lodgeAppealAction} applicationId={applicationId} button={t("rpl.lodgeAppeal")}>
      <Field label={t("rpl.appealLodgedOn")}>
        <DateField name="lodgedOn" required className={inputClass} />
      </Field>
      <Field label={t("rpl.appealGrounds")}>
        <textarea name="grounds" required rows={2} className={`${inputClass} w-full`} />
      </Field>
    </StepForm>
  );
}

export function DecideAppealStep({ applicationId }: { applicationId: string }) {
  const t = useT();
  return (
    <StepForm action={decideAppealAction} applicationId={applicationId} button={t("rpl.decideAppeal")}>
      <fieldset className="flex flex-wrap gap-4 text-sm">
        <label className="flex items-center gap-2">
          <input type="radio" name="upheld" value="yes" />
          {t("rpl.appealUpheld")}
        </label>
        <label className="flex items-center gap-2">
          <input type="radio" name="upheld" value="no" defaultChecked />
          {t("rpl.appealDismissed")}
        </label>
      </fieldset>
      <Field label={t("rpl.appealDecision")}>
        <textarea name="decision" required rows={2} className={`${inputClass} w-full`} />
      </Field>
      <Field label={t("rpl.appealDecidedOn")}>
        <DateField name="decidedOn" required className={inputClass} />
      </Field>
    </StepForm>
  );
}
