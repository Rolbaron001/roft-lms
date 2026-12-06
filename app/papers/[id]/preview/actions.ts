"use server";

import { revalidatePath } from "next/cache";
import { requireSession, said } from "@/lib/request";
import { PaperError, setItemMarkingGuide } from "@/lib/papers";
import { PermissionDeniedError } from "@/lib/rbac";

export type GuideState = { error?: string; notice?: string };

/** One question's marking guide, written on the paper's preview. */
export async function setMarkingGuideAction(_previous: GuideState, formData: FormData): Promise<GuideState> {
  const session = await requireSession();
  const paperId = String(formData.get("paperId") ?? "");
  const itemId = String(formData.get("itemId") ?? "");
  try {
    await setItemMarkingGuide(session, itemId, String(formData.get("guide") ?? ""));
  } catch (error) {
    if (error instanceof PermissionDeniedError) return said({ error: "Your role does not allow that." });
    if (error instanceof PaperError) return said({ error: error.message });
    console.error(error);
    return said({ error: "That could not be saved. Try again." });
  }
  revalidatePath(`/papers/${paperId}/preview`);
  return said({ notice: "Saved." });
}
