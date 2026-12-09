"use client";

import Link from "next/link";
import { useActionState } from "react";
import { useT } from "@/components/i18n";
import { releaseStatementAction, type ReleaseState } from "./actions";

/**
 * The check and the signature before a statement is released (D108). Shown
 * only while it awaits release, to whoever may issue statements.
 */
export function ReleaseStatement({
  statementId,
  learnerName,
  nationalId,
}: {
  statementId: string;
  learnerName: string;
  nationalId: string | null;
}) {
  const t = useT();
  const [state, action, releasing] = useActionState<ReleaseState, FormData>(releaseStatementAction, {});

  return (
    <form action={action} className="w-full rounded-lg border-2 border-amber-600 bg-amber-50 p-4 text-sm print:hidden">
      <input type="hidden" name="statementId" value={statementId} />
      <p className="font-semibold">{t("sor.pendingTitle")}</p>
      <p className="mt-1">{t("sor.pendingIntro")}</p>
      <p className="mt-2">
        {t("sor.pendingCheck", { name: learnerName, id: nationalId ?? t("sor.noId") })}
      </p>
      <label className="mt-3 flex items-start gap-2">
        <input type="checkbox" name="checked" className="mt-1" />
        <span>{t("sor.checkedBox")}</span>
      </label>
      {state.error ? (
        <p role="alert" className="mt-2 text-[var(--danger)]">
          {state.error}{" "}
          {state.noSignature ? (
            <Link href="/account/signature" className="font-medium underline">
              {t("sor.addSignature")} →
            </Link>
          ) : null}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={releasing}
        className="mt-3 rounded-md bg-[var(--brand-primary)] px-4 py-2 font-semibold text-white disabled:opacity-60"
      >
        {t("sor.release")}
      </button>
    </form>
  );
}
