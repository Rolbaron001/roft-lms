"use client";

import { useActionState, useState } from "react";
import {
  removeQualificationAction,
  restoreQualificationAction,
  retireQualificationAction,
  type RemoveState,
} from "./remove-actions";
import { useT } from "@/components/i18n";
import { Rich } from "@/components/rich-text";

/**
 * Removing a qualification, or being told why not.
 *
 * Roland, 20 September: "There must be functionality to delete a
 * qualification... it shouldn't be possible if learners have completed the
 * qualification or if cohorts have been run against the qualification, for
 * record purposes. But, in cases where the qualification has never been used,
 * it should be possible to delete it."
 *
 * Both halves are on the screen. Where something has happened, the reasons are
 * listed by name and there is no control at all - a disabled button invites
 * somebody to go and find out how to enable it, and this is not a permission
 * problem to be worked around. Where nothing has, what would go is counted
 * first, because "and everything under it" is not a quantity anybody can
 * weigh.
 */
export function RemoveQualification({
  qualificationId,
  title,
  holds,
  removes,
  programme = false,
  retired = false,
}: {
  qualificationId: string;
  /** Retired (D79): offers Restore and nothing else. */
  retired?: boolean;
  /** A skills programme: once removed, back to the skills programmes rather than the qualifications. */
  programme?: boolean;
  title: string;
  /** Why it may not be removed. Empty means it may. */
  holds: { what: string; count: number }[];
  /** What would go with it. */
  removes: { what: string; one?: string; count: number }[];
}) {
  const t = useT();
  const [state, action, working] = useActionState<RemoveState, FormData>(removeQualificationAction, {});
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [reason, setReason] = useState("");

  if (retired) return <RestoreForm qualificationId={qualificationId} />;

  /*
   * Closed, it is one button among the page's other actions at the top.
   * Roland, 17 November 2026: it sat at the foot of the "Add to it" view, and
   * "If I want to remove something, why would I look for the function under
   * Add to it". Opened, it shows what it always showed.
   */
  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="rounded-md border px-3 py-1.5 text-xs font-medium"
        style={{ borderColor: "var(--danger)", color: "var(--danger)" }}
      >
        {t("removeQual.start")}
      </button>
    );
  }

  if (holds.length > 0) {
    // No removal control at all: retiring is offered instead (D79).
    return (
      <section className="mt-2 max-w-2xl rounded-lg border border-[var(--border)] p-4">
        <p className="text-sm font-medium">{t("removeQual.cannot")}</p>
        <p className="mt-1 max-w-2xl text-sm text-[var(--muted)]">{t("removeQual.cannotWhy")}</p>
        <ul className="mt-2 space-y-0.5 text-sm">
          {holds.map((hold) => (
            <li key={hold.what}>
              <span className="font-medium tabular-nums">{hold.count}</span>{" "}
              <span className="text-[var(--muted)]">{hold.what}</span>
            </li>
          ))}
        </ul>
        <RetireForm qualificationId={qualificationId} onCancel={() => setOpen(false)} />
      </section>
    );
  }

  const listed = removes.map((row) => `${row.count} ${row.count === 1 && row.one ? row.one : row.what}`);
  const items =
    listed.length > 1
      ? `${listed.slice(0, -1).join(", ")}${t("removeQual.and")}${listed[listed.length - 1]}`
      : (listed[0] ?? "");

  return (
    <section
      className="mt-2 max-w-2xl rounded-lg border p-4"
      style={{ borderColor: "color-mix(in srgb, var(--danger) 35%, transparent)" }}
    >
      <p className="text-sm font-medium">{t("removeQual.title")}</p>
      <p className="mt-1 max-w-2xl text-sm text-[var(--muted)]">{t("removeQual.canWhy")}</p>

      {removes.length > 0 ? (
        <p className="mt-2 max-w-2xl text-sm text-[var(--muted)]">{t("removeQual.wouldTake", { items })}</p>
      ) : null}

      {state.error ? (
        <p role="alert" className="mt-2 text-sm text-[var(--danger)]">
          {state.error}
        </p>
      ) : null}

      <form action={action} className="mt-3 space-y-2">
          <input type="hidden" name="qualificationId" value={qualificationId} />
          <input type="hidden" name="title" value={title} />
          {programme ? <input type="hidden" name="programme" value="yes" /> : null}

          <label className="block max-w-xl text-sm">
            <span className="text-[var(--muted)]">{t("removeQual.reason")}</span>
            <textarea
              name="reason"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              rows={2}
              className="mt-1 block w-full rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm"
            />
          </label>

          <label className="block max-w-xl text-sm">
            <span className="text-[var(--muted)]">
              <Rich text={t("removeQual.typeTitle")} parts={{ title: <span className="font-medium">{title}</span> }} />
            </span>
            <input
              name="confirm"
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
              autoComplete="off"
              className="mt-1 block w-full rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm"
            />
          </label>

          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
              disabled={working || typed !== title || reason.trim().length < 10}
              className="rounded-md px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50"
              style={{ background: "var(--danger)" }}
            >
              {working ? t("removeQual.removing") : t("removeQual.remove")}
            </button>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                setTyped("");
              }}
              className="rounded-md border border-[var(--border)] px-3 py-1.5 text-sm"
            >
              {t("common.cancel")}
            </button>
          </div>
        </form>

      <div className="mt-4 border-t border-[var(--border)] pt-3">
        <RetireForm qualificationId={qualificationId} />
      </div>
    </section>
  );
}

/** Retiring: hidden from the lists, every record kept (D79). */
function RetireForm({ qualificationId, onCancel }: { qualificationId: string; onCancel?: () => void }) {
  const t = useT();
  const [state, action, working] = useActionState<RemoveState, FormData>(retireQualificationAction, {});
  const [reason, setReason] = useState("");
  return (
    <form action={action} className="mt-3 space-y-2">
      <input type="hidden" name="qualificationId" value={qualificationId} />
      <p className="text-sm font-medium">{t("removeQual.retireTitle")}</p>
      <label className="block max-w-xl text-sm">
        <span className="text-[var(--muted)]">{t("removeQual.retireReason")}</span>
        <textarea
          name="reason"
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          rows={2}
          className="mt-1 block w-full rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm"
        />
      </label>
      {state.error ? (
        <p role="alert" className="text-sm text-[var(--danger)]">
          {state.error}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <button
          type="submit"
          disabled={working || reason.trim().length < 10}
          className="rounded-md border border-[var(--border)] px-3 py-1.5 text-sm font-medium disabled:opacity-50"
        >
          {working ? t("removeQual.retiring") : t("removeQual.retire")}
        </button>
        {onCancel ? (
          <button type="button" onClick={onCancel} className="rounded-md border border-[var(--border)] px-3 py-1.5 text-sm">
            {t("common.cancel")}
          </button>
        ) : null}
      </div>
    </form>
  );
}

/** A retired qualification says so, and offers to put it back. */
function RestoreForm({ qualificationId }: { qualificationId: string }) {
  const t = useT();
  const [state, action, working] = useActionState<RemoveState, FormData>(restoreQualificationAction, {});
  return (
    <form action={action} className="flex flex-wrap items-center gap-3 text-sm">
      <input type="hidden" name="qualificationId" value={qualificationId} />
      <span className="text-[var(--muted)]">{t("removeQual.retired")}</span>
      <button type="submit" disabled={working} className="rounded-md border border-[var(--border)] px-3 py-1.5 text-xs font-medium">
        {working ? t("removeQual.restoring") : t("removeQual.restore")}
      </button>
      {state.error ? (
        <span role="alert" className="text-[var(--danger)]">
          {state.error}
        </span>
      ) : null}
    </form>
  );
}
