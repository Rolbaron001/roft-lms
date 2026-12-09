"use server";

import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/request";
import { applyCircular } from "@/lib/programme-dates";

/** Sets a programme's registration dates to what a QCTO circular says (D120). */
export async function applyCircularAction(formData: FormData): Promise<void> {
  const session = await requirePermission("qualification:manage");
  const id = String(formData.get("qualificationId") ?? "");
  await applyCircular(session, id, String(formData.get("documentId") ?? ""));
  revalidatePath(`/qualifications/${id}`);
}
