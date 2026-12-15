"use client";

import { useActionState } from "react";
import { useT } from "@/components/i18n";
import {
  confirmChecklistAction,
  finaliseAction,
  identifyAction,
  provideAction,
  readChecklistAction,
  removeFileAction,
  resendChecklistAction,
  retireChecklistAction,
  reviewAction,
  saveHeaderAction,
  startChecklistAction,
  updateChecklistItemAction,
  type ChecklistActionState,
} from "./actions";

/** The forms of the cohort's evidentiary checklist (D130). */

const input = "w-full rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm";
const button = "rounded-md px-4 py-2 text-sm font-semibold text-white disabled:opacity-60";
const quiet = "rounded-md border border-[var(--border)] px-3 py-1.5 text-sm hover:bg-[var(--border)]/40 disabled:opacity-60";

function Said({ state }: { state: ChecklistActionState }) {
  if (state.error) {
    return (
      <p role="alert" className="text-sm text-[var(--danger)]">
        {state.error}
      </p>
    );
  }
  return state.done ? (
    <p role="status" className="text-sm text-[var(--success,#2f7d4f)]">
      {state.done}
    </p>
  ) : null;
}

function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <label className="block space-y-1.5">
      <span className="block text-sm font-medium">{label}</span>
      {children}
      {hint ? <span className="block text-xs text-[var(--muted)]">{hint}</span> : null}
    </label>
  );
}

function YesNo({ name, label, value }: { name: string; label: string; value?: string }) {
  const t = useT();
  return (
    <Field label={label}>
      <select name={name} defaultValue={value ?? ""} className={input}>
        <option value="">{t("ckl.notSaid")}</option>
        <option value="yes">{t("ckl.yes")}</option>
        <option value="no">{t("ckl.no")}</option>
      </select>
    </Field>
  );
}

// ---------------------------------------------------------------- templates

export function ReadChecklistForm() {
  const t = useT();
  const [state, act, pending] = useActionState(readChecklistAction, {});
  return (
    <form action={act} className="grid gap-3 sm:grid-cols-2">
      <Field label={t("ckl.templates.file")}>
        <input type="file" name="file" required accept=".docx" className={input} />
      </Field>
      <Field label={t("ckl.templates.name")} hint={t("ckl.templates.nameHint")}>
        <input name="title" className={input} />
      </Field>
      <div className="flex items-center gap-3 sm:col-span-2">
        <button type="submit" disabled={pending} className={button} style={{ background: "var(--brand-primary)" }}>
          {pending ? t("ckl.reading") : t("ckl.templates.read")}
        </button>
        <Said state={state} />
      </div>
    </form>
  );
}

export function ItemForm({
  templateId,
  item,
  locked,
}: {
  templateId: string;
  item: { id: string; providedBy: string; due: string; perLearner: boolean; learnershipOnly: boolean };
  locked: boolean;
}) {
  const t = useT();
  const [state, act, pending] = useActionState(updateChecklistItemAction, {});
  return (
    <form action={act} className="flex flex-wrap items-center gap-2 text-sm">
      <input type="hidden" name="templateId" value={templateId} />
      <input type="hidden" name="itemId" value={item.id} />
      <select name="providedBy" defaultValue={item.providedBy} disabled={locked} aria-label={t("ckl.item.providedBy")} className="rounded-md border border-[var(--border)] px-2 py-1">
        <option value="contact">{t("ckl.providedBy.contact")}</option>
        <option value="provider">{t("ckl.providedBy.provider")}</option>
      </select>
      <select name="due" defaultValue={item.due} disabled={locked} aria-label={t("ckl.item.due")} className="rounded-md border border-[var(--border)] px-2 py-1">
        <option value="at_start">{t("ckl.due.at_start")}</option>
        <option value="during">{t("ckl.due.during")}</option>
        <option value="at_completion">{t("ckl.due.at_completion")}</option>
      </select>
      <label className="flex items-center gap-1">
        <input type="checkbox" name="perLearner" defaultChecked={item.perLearner} disabled={locked} />
        {t("ckl.item.perLearner")}
      </label>
      <label className="flex items-center gap-1">
        <input type="checkbox" name="learnershipOnly" defaultChecked={item.learnershipOnly} disabled={locked} />
        {t("ckl.item.learnershipOnly")}
      </label>
      {locked ? null : (
        <button type="submit" disabled={pending} className={quiet}>
          {t("ckl.save")}
        </button>
      )}
      <Said state={state} />
    </form>
  );
}

export function ConfirmTemplateForm({ templateId }: { templateId: string }) {
  const t = useT();
  const [state, act, pending] = useActionState(confirmChecklistAction, {});
  return (
    <form action={act} className="flex flex-wrap items-center gap-3">
      <input type="hidden" name="templateId" value={templateId} />
      <button type="submit" disabled={pending} className={button} style={{ background: "var(--brand-primary)" }}>
        {t("ckl.template.confirm")}
      </button>
      <Said state={state} />
    </form>
  );
}

export function RetireTemplateForm({ templateId }: { templateId: string }) {
  const t = useT();
  const [state, act, pending] = useActionState(retireChecklistAction, {});
  return (
    <form action={act} className="flex flex-wrap items-center gap-3">
      <input type="hidden" name="templateId" value={templateId} />
      <button type="submit" disabled={pending} className={quiet}>
        {t("ckl.template.retire")}
      </button>
      <Said state={state} />
    </form>
  );
}

// ------------------------------------------------------------ on a cohort

export function StartChecklistForm({ cohortId, templates }: { cohortId: string; templates: { id: string; title: string }[] }) {
  const t = useT();
  const [state, act, pending] = useActionState(startChecklistAction, {});
  return (
    <form action={act} className="grid gap-3 sm:grid-cols-2">
      <input type="hidden" name="cohortId" value={cohortId} />
      <Field label={t("ckl.cohort.template")}>
        <select name="templateId" className={input} defaultValue={templates[0]?.id}>
          {templates.map((one) => (
            <option key={one.id} value={one.id}>
              {one.title}
            </option>
          ))}
        </select>
      </Field>
      <Field label={t("ckl.cohort.email")}>
        <input type="email" name="email" required className={input} />
      </Field>
      <div className="sm:col-span-2">
        <Field label={t("ckl.cohort.message")}>
          <textarea name="message" rows={3} className={input} />
        </Field>
      </div>
      <div className="flex items-center gap-3 sm:col-span-2">
        <button type="submit" disabled={pending} className={button} style={{ background: "var(--brand-primary)" }}>
          {t("ckl.cohort.send")}
        </button>
        <Said state={state} />
      </div>
    </form>
  );
}

export function ResendForm({ cohortId, checklistId, canChangeEmail }: { cohortId: string; checklistId: string; canChangeEmail: boolean }) {
  const t = useT();
  const [state, act, pending] = useActionState(resendChecklistAction, {});
  return (
    <form action={act} className="flex flex-wrap items-end gap-3">
      <input type="hidden" name="cohortId" value={cohortId} />
      <input type="hidden" name="checklistId" value={checklistId} />
      {canChangeEmail ? (
        <Field label={t("ckl.cohort.newEmail")}>
          <input type="email" name="email" className={input} />
        </Field>
      ) : null}
      <button type="submit" disabled={pending} className={quiet}>
        {t("ckl.cohort.resend")}
      </button>
      <Said state={state} />
    </form>
  );
}

export type HeaderValues = {
  employerName?: string;
  employerAddress?: string;
  projectManaged?: string;
  funder?: string;
  industryFunded?: string;
  qpFunded?: string;
  learnership?: string;
  constituentQp?: string;
  comments?: string;
};

export function HeaderForm({ cohortId, checklistId, values, locked }: { cohortId?: string; checklistId: string; values: HeaderValues; locked: boolean }) {
  const t = useT();
  const [state, act, pending] = useActionState(saveHeaderAction, {});
  return (
    <form action={act} className="grid gap-3 sm:grid-cols-2">
      <input type="hidden" name="checklistId" value={checklistId} />
      {cohortId ? <input type="hidden" name="cohortId" value={cohortId} /> : null}
      <fieldset disabled={locked} className="contents">
        <Field label={t("ckl.header.employerName")}>
          <input name="employerName" defaultValue={values.employerName} className={input} />
        </Field>
        <Field label={t("ckl.header.employerAddress")}>
          <input name="employerAddress" defaultValue={values.employerAddress} className={input} />
        </Field>
        <YesNo name="learnership" label={t("ckl.header.learnership")} value={values.learnership} />
        <YesNo name="projectManaged" label={t("ckl.header.projectManaged")} value={values.projectManaged} />
        <Field label={t("ckl.header.funder")}>
          <input name="funder" defaultValue={values.funder} className={input} />
        </Field>
        <YesNo name="industryFunded" label={t("ckl.header.industryFunded")} value={values.industryFunded} />
        <YesNo name="qpFunded" label={t("ckl.header.qpFunded")} value={values.qpFunded} />
        <Field label={t("ckl.header.constituentQp")}>
          <input name="constituentQp" defaultValue={values.constituentQp} className={input} />
        </Field>
        <div className="sm:col-span-2">
          <Field label={t("ckl.header.comments")}>
            <textarea name="comments" rows={2} defaultValue={values.comments} className={input} />
          </Field>
        </div>
      </fieldset>
      {locked ? null : (
        <div className="flex items-center gap-3 sm:col-span-2">
          <button type="submit" disabled={pending} className={button} style={{ background: "var(--brand-primary)" }}>
            {t("ckl.save")}
          </button>
          <Said state={state} />
        </div>
      )}
    </form>
  );
}

export function ProvideForm({
  cohortId,
  checklistId,
  itemId,
  learnerId,
  comment,
}: {
  cohortId?: string;
  checklistId: string;
  itemId: string;
  learnerId: string | null;
  comment: string | null;
}) {
  const t = useT();
  const [state, act, pending] = useActionState(provideAction, {});
  return (
    <form action={act} className="mt-2 flex flex-wrap items-end gap-2">
      <input type="hidden" name="checklistId" value={checklistId} />
      <input type="hidden" name="itemId" value={itemId} />
      {learnerId ? <input type="hidden" name="learnerId" value={learnerId} /> : null}
      {cohortId ? <input type="hidden" name="cohortId" value={cohortId} /> : null}
      <input type="file" name="files" multiple aria-label={t("ckl.provide.files")} className="max-w-full text-sm" />
      <input name="comment" defaultValue={comment ?? ""} placeholder={t("ckl.provide.comment")} aria-label={t("ckl.provide.comment")} className="min-w-48 flex-1 rounded-md border border-[var(--border)] px-2 py-1.5 text-sm" />
      <button type="submit" disabled={pending} className={quiet}>
        {pending ? t("ckl.uploading") : t("ckl.provide")}
      </button>
      <Said state={state} />
    </form>
  );
}

export function RemoveFileForm({ cohortId, checklistId, fileId }: { cohortId?: string; checklistId: string; fileId: string }) {
  const t = useT();
  const [state, act, pending] = useActionState(removeFileAction, {});
  return (
    <form action={act} className="inline">
      <input type="hidden" name="checklistId" value={checklistId} />
      <input type="hidden" name="fileId" value={fileId} />
      {cohortId ? <input type="hidden" name="cohortId" value={cohortId} /> : null}
      <button type="submit" disabled={pending} className="text-xs text-[var(--muted)] hover:underline">
        {t("ckl.remove")}
      </button>
      {state.error ? <span className="ml-2 text-xs text-[var(--danger)]">{state.error}</span> : null}
    </form>
  );
}

export function ReviewForm({ cohortId, checklistId, itemId, learnerId, hasFiles }: { cohortId: string; checklistId: string; itemId: string; learnerId: string | null; hasFiles: boolean }) {
  const t = useT();
  const [state, act, pending] = useActionState(reviewAction, {});
  return (
    <form action={act} className="mt-2 flex flex-wrap items-center gap-2">
      <input type="hidden" name="cohortId" value={cohortId} />
      <input type="hidden" name="checklistId" value={checklistId} />
      <input type="hidden" name="itemId" value={itemId} />
      {learnerId ? <input type="hidden" name="learnerId" value={learnerId} /> : null}
      <input name="note" placeholder={t("ckl.review.note")} aria-label={t("ckl.review.note")} className="min-w-48 flex-1 rounded-md border border-[var(--border)] px-2 py-1.5 text-sm" />
      {hasFiles ? (
        <>
          <button type="submit" name="decision" value="accepted" disabled={pending} className={quiet}>
            {t("ckl.review.accept")}
          </button>
          <button type="submit" name="decision" value="returned" disabled={pending} className={quiet}>
            {t("ckl.review.return")}
          </button>
        </>
      ) : null}
      <button type="submit" name="decision" value="not_applicable" disabled={pending} className={quiet}>
        {t("ckl.review.notApplicable")}
      </button>
      <Said state={state} />
    </form>
  );
}

export function ReopenLineForm({ cohortId, checklistId, itemId, learnerId }: { cohortId: string; checklistId: string; itemId: string; learnerId: string | null }) {
  const t = useT();
  const [state, act, pending] = useActionState(reviewAction, {});
  return (
    <form action={act} className="inline">
      <input type="hidden" name="cohortId" value={cohortId} />
      <input type="hidden" name="checklistId" value={checklistId} />
      <input type="hidden" name="itemId" value={itemId} />
      <input type="hidden" name="decision" value="outstanding" />
      {learnerId ? <input type="hidden" name="learnerId" value={learnerId} /> : null}
      <button type="submit" disabled={pending} className="text-xs text-[var(--muted)] hover:underline">
        {t("ckl.review.reopen")}
      </button>
      {state.error ? <span className="ml-2 text-xs text-[var(--danger)]">{state.error}</span> : null}
    </form>
  );
}

export function FinaliseForm({ cohortId, checklistId, finalised }: { cohortId: string; checklistId: string; finalised: boolean }) {
  const t = useT();
  const [state, act, pending] = useActionState(finaliseAction, {});
  return (
    <form action={act} className="flex flex-wrap items-center gap-3">
      <input type="hidden" name="cohortId" value={cohortId} />
      <input type="hidden" name="checklistId" value={checklistId} />
      {finalised ? <input type="hidden" name="reopen" value="yes" /> : null}
      <button type="submit" disabled={pending} className={finalised ? quiet : button} style={finalised ? undefined : { background: "var(--brand-primary)" }}>
        {finalised ? t("ckl.reopen") : t("ckl.finalise")}
      </button>
      <Said state={state} />
    </form>
  );
}

// ------------------------------------------------------------ the link

export function IdentifyForm({
  token,
  email,
  hasPassword,
  values,
}: {
  token: string;
  email: string;
  hasPassword: boolean;
  values: { firstName: string; lastName: string; idNumber?: string; cellNumber?: string; designation?: string; companyName?: string; capacity?: string };
}) {
  const t = useT();
  const [state, act, pending] = useActionState(identifyAction, {});
  return (
    <form action={act} className="space-y-4">
      <input type="hidden" name="token" value={token} />
      <input type="hidden" name="hasPassword" value={hasPassword ? "yes" : "no"} />
      <input type="email" name="username" autoComplete="username" value={email} readOnly className={`${input} text-[var(--muted)]`} aria-label={t("ckl.start.email")} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t("ckl.start.firstName")}>
          <input name="firstName" required defaultValue={values.firstName} autoComplete="given-name" className={input} />
        </Field>
        <Field label={t("ckl.start.lastName")}>
          <input name="lastName" required defaultValue={values.lastName} autoComplete="family-name" className={input} />
        </Field>
        <Field label={t("ckl.start.idNumber")}>
          <input name="idNumber" required defaultValue={values.idNumber} className={input} />
        </Field>
        <Field label={t("ckl.start.cellNumber")}>
          <input name="cellNumber" required type="tel" defaultValue={values.cellNumber} autoComplete="tel" className={input} />
        </Field>
        <Field label={t("ckl.start.designation")}>
          <input name="designation" required defaultValue={values.designation} autoComplete="organization-title" className={input} />
        </Field>
        <Field label={t("ckl.start.companyName")}>
          <input name="companyName" required defaultValue={values.companyName} autoComplete="organization" className={input} />
        </Field>
      </div>
      <Field label={t("ckl.start.capacity")}>
        <select name="capacity" required defaultValue={values.capacity ?? ""} className={input}>
          <option value="" disabled>
            {t("ckl.start.choose")}
          </option>
          <option value="employer">{t("ckl.capacity.employer")}</option>
          <option value="project_manager">{t("ckl.capacity.project_manager")}</option>
        </select>
      </Field>
      {hasPassword ? (
        <Field label={t("ckl.start.yourPassword")}>
          <input type="password" name="password" required autoComplete="current-password" className={input} />
        </Field>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t("ckl.start.password")} hint={t("setPassword.rule")}>
            <input type="password" name="password" required minLength={12} maxLength={72} autoComplete="new-password" className={input} />
          </Field>
          <Field label={t("ckl.start.confirm")}>
            <input type="password" name="confirm" required minLength={12} maxLength={72} autoComplete="new-password" className={input} />
          </Field>
        </div>
      )}
      <Said state={state} />
      <button type="submit" disabled={pending} className={`${button} w-full`} style={{ background: "var(--brand-primary)" }}>
        {pending ? t("ckl.saving") : t("ckl.start.continue")}
      </button>
    </form>
  );
}
