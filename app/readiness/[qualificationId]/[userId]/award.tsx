"use client";
import { DateField } from "@/components/date-field";

import { useActionState, useState } from "react";
import { handoverAction, recordAwardAction, removeAwardAction, type AwardState } from "./actions";
import { useDay, useT } from "@/components/i18n";

const inputClass =
  "w-full rounded-md border border-[var(--border)] bg-white px-3 py-2 text-sm outline-none focus:border-[var(--brand-accent)] focus:ring-2 focus:ring-[var(--brand-accent)]/30";

type Award = {
  id: string;
  certificateNumber: string;
  awardedOn: string;
  awardedBy: string;
  note: string | null;
  handedOverOn: string | null;
  handedOverBy: string | null;
  handedOverByLast: string | null;
};

/** When the certificate reached the learner, or the form to say so (D126). */
function Handover({ award, qualificationId, userId, canManage }: { award: Award; qualificationId: string; userId: string; canManage: boolean }) {
  const t = useT();
  const { day } = useDay();
  const [state, action, pending] = useActionState<AwardState, FormData>(handoverAction, {});

  if (award.handedOverOn) {
    const by = [award.handedOverBy, award.handedOverByLast].filter(Boolean).join(" ");
    return (
      <p>
        {by
          ? t("award.handedOverBy", { date: day(award.handedOverOn), by })
          : t("award.handedOver", { date: day(award.handedOverOn) })}
      </p>
    );
  }
  if (!canManage) return <p className="text-[var(--muted)]">{t("award.notHandedOver")}</p>;
  return (
    <form action={action} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="awardId" value={award.id} />
      <input type="hidden" name="qualificationId" value={qualificationId} />
      <input type="hidden" name="userId" value={userId} />
      <label className="block space-y-1.5">
        <span className="block text-sm font-medium">{t("award.handoverDate")}</span>
        <DateField name="on" required className={inputClass} />
      </label>
      <button
        type="submit"
        disabled={pending}
        className="rounded-md border border-[var(--border)] px-3 py-2 text-sm font-medium disabled:opacity-60"
      >
        {pending ? t("assessing.recording") : t("award.recordHandover")}
      </button>
      <div className="w-full">
        <Problem state={state} />
      </div>
    </form>
  );
}

function Problem({ state }: { state: AwardState }) {
  return state.error ? (
    <p
      role="alert"
      className="rounded-md border border-[var(--danger)]/30 bg-[var(--danger)]/5 px-3 py-2 text-sm text-[var(--danger)]"
    >
      {state.error}
    </p>
  ) : null;
}

function Held({
  award,
  qualificationId,
  userId,
  canManage,
}: {
  award: Award;
  qualificationId: string;
  userId: string;
  canManage: boolean;
}) {
  const t = useT();
  const { day } = useDay();
  const [removing, setRemoving] = useState(false);
  const [state, action, pending] = useActionState<AwardState, FormData>(removeAwardAction, {});

  return (
    <div className="space-y-2 text-sm">
      <p>
        {t("award.held", {
          number: award.certificateNumber,
          by: award.awardedBy,
          date: day(award.awardedOn),
        })}
      </p>
      {award.note ? <p className="text-[var(--muted)]">{award.note}</p> : null}
      <Handover award={award} qualificationId={qualificationId} userId={userId} canManage={canManage} />
      {canManage && !removing ? (
        <button
          type="button"
          onClick={() => setRemoving(true)}
          className="text-xs font-medium text-[var(--brand-accent)] hover:underline"
        >
          {t("award.wrong")}
        </button>
      ) : null}
      {removing ? (
        <form action={action} className="space-y-2">
          <input type="hidden" name="awardId" value={award.id} />
          <input type="hidden" name="qualificationId" value={qualificationId} />
          <input type="hidden" name="userId" value={userId} />
          <input
            name="reason"
            required
            minLength={3}
            placeholder={t("award.why")}
            aria-label={t("award.why")}
            className={inputClass}
          />
          <Problem state={state} />
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={pending}
              className="rounded-md border border-[var(--danger)]/40 px-3 py-1.5 text-sm text-[var(--danger)] disabled:opacity-60"
            >
              {pending ? t("award.removing") : t("award.remove")}
            </button>
            <button
              type="button"
              onClick={() => setRemoving(false)}
              className="rounded-md border border-[var(--border)] px-3 py-1.5 text-sm"
            >
              {t("award.keep")}
            </button>
          </div>
        </form>
      ) : null}
    </div>
  );
}

/**
 * The qualification certificate: shown once recorded, and recorded here by
 * staff who manage enrolments when it arrives from the awarding body.
 */
export function QualificationAward({
  qualificationId,
  userId,
  award,
  canManage,
}: {
  qualificationId: string;
  userId: string;
  award: Award | null;
  canManage: boolean;
}) {
  const t = useT();
  const [state, action, pending] = useActionState<AwardState, FormData>(recordAwardAction, {});

  if (award) {
    return <Held award={award} qualificationId={qualificationId} userId={userId} canManage={canManage} />;
  }
  if (!canManage) {
    return <p className="text-sm text-[var(--muted)]">{t("award.notYet")}</p>;
  }

  return (
    <form action={action} className="grid gap-3 sm:grid-cols-3">
      <input type="hidden" name="qualificationId" value={qualificationId} />
      <input type="hidden" name="userId" value={userId} />
      <label className="block space-y-1.5">
        <span className="block text-sm font-medium">{t("award.number")}</span>
        <input name="certificateNumber" required className={inputClass} />
      </label>
      <label className="block space-y-1.5">
        <span className="block text-sm font-medium">{t("award.date")}</span>
        <DateField name="awardedOn" required className={inputClass} />
      </label>
      <label className="block space-y-1.5">
        <span className="block text-sm font-medium">{t("award.by")}</span>
        <input name="awardedBy" defaultValue="QCTO" required className={inputClass} />
      </label>
      <label className="block space-y-1.5 sm:col-span-3">
        <span className="block text-sm font-medium">
          {t("award.note")} <span className="font-normal text-[var(--muted)]">{t("common.optional")}</span>
        </span>
        <input name="note" className={inputClass} />
      </label>
      <div className="space-y-2 sm:col-span-3">
        <Problem state={state} />
        <button
          type="submit"
          disabled={pending}
          className="rounded-md px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
          style={{ background: "var(--brand-primary)" }}
        >
          {pending ? t("assessing.recording") : t("award.record")}
        </button>
      </div>
    </form>
  );
}
