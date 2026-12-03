"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { useT } from "@/components/i18n";
import {
  acceptFindingAction,
  buildQualificationAction,
  confirmCheckedAction,
  correctMarksAction,
  verifyQualificationAction,
  withdrawAcceptanceAction,
  type MarksState,
  type VerifyState,
} from "./actions";

/** Builds what the documents settle and is not built yet. Fills gaps only. */
export function BuildForm({
  qualificationId,
  again,
  files = [],
}: {
  qualificationId: string;
  again: boolean;
  files?: { id: string; filename: string; unit: string | null; filed: string }[];
}) {
  const t = useT();
  const [state, action, pending] = useActionState<VerifyState, FormData>(buildQualificationAction, {});
  const [asking, setAsking] = useState(false);

  /*
   * Building again first shows what it reads (D78, 2 December 2026). Roland:
   * "Build again" should ask for the folder or file to build from instead of
   * just building. The build reads the files already filed here; if one has
   * changed on the person's PC, they upload the folder again first.
   */
  if (again && !asking && !pending) {
    return (
      <div className="space-y-2">
        <button
          type="button"
          onClick={() => setAsking(true)}
          className="rounded-md border border-[var(--border)] px-4 py-2 text-sm font-medium"
        >
          {t("verify.buildAgain")}
        </button>
        {state.notice ? <p className="text-sm text-[var(--success)]">{state.notice}</p> : null}
        {state.error ? <p role="alert" className="text-sm text-[var(--danger)]">{state.error}</p> : null}
      </div>
    );
  }
  if (again && asking && !pending) {
    return (
      <form
        action={action}
        onSubmit={() => setAsking(false)}
        className="w-full max-w-3xl space-y-3 rounded-md border border-[var(--border)] p-4"
      >
        <input type="hidden" name="qualificationId" value={qualificationId} />
        <p className="text-sm font-medium">{t("verify.sourcesHeading", { count: files.length })}</p>
        <p className="text-sm text-[var(--muted)]">{t("verify.sourcesNote")}</p>
        {files.length > 0 ? (
          <div className="max-h-72 overflow-auto rounded-md border border-[var(--border)]">
            <table className="w-full text-left text-sm">
              <thead className="sticky top-0 bg-[var(--surface,white)] text-xs text-[var(--muted)]">
                <tr>
                  <th className="px-3 py-2 font-medium">{t("verify.sourceUnit")}</th>
                  <th className="px-3 py-2 font-medium">{t("verify.sourceFile")}</th>
                  <th className="px-3 py-2 font-medium">{t("verify.sourceFiled")}</th>
                </tr>
              </thead>
              <tbody>
                {files.map((file) => (
                  <tr key={file.id} className="border-t border-[var(--border)]">
                    <td className="px-3 py-1.5 whitespace-nowrap">{file.unit ?? t("verify.sourceWhole")}</td>
                    <td className="px-3 py-1.5 break-all">{file.filename}</td>
                    <td className="px-3 py-1.5 whitespace-nowrap">{file.filed}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" className="rounded-md bg-[var(--brand-primary)] px-4 py-2 text-sm font-medium text-white">
            {t("verify.buildFromThese")}
          </button>
          <Link
            href={`/qualifications/${qualificationId}?view=build`}
            className="rounded-md border border-[var(--border)] px-4 py-2 text-sm font-medium"
          >
            {t("verify.uploadAgain")}
          </Link>
          <button type="button" onClick={() => setAsking(false)} className="text-sm underline underline-offset-2">
            {t("verify.sourcesCancel")}
          </button>
        </div>
      </form>
    );
  }
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="qualificationId" value={qualificationId} />
      <button
        type="submit"
        disabled={pending}
        className={`rounded-md px-4 py-2 text-sm font-medium disabled:opacity-60 ${
          again ? "border border-[var(--border)]" : "bg-[var(--brand-primary)] text-white"
        }`}
      >
        {pending ? t("verify.building") : again ? t("verify.buildAgain") : t("verify.build")}
      </button>
      {pending ? <p className="text-xs text-[var(--muted)]">{t("verify.buildingNote")}</p> : null}
      {state.notice ? <p className="text-sm text-[var(--success)]">{state.notice}</p> : null}
      {state.error ? <p role="alert" className="text-sm text-[var(--danger)]">{state.error}</p> : null}
    </form>
  );
}

/**
 * Accepting a finding that holds the programme back, with the reason (D62).
 * Folded until asked for, so passing a problem is a deliberate act.
 */
export function AcceptForm({ qualificationId, findingKey }: { qualificationId: string; findingKey: string }) {
  const t = useT();
  const [state, action, pending] = useActionState<VerifyState, FormData>(acceptFindingAction, {});
  return (
    <details className="mt-1">
      <summary className="cursor-pointer text-xs text-[var(--muted)] underline underline-offset-2">{t("verify.acceptOpen")}</summary>
      <form action={action} className="mt-2 space-y-2">
        <input type="hidden" name="qualificationId" value={qualificationId} />
        <input type="hidden" name="findingKey" value={findingKey} />
        <label className="block text-xs">
          <span className="mb-1 block font-medium text-[var(--foreground)]">{t("verify.acceptReason")}</span>
          <textarea
            name="reason"
            required
            minLength={15}
            rows={2}
            className="w-full max-w-xl rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--foreground)]"
          />
          <span className="mt-1 block text-[var(--muted)]">{t("verify.acceptHint")}</span>
        </label>
        <button type="submit" disabled={pending} className="rounded-md border border-[var(--border)] px-3 py-1.5 text-xs font-medium text-[var(--foreground)] disabled:opacity-60">
          {t("verify.acceptButton")}
        </button>
        {state.error ? <p role="alert" className="text-xs text-[var(--danger)]">{state.error}</p> : null}
      </form>
    </details>
  );
}

/**
 * Correcting marks that do not add up, in the paper's own document (D68,
 * Roland, 1 December 2026). The person says which figure is right: the
 * questions (so the total changes) or the total (so the question marks are
 * corrected, shown here to edit, with their sum kept in view).
 */
export function MarksForm({
  qualificationId,
  paperId,
  section,
}: {
  qualificationId: string;
  paperId: string;
  section: { sectionIndex: number; title: string; stated: number; total: number; items: { number: string; points: number }[] };
}) {
  const t = useT();
  const [state, action, pending] = useActionState<MarksState, FormData>(correctMarksAction, {});
  const [which, setWhich] = useState<"total" | "items">("total");
  const [marks, setMarks] = useState(section.items.map((item) => String(item.points)));
  const sum = Math.round(marks.reduce((total, value) => total + (Number(value.replace(",", ".")) || 0), 0) * 100) / 100;

  return (
    <details className="mt-2 rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-[var(--foreground)]" open={Boolean(state.done || state.error)}>
      <summary className="cursor-pointer text-sm font-medium text-[var(--brand-primary)]">
        {t("marks.open", { title: section.title, stated: section.stated, total: section.total })}
      </summary>
      <form action={action} className="mt-3 space-y-3 text-sm">
        <input type="hidden" name="qualificationId" value={qualificationId} />
        <input type="hidden" name="paperId" value={paperId} />
        <input type="hidden" name="sectionIndex" value={section.sectionIndex} />
        <input type="hidden" name="total" value={section.total} />
        <p className="text-[var(--muted)]">{t("marks.intro")}</p>
        <label className="flex items-start gap-2">
          <input type="radio" name="which" value="total" checked={which === "total"} onChange={() => setWhich("total")} className="mt-1" />
          <span>{t("marks.useQuestions", { total: section.total, stated: section.stated })}</span>
        </label>
        <label className="flex items-start gap-2">
          <input type="radio" name="which" value="items" checked={which === "items"} onChange={() => setWhich("items")} className="mt-1" />
          <span>{t("marks.keepTotal", { stated: section.stated })}</span>
        </label>
        {which === "items" ? (
          <div className="ml-6 space-y-2">
            <div className="flex flex-wrap gap-3">
              {section.items.map((item, index) => (
                <label key={index} className="flex items-center gap-1.5">
                  <span className="text-[var(--muted)]">{t("marks.question", { number: item.number })}</span>
                  <input
                    name="item"
                    inputMode="decimal"
                    value={marks[index]}
                    onChange={(event) => setMarks(marks.map((value, i) => (i === index ? event.target.value : value)))}
                    className="w-16 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-right"
                  />
                </label>
              ))}
            </div>
            <p className={sum === section.stated ? "text-[var(--success)]" : "text-[var(--danger)]"}>{t("marks.sum", { sum, stated: section.stated })}</p>
          </div>
        ) : null}
        <label className="block">
          <span className="mb-1 block font-medium">{t("marks.reason")}</span>
          <input name="reason" className="w-full max-w-xl rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-2" />
        </label>
        <p className="text-xs text-[var(--muted)]">{t("marks.where")}</p>
        <button
          type="submit"
          disabled={pending || (which === "items" && sum !== section.stated)}
          className="rounded-md bg-[var(--brand-primary)] px-4 py-2 font-medium text-white disabled:opacity-50"
        >
          {pending ? t("marks.working") : t("marks.button")}
        </button>
        {state.error ? (
          <p role="alert" className="text-[var(--danger)]">
            {state.error}
          </p>
        ) : null}
        {state.done ? (
          <p className="text-[var(--success)]">
            {state.done}{" "}
            {state.downloadHref ? (
              <a href={state.downloadHref} className="font-medium underline underline-offset-2">
                {t("marks.download")}
              </a>
            ) : null}
          </p>
        ) : null}
      </form>
    </details>
  );
}

/** Withdrawing an acceptance: the finding holds the programme back again. */
export function WithdrawForm({ qualificationId, findingKey }: { qualificationId: string; findingKey: string }) {
  const t = useT();
  const [, action, pending] = useActionState<VerifyState, FormData>(withdrawAcceptanceAction, {});
  return (
    <form action={action} className="inline">
      <input type="hidden" name="qualificationId" value={qualificationId} />
      <input type="hidden" name="findingKey" value={findingKey} />
      <button type="submit" disabled={pending} className="text-xs underline underline-offset-2 disabled:opacity-60">
        {t("verify.withdraw")}
      </button>
    </form>
  );
}

/**
 * Two acts, in order (Roland, 3 December 2026): "I have checked it", then
 * "Make it live". Each is its own step in the guide, so the mascot moves from
 * one to the next instead of stopping at a page that asks only to check.
 */
export function VerifyForm({ qualificationId, ready, checked }: { qualificationId: string; ready: boolean; checked: boolean }) {
  const t = useT();
  const [state, action, pending] = useActionState<VerifyState, FormData>(verifyQualificationAction, {});
  const [checkState, check, checking] = useActionState<VerifyState, FormData>(confirmCheckedAction, {});
  if (!checked) {
    return (
      <form id="check" action={check} className="space-y-2">
        <input type="hidden" name="qualificationId" value={qualificationId} />
        <button
          type="submit"
          disabled={checking || !ready}
          className="rounded-md bg-[var(--brand-primary)] px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
        >
          {checking ? t("verify.checking") : t("verify.checkedButton")}
        </button>
        {!ready ? <p className="text-xs text-[var(--muted)]">{t("verify.notReady")}</p> : null}
        {checkState.error ? <p role="alert" className="text-sm text-[var(--danger)]">{checkState.error}</p> : null}
      </form>
    );
  }
  return (
    <form id="make-live" action={action} className="space-y-2">
      <input type="hidden" name="qualificationId" value={qualificationId} />
      <button
        type="submit"
        disabled={pending || !ready}
        className="rounded-md bg-[var(--brand-primary)] px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
      >
        {pending ? t("verify.publishing") : t("verify.publish")}
      </button>
      {!ready ? <p className="text-xs text-[var(--muted)]">{t("verify.notReady")}</p> : null}
      {state.notice ? <p className="text-sm text-[var(--success)]">{state.notice}</p> : null}
      {state.error ? (
        <div role="alert" className="text-sm text-[var(--danger)]">
          <p>{state.error}</p>
          {state.problems?.length ? (
            <ul className="mt-1 list-disc pl-5">
              {state.problems.map((problem, index) => (
                <li key={index}>{problem}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </form>
  );
}
