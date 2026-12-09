"use server";

import { revalidatePath } from "next/cache";
import { CohortError } from "@/lib/cohorts";
import { commitEisaResults, proposeEisaResults, type Outcome, type ResultsProposal } from "@/lib/eisa-results-import";
import { PermissionDeniedError } from "@/lib/rbac";
import { RosterError } from "@/lib/roster-import";
import { requireSession, said } from "@/lib/request";

export type ResultsState = { error?: string; notice?: string; proposal?: ResultsProposal };

const MAX_BYTES = 5 * 1024 * 1024;

function problem(error: unknown): string {
  if (error instanceof CohortError || error instanceof RosterError) return error.message;
  if (error instanceof PermissionDeniedError) return "Your role does not allow that.";
  throw error;
}

/**
 * The assessment partner's results (D113). First the file is read and matched,
 * then the person confirms what was matched; only then is anything recorded.
 */
export async function eisaResultsAction(_previous: ResultsState, formData: FormData): Promise<ResultsState> {
  const session = await requireSession();
  const cohortId = String(formData.get("cohortId") ?? "");
  const intent = String(formData.get("intent") ?? "");

  try {
    if (intent === "read") {
      const file = formData.get("file");
      if (!(file instanceof File) || file.size === 0) return said({ error: "Choose the results spreadsheet." });
      if (file.size > MAX_BYTES) return said({ error: "That file is larger than 5 MB." });
      const proposal = await proposeEisaResults(session, cohortId, file.name, new Uint8Array(await file.arrayBuffer()));
      return said({ proposal });
    }
    if (intent === "record") {
      const chosen = formData.getAll("result").map(String);
      const results = chosen
        .map((value) => {
          const [userId, outcome, on] = value.split("|");
          return { userId, outcome: outcome as Outcome, on: on || null };
        })
        .filter((result) => result.userId);
      if (results.length === 0) return said({ error: "Tick at least one result to record." });
      const count = await commitEisaResults(session, cohortId, results, String(formData.get("on") ?? "") || undefined);
      revalidatePath(`/eisa/${cohortId}`);
      revalidatePath(`/cohorts/${cohortId}`, "layout");
      return said({ notice: count === 1 ? "1 result recorded." : `${count} results recorded.` });
    }
    return said({ error: "Unknown request." });
  } catch (error) {
    return said({ error: problem(error) });
  }
}
