"use server";

import { revalidatePath } from "next/cache";
import { requirePermission, said } from "@/lib/request";
import { AccreditationError, setAccreditationPeriod } from "@/lib/accreditation-period";
import { applyCircular } from "@/lib/programme-dates";

export type AccreditationState = { error?: string; notice?: string };

/** The provider's accreditation for this programme: number, letter date, period (D121). */
export async function setAccreditationAction(_previous: AccreditationState, formData: FormData): Promise<AccreditationState> {
  const session = await requirePermission("qualification:manage");
  const id = String(formData.get("qualificationId") ?? "");
  const value = (name: string) => String(formData.get(name) ?? "");
  try {
    await setAccreditationPeriod(session, id, {
      number: value("number"),
      letterDate: value("letterDate"),
      start: value("start"),
      end: value("end"),
    });
  } catch (error) {
    if (error instanceof AccreditationError) return said({ error: error.message });
    throw error;
  }
  revalidatePath(`/qualifications/${id}`);
  return said({ notice: "Saved." });
}

/** Sets a programme's registration dates to what a QCTO circular says (D120). */
export async function applyCircularAction(formData: FormData): Promise<void> {
  const session = await requirePermission("qualification:manage");
  const id = String(formData.get("qualificationId") ?? "");
  await applyCircular(session, id, String(formData.get("documentId") ?? ""));
  revalidatePath(`/qualifications/${id}`);
}
