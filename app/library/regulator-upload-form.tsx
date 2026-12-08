"use client";

import { useActionState } from "react";
import { useT } from "@/components/i18n";
import { REGULATOR_KINDS } from "@/lib/regulator-catalogue";
import { addRegulatorDocumentsAction, type RegulatorActionState } from "./regulator-actions";

const inputClass = "rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 text-sm";

/**
 * The platform owner's upload. Several files at once: each known file is
 * described from the catalogue, and anything unknown is listed afterwards so
 * its title and kind can be checked. Replacing an edition takes one file.
 */
export function RegulatorUploadForm({ current }: { current: { id: string; title: string }[] }) {
  const t = useT();
  const [state, action, saving] = useActionState<RegulatorActionState, FormData>(addRegulatorDocumentsAction, {});

  return (
    <form action={action} className="space-y-3">
      <input type="file" name="files" multiple required className="block text-sm" />
      <div className="flex flex-wrap gap-2">
        <select name="kind" defaultValue="" className={inputClass} aria-label={t("regulator.kindLabel")}>
          <option value="">{t("regulator.kindFromCatalogue")}</option>
          {REGULATOR_KINDS.map((kind) => (
            <option key={kind} value={kind}>
              {t(`regulator.kind.${kind}`)}
            </option>
          ))}
        </select>
        <input name="title" placeholder={t("regulator.titleHint")} className={inputClass} />
        <select name="supersedesId" defaultValue="" className={inputClass} aria-label={t("regulator.replacesLabel")}>
          <option value="">{t("regulator.replacesNothing")}</option>
          {current.map((row) => (
            <option key={row.id} value={row.id}>
              {t("regulator.replaces", { title: row.title })}
            </option>
          ))}
        </select>
      </div>
      <p className="text-xs text-[var(--muted)]">{t("regulator.uploadNote")}</p>
      <button
        type="submit"
        disabled={saving}
        className="rounded-md bg-[var(--brand-primary)] px-4 py-2 text-sm font-medium text-white disabled:opacity-60"
      >
        {saving ? t("regulator.adding") : t("regulator.add")}
      </button>
      {state.error ? <p className="text-sm text-[var(--danger)]">{state.error}</p> : null}
      {state.notice ? <p className="text-sm">{state.notice}</p> : null}
      {state.unknown && state.unknown.length > 0 ? (
        <div className="text-sm">
          <p className="text-[var(--muted)]">{t("regulator.unknown")}</p>
          <ul className="ml-4 list-disc">
            {state.unknown.map((title) => (
              <li key={title}>{title}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </form>
  );
}
