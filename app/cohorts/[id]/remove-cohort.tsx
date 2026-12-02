"use client";

import { useActionState, useState } from "react";
import { cancelCohortAction, deleteCohortAction, restoreCohortAction, type CohortRemoveState } from "./remove-actions";
import { useT } from "@/components/i18n";
import { Rich } from "@/components/rich-text";

const FIELD = "mt-1 block w-full rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm";

/**
 * Deleting a cohort, or cancelling it (Roland, 2 December 2026: "If a mistake
 * is made in planning, there must be a way to rectify it, sometimes it might
 * just be better to delete what was done and start over").
 *
 * The same shape as removing a programme (D79): closed, one button at the top
 * of the cohort; opened, either what would go with it and a typed
 * confirmation, or why it cannot be deleted with Cancel offered instead.
 */
export function RemoveCohort({
  cohortId,
  name,
  holds,
  removes,
  cancelled,
}: {
  cohortId: string;
  name: string;
  holds: { what: string; count: number }[];
  removes: { what: string; one: string; count: number }[];
  cancelled: boolean;
}) {
  const t = useT();
  const [state, action, working] = useActionState<CohortRemoveState, FormData>(deleteCohortAction, {});
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [reason, setReason] = useState("");

  if (cancelled) return <RestoreForm cohortId={cohortId} />;

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="rounded-md border px-3 py-1.5 text-xs font-medium"
        style={{ borderColor: "var(--danger)", color: "var(--danger)" }}
      >
        {t("removeCohort.start")}
      </button>
    );
  }

  if (holds.length > 0) {
    return (
      <section className="mt-2 max-w-2xl rounded-lg border border-[var(--border)] p-4">
        <p className="text-sm font-medium">{t("removeCohort.cannot")}</p>
        <p className="mt-1 text-sm text-[var(--muted)]">{t("removeCohort.cannotWhy")}</p>
        <ul className="mt-2 space-y-0.5 text-sm">
          {holds.map((hold) => (
            <li key={hold.what}>
              <span className="font-medium tabular-nums">{hold.count}</span> <span className="text-[var(--muted)]">{hold.what}</span>
            </li>
          ))}
        </ul>
        <CancelForm cohortId={cohortId} onClose={() => setOpen(false)} />
      </section>
    );
  }

  const listed = removes.map((row) => `${row.count} ${row.count === 1 ? row.one : row.what}`);
  const items = listed.length > 1 ? `${listed.slice(0, -1).join(", ")}${t("removeQual.and")}${listed[listed.length - 1]}` : (listed[0] ?? "");

  return (
    <section className="mt-2 max-w-2xl rounded-lg border p-4" style={{ borderColor: "color-mix(in srgb, var(--danger) 35%, transparent)" }}>
      <p className="text-sm font-medium">{t("removeCohort.title")}</p>
      <p className="mt-1 text-sm text-[var(--muted)]">{t("removeCohort.canWhy")}</p>
      {removes.length > 0 ? <p className="mt-2 text-sm text-[var(--muted)]">{t("removeCohort.wouldTake", { items })}</p> : null}
      {state.error ? (
        <p role="alert" className="mt-2 text-sm text-[var(--danger)]">
          {state.error}
        </p>
      ) : null}
      <form action={action} className="mt-3 space-y-2">
        <input type="hidden" name="cohortId" value={cohortId} />
        <input type="hidden" name="name" value={name} />
        <label className="block max-w-xl text-sm">
          <span className="text-[var(--muted)]">{t("removeCohort.reason")}</span>
          <textarea name="reason" value={reason} onChange={(event) => setReason(event.target.value)} rows={2} className={FIELD} />
        </label>
        <label className="block max-w-xl text-sm">
          <span className="text-[var(--muted)]">
            <Rich text={t("removeCohort.typeName")} parts={{ name: <span className="font-medium">{name}</span> }} />
          </span>
          <input name="confirm" value={typed} onChange={(event) => setTyped(event.target.value)} autoComplete="off" className={FIELD} />
        </label>
        <div className="flex flex-wrap gap-2">
          <button
            type="submit"
            disabled={working || typed.trim() !== name.trim() || reason.trim().length < 10}
            className="rounded-md px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50"
            style={{ background: "var(--danger)" }}
          >
            {working ? t("removeCohort.deleting") : t("removeCohort.delete")}
          </button>
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              setTyped("");
            }}
            className="rounded-md border border-[var(--border)] px-3 py-1.5 text-sm"
          >
            {t("removeCohort.close")}
          </button>
        </div>
      </form>
      <div className="mt-4 border-t border-[var(--border)] pt-3">
        <CancelForm cohortId={cohortId} />
      </div>
    </section>
  );
}

/** Cancelling: the cohort stops; every record is kept. */
function CancelForm({ cohortId, onClose }: { cohortId: string; onClose?: () => void }) {
  const t = useT();
  const [state, action, working] = useActionState<CohortRemoveState, FormData>(cancelCohortAction, {});
  const [reason, setReason] = useState("");
  return (
    <form action={action} className="mt-3 space-y-2">
      <input type="hidden" name="cohortId" value={cohortId} />
      <p className="text-sm font-medium">{t("removeCohort.cancelTitle")}</p>
      <label className="block max-w-xl text-sm">
        <span className="text-[var(--muted)]">{t("removeCohort.cancelReason")}</span>
        <textarea name="reason" value={reason} onChange={(event) => setReason(event.target.value)} rows={2} className={FIELD} />
      </label>
      {state.error ? (
        <p role="alert" className="text-sm text-[var(--danger)]">
          {state.error}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={working || reason.trim().length < 10} className="rounded-md border border-[var(--border)] px-3 py-1.5 text-sm font-medium disabled:opacity-50">
          {working ? t("removeCohort.cancelling") : t("removeCohort.cancel")}
        </button>
        {onClose ? (
          <button type="button" onClick={onClose} className="rounded-md border border-[var(--border)] px-3 py-1.5 text-sm">
            {t("removeCohort.close")}
          </button>
        ) : null}
      </div>
    </form>
  );
}

/** A cancelled cohort says so, and offers to put it back. */
function RestoreForm({ cohortId }: { cohortId: string }) {
  const t = useT();
  const [state, action, working] = useActionState<CohortRemoveState, FormData>(restoreCohortAction, {});
  return (
    <form action={action} className="flex flex-wrap items-center gap-3 text-sm">
      <input type="hidden" name="cohortId" value={cohortId} />
      <span className="text-[var(--muted)]">{t("removeCohort.cancelled")}</span>
      <button type="submit" disabled={working} className="rounded-md border border-[var(--border)] px-3 py-1.5 text-xs font-medium">
        {working ? t("removeCohort.restoring") : t("removeCohort.restore")}
      </button>
      {state.error ? (
        <span role="alert" className="text-[var(--danger)]">
          {state.error}
        </span>
      ) : null}
    </form>
  );
}
