"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requirePermission, said } from "@/lib/request";
import { PermissionDeniedError } from "@/lib/rbac";
import { CohortInUseError, cancelCohort, deleteCohort, restoreCohort } from "@/lib/cohort-removal";

export type CohortRemoveState = { error?: string; done?: string };

async function refused(error: unknown): Promise<CohortRemoveState> {
  if (error instanceof CohortInUseError) return said({ error: error.message });
  if (error instanceof PermissionDeniedError) return said({ error: "Your role does not include managing cohorts." });
  return said({ error: error instanceof Error ? error.message : "That could not be done." });
}

function refresh(id: string) {
  revalidatePath("/cohorts");
  revalidatePath("/");
  revalidatePath(`/cohorts/${id}`, "layout");
}

/**
 * Deleting a cohort nothing has happened on (Roland, 2 December 2026). The
 * name is typed, as for a programme, so a misplaced click cannot take a
 * cohort's whole plan; the reason goes into the audit trail.
 */
export async function deleteCohortAction(_previous: CohortRemoveState, formData: FormData): Promise<CohortRemoveState> {
  const session = await requirePermission("enrolment:manage");
  const id = String(formData.get("cohortId") ?? "");
  const typed = String(formData.get("confirm") ?? "").trim();
  const name = String(formData.get("name") ?? "").trim();
  if (typed !== name) return said({ error: "That is not the cohort's name. Type it exactly as it appears above." });
  try {
    await deleteCohort(session, id, String(formData.get("reason") ?? ""));
  } catch (error) {
    return refused(error);
  }
  refresh(id);
  redirect("/cohorts");
}

/** Cancelling: no one else joins, it leaves the running lists, every record stays. */
export async function cancelCohortAction(_previous: CohortRemoveState, formData: FormData): Promise<CohortRemoveState> {
  const session = await requirePermission("enrolment:manage");
  const id = String(formData.get("cohortId") ?? "");
  try {
    await cancelCohort(session, id, String(formData.get("reason") ?? ""));
  } catch (error) {
    return refused(error);
  }
  refresh(id);
  return said({ done: "Cancelled. Every record is kept." });
}

/** Back as it was before it was cancelled. */
export async function restoreCohortAction(_previous: CohortRemoveState, formData: FormData): Promise<CohortRemoveState> {
  const session = await requirePermission("enrolment:manage");
  const id = String(formData.get("cohortId") ?? "");
  try {
    await restoreCohort(session, id);
  } catch (error) {
    return refused(error);
  }
  refresh(id);
  return said({ done: "Restored." });
}
