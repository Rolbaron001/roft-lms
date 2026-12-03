"use client";

import Link from "next/link";
import { useActionState } from "react";
import { useT } from "@/components/i18n";
import { setPasswordAction, type SetPasswordState } from "./actions";

/** Choosing your password from the link in your welcome (job sheet D91). */
export function SetPasswordForm({ token, email }: { token: string; email: string | null }) {
  const t = useT();
  const [state, action, pending] = useActionState<SetPasswordState, FormData>(setPasswordAction, {});
  const field = "mt-1 block w-full rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm";

  if (state.done) {
    return (
      <div className="space-y-4">
        <p className="text-sm">{t("setPassword.done")}</p>
        <Link href="/login" className="block w-full rounded-md px-4 py-2.5 text-center text-sm font-semibold text-white" style={{ background: "var(--brand-primary)" }}>
          {t("setPassword.signIn")}
        </Link>
      </div>
    );
  }

  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="token" value={token} />
      {email ? (
        // Lets a password manager store the password against the right address.
        <input type="email" name="username" autoComplete="username" value={email} readOnly className={`${field} text-[var(--muted)]`} aria-label={t("setPassword.email")} />
      ) : null}
      <label className="block text-sm">
        <span className="font-medium">{t("setPassword.password")}</span>
        <input type="password" name="password" required minLength={12} maxLength={72} autoComplete="new-password" className={field} />
        <span className="mt-1 block text-xs text-[var(--muted)]">{t("setPassword.rule")}</span>
      </label>
      <label className="block text-sm">
        <span className="font-medium">{t("setPassword.confirm")}</span>
        <input type="password" name="confirm" required minLength={12} maxLength={72} autoComplete="new-password" className={field} />
      </label>
      {state.error ? (
        <p role="alert" className="text-sm text-[var(--danger)]">
          {state.error}
        </p>
      ) : null}
      <button type="submit" disabled={pending} className="w-full rounded-md px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60" style={{ background: "var(--brand-primary)" }}>
        {pending ? t("setPassword.saving") : t("setPassword.save")}
      </button>
    </form>
  );
}
