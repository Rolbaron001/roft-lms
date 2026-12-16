"use server";

import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/request";
import { releaseResultsNow } from "@/lib/summative-release";

/** "Release results now": a cohort's results on one summative, before the moderation period ends (D136). */
export async function releaseResultsAction(formData: FormData): Promise<void> {
  const session = await requirePermission("session:manage");
  const cohortId = String(formData.get("cohortId") ?? "");
  const assessmentId = String(formData.get("assessmentId") ?? "");
  await releaseResultsNow(session, cohortId, assessmentId);
  revalidatePath(`/cohorts/${cohortId}`, "layout");
}
