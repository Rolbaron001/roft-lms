"use server";

import { revalidatePath } from "next/cache";
import { requireAnyPermission, said } from "@/lib/request";
import {
  commitRoster,
  proposeRoster,
  RosterError,
  type RosterProposal,
} from "@/lib/roster-import";
import { PermissionDeniedError } from "@/lib/rbac";

export type RosterActionState = {
  error?: string;
  notice?: string;
  /**
   * What was read, held in the form's state between reading and committing.
   *
   * Kept here rather than in the database because it is a few hundred rows
   * that exist for one minute, and because a roster carries identity numbers -
   * there is no reason for a copy of it to outlive the import.
   */
  proposal?: RosterProposal;
  /** The passwords created, shown once and never stored anywhere readable. */
  passwords?: { email: string; initialPassword: string }[];
};

function explain(error: unknown): RosterActionState {
  if (error instanceof RosterError) return { error: error.message };
  if (error instanceof PermissionDeniedError) {
    return { error: "Your role does not allow that." };
  }
  console.error(error);
  return {
    error:
      error instanceof Error
        ? error.message
        : "That file could not be read. Try again.",
  };
}

export async function readRosterAction(
  _previous: RosterActionState,
  formData: FormData,
): Promise<RosterActionState> {
  // An SDF creates learners only (learner:create, job sheet D52 (6)).
  const session = await requireAnyPermission(["user:invite", "learner:create"]);

  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return said({ error: "Choose a spreadsheet." });
  }

  try {
    const proposal = await proposeRoster(session, {
      filename: file.name,
      bytes: new Uint8Array(await file.arrayBuffer()),
    });

    const usable = proposal.rows.filter((row) => row.problems.length === 0);
    return said({
      proposal,
      notice: `Read ${proposal.rows.length} rows, ${usable.length} usable. Check them before anyone is created.`,
    });
  } catch (error) {
    return said(explain(error));
  }
}

export async function commitRosterAction(
  previous: RosterActionState,
  formData: FormData,
): Promise<RosterActionState> {
  const session = await requireAnyPermission(["user:invite", "learner:create"]);

  if (!previous.proposal) {
    return said({ error: "Read a spreadsheet first." });
  }

  // What was read is carried in the action's own state rather than re-read
  // from the form, so nothing about the file can change between somebody
  // checking it and pressing the button. The role is the one thing chosen
  // here: a roster is usually learners and is sometimes a panel of assessors.
  const role = String(formData.get("role") ?? "learner");

  try {
    const cohortId = String(formData.get("cohortId") ?? "") || undefined;
    const report = await commitRoster(session, previous.proposal, {
      roles: [role],
      cohortId,
    });
    revalidatePath("/people");
    if (cohortId) revalidatePath(`/cohorts/${cohortId}`, "layout");

    const refused =
      report.refused.length > 0
        ? ` ${report.skipped} were skipped: ${report.refused.slice(0, 6).join(" ")}${report.refused.length > 6 ? ` There are ${report.refused.length - 6} more.` : ""}`
        : "";

    const existing = report.existing > 0 ? ` ${report.existing} ${report.existing === 1 ? "was" : "were"} already on the platform and not created again.` : "";
    const enrolled = cohortId ? ` ${report.enrolled} added to the cohort.` : "";
    const notAdded =
      report.notAdded.length > 0
        ? ` Not added to the cohort: ${report.notAdded.slice(0, 6).join(" ")}${report.notAdded.length > 6 ? ` There are ${report.notAdded.length - 6} more.` : ""}`
        : "";
    const leisa = report.leisaRecorded > 0 ? ` The LEISA was kept with ${report.leisaRecorded} ${report.leisaRecorded === 1 ? "learner" : "learners"}.` : "";
    // No passwords are shown (D91, Roland, 3 December 2026): each learner
    // sets their own from the link in the cohort's welcome. The empty list
    // still closes the proposal, so the same sheet is not committed twice.
    const signIn = cohortId
      ? " When the cohort is ready, send them their welcome under Welcome learners on this page: each gets a link to set their own password."
      : " To let them sign in, add them to a cohort and send its welcome, which gives each a link to set their own password.";
    return said({
      notice: `Created ${report.created} ${report.created === 1 ? "person" : "people"}.${existing}${enrolled}${leisa}${notAdded}${refused}${report.created > 0 ? signIn : ""}`,
      passwords: [],
    });
  } catch (error) {
    return said({ ...explain(error), proposal: previous.proposal });
  }
}
