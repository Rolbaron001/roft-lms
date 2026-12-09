"use client";

import { useActionState } from "react";
import { useT } from "@/components/i18n";
import { removeSignatureAction, saveSignatureAction, type SignatureState } from "./actions";

const input = "w-full rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm";

export function SignatureForm({ has, designation }: { has: boolean; designation: string | null }) {
  const t = useT();
  const [state, action, saving] = useActionState<SignatureState, FormData>(saveSignatureAction, {});
  const [removed, removeAction, removing] = useActionState<SignatureState, FormData>(removeSignatureAction, {});

  return (
    <div className="space-y-4">
      <form action={action} className="space-y-4">
        <label className="block text-sm">
          <span className="font-medium">{has ? t("sign.replace") : t("sign.image")}</span>
          <input type="file" name="image" accept="image/png,image/jpeg" className="mt-1 block text-sm" />
          <span className="mt-1 block text-xs text-[var(--muted)]">{t("sign.imageHint")}</span>
        </label>
        <label className="block text-sm">
          <span className="font-medium">{t("sign.designation")}</span>
          <input name="designation" defaultValue={designation ?? ""} placeholder={t("sign.designationExample")} className={`${input} mt-1 max-w-sm`} />
        </label>
        {state.error ? <p role="alert" className="text-sm text-[var(--danger)]">{state.error}</p> : null}
        {state.notice ? <p className="text-sm" style={{ color: "var(--success)" }}>{state.notice}</p> : null}
        <button
          type="submit"
          disabled={saving}
          className="rounded-md bg-[var(--brand-primary)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
        >
          {t("sign.save")}
        </button>
      </form>
      {has ? (
        <form action={removeAction}>
          {removed.error ? <p role="alert" className="mb-2 text-sm text-[var(--danger)]">{removed.error}</p> : null}
          <button type="submit" disabled={removing} className="rounded-md border border-[var(--border)] px-3 py-1.5 text-sm">
            {t("sign.remove")}
          </button>
          <p className="mt-1 text-xs text-[var(--muted)]">{t("sign.removeHint")}</p>
        </form>
      ) : null}
    </div>
  );
}
