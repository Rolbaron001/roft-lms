"use server";

import { revalidatePath } from "next/cache";
import { CohortError, setEisaDates } from "@/lib/cohorts";
import { setMockPassMark } from "@/lib/cohort-lifecycle-records";
import { applySitting } from "@/lib/eisa-schedule";
import { PermissionDeniedError } from "@/lib/rbac";
import { requireSession, said } from "@/lib/request";

export type EisaDatesState = { error?: string; notice?: string };

/** Records a cohort's EISA dates (job sheet D99). */
export async function eisaDatesAction(_previous: EisaDatesState, formData: FormData): Promise<EisaDatesState> {
  const session = await requireSession();
  const cohortId = String(formData.get("cohortId") ?? "");
  const value = (name: string) => String(formData.get(name) ?? "").trim() || null;

  try {
    await setEisaDates(session, cohortId, {
      registrationCloses: value("registrationCloses"),
      eisaDate: value("eisaDate"),
      note: value("note"),
      assessmentCentreCode: formData.has("assessmentCentreCode") ? value("assessmentCentreCode") : undefined,
      preparation: formData.has("preparation") ? (value("preparation") ?? "") : undefined,
    });
    const mark = value("mockPassMark");
    if (mark !== null) await setMockPassMark(session, cohortId, Number(mark));
  } catch (error) {
    if (error instanceof CohortError) return said({ error: error.message });
    if (error instanceof PermissionDeniedError) return said({ error: "Your role does not allow that." });
    throw error;
  }

  revalidatePath(`/cohorts/${cohortId}`, "layout");
  revalidatePath("/tracker");
  return said({ notice: "Saved." });
}

/** Sets the cohort's EISA dates from a published sitting (D112). */
export async function applySittingAction(formData: FormData): Promise<void> {
  const session = await requireSession();
  const cohortId = String(formData.get("cohortId") ?? "");
  await applySitting(session, cohortId, String(formData.get("sittingId") ?? ""));
  revalidatePath(`/cohorts/${cohortId}`, "layout");
  revalidatePath("/eisa");
  revalidatePath("/tracker");
}
