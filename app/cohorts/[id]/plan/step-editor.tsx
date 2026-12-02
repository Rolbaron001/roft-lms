"use client";

import { useActionState } from "react";
import { DateField } from "@/components/date-field";
import { useT } from "@/components/i18n";
import type { PlanStep } from "@/lib/cohort-plan";
import { setStepDatesAction, setStepReleasedAction, type CohortActionState } from "../../actions";

/**
 * One item's dates, and its hand release, edited where it sits in the plan:
 * in the week list or on the calendar (D75).
 */
export function StepEditor({ cohortId, step, onDone }: { cohortId: string; step: PlanStep; onDone: () => void }) {
  const t = useT();
  const [state, act, pending] = useActionState<CohortActionState, FormData>(setStepDatesAction, {});
  const [, release, releasing] = useActionState<CohortActionState, FormData>(setStepReleasedAction, {});
  return (
    <div className="space-y-2 rounded-lg border border-[var(--border)] bg-[var(--background)] p-3">
      <p className="text-sm font-medium">{step.title}</p>
      <form action={act} className="flex flex-wrap items-end gap-2">
        <input type="hidden" name="cohortId" value={cohortId} />
        <input type="hidden" name="stepId" value={step.id} />
        <label className="flex flex-col gap-1 text-xs">
          {t("planner.opensOn")}
          <DateField name="opens" defaultValue={step.opens ?? ""} className="h-10 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 text-sm" />
        </label>
        {step.category === "workbook" || step.category === "summative" ? (
          <label className="flex flex-col gap-1 text-xs">
            {step.category === "summative" ? t("planner.closesOn") : t("planner.dueOn")}
            <DateField name="due" defaultValue={step.due ?? ""} className="h-10 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 text-sm" />
          </label>
        ) : null}
        <button type="submit" disabled={pending} className="h-10 rounded-md px-3 text-sm font-semibold text-white disabled:opacity-60" style={{ background: "var(--brand-primary)" }}>
          {t("planner.save")}
        </button>
        <button type="button" onClick={onDone} className="h-10 rounded-md border border-[var(--border)] px-3 text-sm">
          {t("planner.close")}
        </button>
      </form>
      <form action={release}>
        <input type="hidden" name="cohortId" value={cohortId} />
        <input type="hidden" name="stepId" value={step.id} />
        <input type="hidden" name="released" value={step.releasedAt ? "no" : "yes"} />
        <button type="submit" disabled={releasing} className="text-xs underline underline-offset-2 disabled:opacity-60">
          {step.releasedAt ? t("cohortCtl.takeBack") : t("cohortCtl.releaseNow")}
        </button>
      </form>
      {state.error ? <p role="alert" className="text-xs text-[var(--danger)]">{state.error}</p> : null}
      {state.done ? <p className="text-xs text-[var(--success)]">{state.done}</p> : null}
    </div>
  );
}
