"use client";

import Link from "next/link";
import { useActionState } from "react";
import { useDay, useT } from "@/components/i18n";
import { DateField } from "@/components/date-field";
import { eisaResultsAction, type ResultsState } from "./results-actions";

const inputClass =
  "rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none focus:border-[var(--brand-accent)]";

/**
 * Upload the assessment partner's results, check the matches, record them
 * (D113). Lines that cannot be matched are shown with the reason and left out.
 */
export function ResultsUpload({ cohortId }: { cohortId: string }) {
  const t = useT();
  const { day } = useDay();
  const [state, action, pending] = useActionState<ResultsState, FormData>(eisaResultsAction, {});
  const proposal = state.proposal;
  const usable = proposal?.lines.filter((line) => line.outcome && line.userId) ?? [];

  return (
    <div className="space-y-4 text-sm">
      <form action={action} className="flex flex-wrap items-end gap-3">
        <input type="hidden" name="cohortId" value={cohortId} />
        <input type="hidden" name="intent" value="read" />
        <input type="file" name="file" accept=".xlsx,.csv" required className="text-sm" />
        <button
          type="submit"
          disabled={pending}
          className="rounded-md border border-[var(--border)] px-3 py-2 font-medium disabled:opacity-60"
        >
          {pending ? t("results.reading") : t("results.read")}
        </button>
      </form>

      {state.error ? (
        <p role="alert" className="rounded-md border border-[var(--danger)]/30 bg-[var(--danger)]/5 px-3 py-2 text-[var(--danger)]">
          {state.error}
        </p>
      ) : null}
      {state.notice ? (
        <p role="status" className="rounded-md border border-[var(--border)] px-3 py-2">
          {state.notice}{" "}
          <Link href={`/cohorts/${cohortId}/eisa#mock-outcomes`} className="text-[var(--brand-primary)] hover:underline">
            {t("results.see")} →
          </Link>
        </p>
      ) : null}

      {proposal ? (
        <form action={action} className="space-y-3">
          <input type="hidden" name="cohortId" value={cohortId} />
          <input type="hidden" name="intent" value="record" />
          <p className="text-[var(--muted)]">
            {t("results.found", { file: proposal.filename, matched: usable.length, total: proposal.lines.length })}
          </p>
          <table className="w-full text-left">
            <thead className="text-xs text-[var(--muted)]">
              <tr>
                <th className="pb-2 pr-3" />
                <th className="pb-2 pr-3">{t("results.line")}</th>
                <th className="pb-2 pr-3">{t("results.sheetSays")}</th>
                <th className="pb-2 pr-3">{t("results.learner")}</th>
                <th className="pb-2">{t("results.result")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {proposal.lines.map((line) => (
                <tr key={line.line} className="align-top">
                  <td className="py-1.5 pr-3">
                    {line.outcome && line.userId ? (
                      <input
                        type="checkbox"
                        name="result"
                        value={`${line.userId}|${line.outcome}|${line.on ?? ""}`}
                        defaultChecked
                        aria-label={line.name ?? line.said}
                      />
                    ) : null}
                  </td>
                  <td className="py-1.5 pr-3 text-[var(--muted)]">{line.line}</td>
                  <td className="py-1.5 pr-3">{line.said}</td>
                  <td className="py-1.5 pr-3">{line.name ?? ""}</td>
                  <td className="py-1.5">
                    {line.problem ? (
                      <span className="text-[var(--danger)]">{line.problem}</span>
                    ) : (
                      <>
                        {t(line.outcome === "competent" ? "life.flag.competent" : "life.flag.not_yet_competent")}
                        {line.on ? <span className="text-[var(--muted)]"> · {day(line.on)}</span> : null}
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {usable.length > 0 ? (
            <div className="flex flex-wrap items-end gap-3">
              {usable.some((line) => !line.on) ? (
                <label className="block space-y-1">
                  <span className="block text-xs text-[var(--muted)]">{t("results.date")}</span>
                  <DateField name="on" className={inputClass} />
                </label>
              ) : null}
              <button
                type="submit"
                disabled={pending}
                className="rounded-md px-4 py-2 font-semibold text-white disabled:opacity-60"
                style={{ background: "var(--brand-primary)" }}
              >
                {pending ? t("results.recording") : t("results.record")}
              </button>
            </div>
          ) : null}
        </form>
      ) : null}
    </div>
  );
}
