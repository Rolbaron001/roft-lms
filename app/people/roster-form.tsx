"use client";

import { useActionState, useState } from "react";
import { AiSwitch } from "@/components/ai-switch";
import { useT } from "@/components/i18n";
import {
  commitRosterAction,
  readRosterAction,
  type RosterActionState,
} from "./roster-actions";

const buttonClass =
  "rounded-md border border-[var(--border)] px-3 py-1.5 text-sm disabled:opacity-60";

const CREATE_AS = ["learner", "assessor", "moderator", "instructor", "workplace_coach"] as const;

/**
 * Creating a cohort of learners from a spreadsheet.
 *
 * Two steps with a person in the middle, like everything else that reads a
 * document: it shows what it made of the file, and nobody is created until
 * somebody has looked. Ninety learners created from a mis-read column is not
 * an import, it is an afternoon of deletions.
 *
 * The rows themselves never leave the machine. Where an extension is used at
 * all it is asked about column headings, and the form says so.
 */
export function RosterForm({
  extension,
  cohorts = [],
  cohortId,
  learnersOnly = false,
}: {
  /** Null where this person's role has no model assistance at all. */
  extension: { on: boolean; available: boolean } | null;
  /** Cohorts the people can be put into as they are created (job sheet D52 (6)). */
  cohorts?: { id: string; name: string }[];
  /** Always into this cohort: the import on a cohort's own page. */
  cohortId?: string;
  /** Learners only, for somebody who may create learners and no other role (an SDF). */
  learnersOnly?: boolean;
}) {
  const t = useT();
  const [readState, readAction, reading] = useActionState<
    RosterActionState,
    FormData
  >(readRosterAction, {});
  /*
   * Create works on what was just read. It used to be seeded with the read's
   * state, but React takes a seed only on the first render, when nothing had
   * been read, so every Create answered "Read a spreadsheet first." and made
   * nobody (testing session, 1 December 2026; job sheet D71). The proposal is
   * now handed over at the moment Create is pressed.
   */
  const [commitState, commitAction, committing] = useActionState<
    RosterActionState,
    FormData
  >((previous, formData) => commitRosterAction({ ...previous, proposal: readState.proposal }, formData), {});

  // Whichever was done last is what the person sees: a new file read after a
  // Create shows the new reading, not the old report.
  const [last, setLast] = useState<"read" | "commit">("read");
  const state = last === "commit" && (commitState.notice || commitState.error) ? commitState : readState;
  const proposal = readState.proposal;
  const usable = proposal?.rows.filter((row) => row.problems.length === 0) ?? [];
  const problems = proposal?.rows.filter((row) => row.problems.length > 0) ?? [];

  return (
    <div className="space-y-4">
      <form action={readAction} onSubmit={() => setLast("read")} className="space-y-3">
        <input type="file" name="file" accept=".csv,.xlsx,.txt" required className="block text-sm" />

        <button type="submit" disabled={reading} className={buttonClass}>
          {reading ? t("roster.reading") : t("roster.read")}
        </button>

        <p className="max-w-2xl text-xs text-[var(--muted)]">
          {t("roster.how")}
          {extension?.on && extension.available ? (
            <>
              {" "}
              <span className="font-medium text-[var(--success)]">{t("roster.aiOn")}</span>{" "}
              {t("roster.aiOnWhat")}
            </>
          ) : extension ? (
            <> {t("roster.aiOff")}</>
          ) : null}
        </p>

        {extension?.available ? <AiSwitch on={extension.on} /> : null}
      </form>

      {state.error ? <p className="text-sm text-[var(--danger)]">{state.error}</p> : null}
      {state.notice ? (
        <p className="rounded-md border border-[var(--border)] p-3 text-sm">{state.notice}</p>
      ) : null}

      {/* --- what was created, shown once ---------------------------------- */}
      {state.passwords && state.passwords.length > 0 ? (
        <div className="rounded-md border border-[var(--border)] p-3">
          <p className="text-sm font-medium">{t("roster.passwords")}</p>
          <p className="mt-1 text-xs text-[var(--muted)]">{t("roster.passwordsNote")}</p>
          <ul className="mt-2 space-y-0.5 font-mono text-xs">
            {state.passwords.map((person) => (
              <li key={person.email}>
                {person.email} · {person.initialPassword}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {/* --- the proposal --------------------------------------------------- */}
      {proposal && !state.passwords ? (
        <div className="space-y-3 rounded-md border border-[var(--border)] p-3">
          <p className="text-sm font-medium">
            {t("roster.headings", { file: proposal.filename, line: proposal.headerLine })}
          </p>

          <div className="text-xs">
            <p className="text-[var(--muted)]">{t("roster.matched")}</p>
            <ul className="mt-1 space-y-0.5">
              {Object.entries(proposal.detection.mapping).map(([field, index]) => {
                const heading = proposal.headings[index as number];
                const assisted = proposal.assisted.find((row) => row.heading === heading);
                return (
                  <li key={field}>
                    <span className="font-mono">{heading}</span> → {field}
                    {assisted ? (
                      <span className="ml-2 text-[var(--muted)]">
                        {t("roster.byAi", { because: assisted.because })}
                      </span>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </div>

          {proposal.detection.unmatched.length > 0 ? (
            <p className="text-xs text-[var(--muted)]">
              {t("roster.ignored", {
                columns: proposal.detection.unmatched.map((column) => `"${column.heading}"`).join(", "),
              })}
            </p>
          ) : null}

          {proposal.warnings.map((warning, index) => (
            <p key={index} className="text-xs text-[var(--muted)]">
              {warning}
            </p>
          ))}

          <p className="text-sm">
            {problems.length > 0
              ? t("roster.willCreateSkip", { count: usable.length, skipped: problems.length })
              : t("roster.willCreate", { count: usable.length })}
          </p>

          {problems.length > 0 ? (
            <ul className="space-y-0.5 text-xs text-[var(--danger)]">
              {problems.slice(0, 10).map((row) => (
                <li key={row.line}>
                  {t("roster.line", { line: row.line, problems: row.problems.join(" ") })}
                </li>
              ))}
              {problems.length > 10 ? (
                <li>{t("roster.more", { count: problems.length - 10 })}</li>
              ) : null}
            </ul>
          ) : null}

          {usable.length > 0 ? (
            <form action={commitAction} onSubmit={() => setLast("commit")} className="flex flex-wrap items-center gap-2">
              {learnersOnly ? (
                <input type="hidden" name="role" value="learner" />
              ) : (
                <label className="text-sm">
                  <span className="mr-2 text-[var(--muted)]">{t("roster.createAs")}</span>
                  <select
                    name="role"
                    defaultValue="learner"
                    className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 text-sm"
                  >
                    {CREATE_AS.map((role) => (
                      <option key={role} value={role}>
                        {t(`roster.as.${role}`)}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {cohortId ? (
                <input type="hidden" name="cohortId" value={cohortId} />
              ) : cohorts.length > 0 ? (
                <label className="text-sm">
                  <span className="mr-2 text-[var(--muted)]">{t("roster.intoCohort")}</span>
                  <select name="cohortId" defaultValue="" className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 text-sm">
                    <option value="">{t("roster.noCohort")}</option>
                    {cohorts.map((cohort) => (
                      <option key={cohort.id} value={cohort.id}>
                        {cohort.name}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              <button
                type="submit"
                disabled={committing}
                className="rounded-md bg-[var(--brand-primary)] px-4 py-2 text-sm font-medium text-white disabled:opacity-60"
              >
                {committing
                  ? t("roster.creating")
                  : usable.length === 1
                    ? t("roster.createOne")
                    : t("roster.createMany", { count: usable.length })}
              </button>
            </form>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
