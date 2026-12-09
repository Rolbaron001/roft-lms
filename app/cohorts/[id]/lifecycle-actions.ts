"use server";

import { revalidatePath } from "next/cache";
import { CohortError } from "@/lib/cohorts";
import {
  activateCohort,
  recordCandidateNumber,
  recordEisaEntries,
  recordMock,
  recordOutcome,
  setExpectedLearners,
} from "@/lib/cohort-lifecycle-records";
import { PermissionDeniedError } from "@/lib/rbac";
import { requireSession, said } from "@/lib/request";

export type LifecycleState = { error?: string; notice?: string };

/**
 * What a person records in the learner life cycle (job sheet D99): the places
 * booked, the activation, the EISA entries, a learner's mock score and
 * outcome. One action, told which by the form's `intent`.
 */
export async function lifecycleAction(_previous: LifecycleState, formData: FormData): Promise<LifecycleState> {
  const session = await requireSession();
  const cohortId = String(formData.get("cohortId") ?? "");
  const intent = String(formData.get("intent") ?? "");
  const value = (name: string) => String(formData.get(name) ?? "").trim();
  const numberOrNull = (name: string) => (value(name) === "" ? null : Number(value(name)));

  let notice = "Saved.";
  try {
    switch (intent) {
      case "expected":
        await setExpectedLearners(session, cohortId, numberOrNull("expected"));
        break;
      case "activate": {
        const sent = await activateCohort(session, cohortId, { message: value("message") });
        notice = `Activated. Welcome sent to ${sent.welcomed}; ${sent.told} who had already signed in were told it is open.`;
        break;
      }
      case "entries": {
        const status = value("status");
        const count = await recordEisaEntries(session, cohortId, {
          userIds: formData.getAll("userId").map(String),
          status: status === "submitted" || status === "confirmed" ? status : null,
          on: value("on") || undefined,
        });
        notice = count === 1 ? "1 learner updated." : `${count} learners updated.`;
        break;
      }
      case "learner": {
        const userId = value("userId");
        if (formData.has("candidate")) {
          await recordCandidateNumber(session, cohortId, { userId, number: value("candidate") });
        }
        const result = await recordMock(session, cohortId, { userId, score: numberOrNull("score"), note: value("note") || undefined });
        const outcome = value("outcome");
        await recordOutcome(session, cohortId, {
          userId,
          outcome: outcome === "competent" || outcome === "not_yet_competent" ? outcome : null,
        });
        notice = result === "needs_remediation" ? "Saved. Below the pass mark: the facilitator has been told." : "Saved.";
        break;
      }
      default:
        return said({ error: "Unknown request." });
    }
  } catch (error) {
    if (error instanceof CohortError) return said({ error: error.message });
    if (error instanceof PermissionDeniedError) return said({ error: "Your role does not allow that." });
    throw error;
  }

  revalidatePath(`/cohorts/${cohortId}`, "layout");
  revalidatePath("/tracker", "layout");
  revalidatePath("/");
  return said({ notice });
}
