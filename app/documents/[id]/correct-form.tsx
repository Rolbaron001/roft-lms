"use client";

import Link from "next/link";
import { useActionState } from "react";
import { useT } from "@/components/i18n";
import { correctDocumentAction, type CorrectState } from "./actions";

/**
 * Uploading a corrected version of this document in its place (D67, 1
 * December 2026), so one correction does not mean reloading the programme.
 */
export function CorrectDocumentForm({ documentId }: { documentId: string }) {
  const t = useT();
  const [state, action, pending] = useActionState<CorrectState, FormData>(correctDocumentAction, {});
  return (
    <details className="mt-6 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-3" open={Boolean(state.done || state.error)}>
      <summary className="cursor-pointer text-sm font-medium text-[var(--brand-primary)]">{t("docCorrect.open")}</summary>
      <form action={action} className="mt-3 grid max-w-xl gap-3">
        <input type="hidden" name="documentId" value={documentId} />
        <p className="text-sm text-[var(--muted)]">{t("docCorrect.intro")}</p>
        <input name="file" type="file" required className="block w-full text-sm" />
        <div>
          <button type="submit" disabled={pending} className="rounded-md bg-[var(--brand-primary)] px-4 py-2 text-sm font-medium text-white disabled:opacity-60">
            {pending ? t("docCorrect.uploading") : t("docCorrect.button")}
          </button>
          {state.error ? (
            <p role="alert" className="mt-2 text-sm text-[var(--danger)]">
              {state.error}
            </p>
          ) : null}
          {state.done ? (
            <p className="mt-2 text-sm text-[var(--success)]">
              {state.done}{" "}
              {state.buildHref ? (
                <Link href={state.buildHref} className="font-medium underline underline-offset-2">
                  {t("docCorrect.goBuild")}
                </Link>
              ) : null}
            </p>
          ) : null}
        </div>
      </form>
    </details>
  );
}
