"use client";

import { useActionState } from "react";
import { Card } from "@/components/ui";
import { useT } from "@/components/i18n";
import { updateProviderDetailsAction, type ClockState } from "./actions";

type Details = {
  accreditationNumber: string | null;
  qualityAssurancePartner: string | null;
  wardCode: string | null;
  telephone: string | null;
  physicalAddress: { line1?: string; line2?: string; city?: string; province?: string; postalCode?: string } | null;
};

const field = "w-full rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm";

/**
 * The provider's statutory details (6 December 2026): the accreditation
 * number, quality partner, ward and address that statutory returns and the
 * LEISA carry. Before this they could be given only when the provider was
 * created on the platform, so a return held up for want of them had nowhere
 * to be put right.
 */
export function ProviderDetailsForm({ current }: { current: Details }) {
  const t = useT();
  const [state, action, saving] = useActionState<ClockState, FormData>(updateProviderDetailsAction, {});
  const address = current.physicalAddress ?? {};
  const line = (name: string, label: string, value: string | null | undefined, hint?: string) => (
    <label className="block space-y-1.5">
      <span className="block text-sm font-medium">{label}</span>
      <input name={name} defaultValue={value ?? ""} className={field} />
      {hint ? <span className="block text-xs text-[var(--muted)]">{hint}</span> : null}
    </label>
  );

  return (
    <Card title={t("providerDetails.title")} description={t("providerDetails.note")}>
      <form action={action} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          {line("accreditationNumber", t("providerDetails.accreditation"), current.accreditationNumber, t("providerDetails.accreditationHint"))}
          {line("qualityAssurancePartner", t("providerDetails.partner"), current.qualityAssurancePartner)}
          {line("wardCode", t("providerDetails.ward"), current.wardCode, t("providerDetails.wardHint"))}
          {line("telephone", t("providerDetails.telephone"), current.telephone, t("providerDetails.telephoneHint"))}
        </div>
        <fieldset className="space-y-3">
          <legend className="text-sm font-medium">{t("providerDetails.address")}</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            {line("line1", t("providerDetails.line1"), address.line1)}
            {line("line2", t("providerDetails.line2"), address.line2)}
            {line("city", t("providerDetails.city"), address.city)}
            {line("province", t("providerDetails.province"), address.province)}
            {line("postalCode", t("providerDetails.postalCode"), address.postalCode)}
          </div>
        </fieldset>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={saving}
            className="rounded-md px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
            style={{ background: "var(--brand-primary)" }}
          >
            {saving ? t("dateStyle.saving") : t("dateStyle.save")}
          </button>
          {state.notice ? <p className="text-sm text-[var(--success)]">{state.notice}</p> : null}
          {state.error ? <p role="alert" className="text-sm text-[var(--danger)]">{state.error}</p> : null}
        </div>
      </form>
    </Card>
  );
}
