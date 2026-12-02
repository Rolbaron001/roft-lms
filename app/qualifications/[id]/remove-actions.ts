"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requirePermission, said } from "@/lib/request";
import { PermissionDeniedError } from "@/lib/rbac";
import {
  QualificationInUseError,
  deleteQualification,
  restoreQualification,
  retireQualification,
} from "@/lib/qualification-removal";

export type RemoveState = { error?: string; done?: string };

async function refused(error: unknown): Promise<RemoveState> {
  if (error instanceof QualificationInUseError) return said({ error: error.message });
  if (error instanceof PermissionDeniedError) {
    return said({ error: "Your role does not include managing qualifications." });
  }
  return said({ error: error instanceof Error ? error.message : "That could not be done." });
}

function refreshLists(id: string) {
  revalidatePath("/qualifications");
  revalidatePath("/skills-programmes");
  revalidatePath(`/qualifications/${id}`, "layout");
}

/**
 * Removing a qualification no learner has handed anything in under.
 *
 * The confirmation is typed rather than a second button. A qualification is
 * the root of everything a provider builds - its curriculum, its study units,
 * every document filed against it - and a misplaced click should not be able
 * to take all of it. Typing the title is the cheapest way to be certain the
 * person means this qualification rather than the one they were looking at a
 * moment ago. The reason goes into the audit trail (D79).
 */
export async function removeQualificationAction(
  _previous: RemoveState,
  formData: FormData,
): Promise<RemoveState> {
  const session = await requirePermission("qualification:manage");

  const id = String(formData.get("qualificationId") ?? "");
  const typed = String(formData.get("confirm") ?? "").trim();
  const title = String(formData.get("title") ?? "").trim();
  const reason = String(formData.get("reason") ?? "");

  if (typed !== title) {
    return said({
      error:
        "That is not the title. Type it exactly as it appears above.",
    });
  }

  try {
    await deleteQualification(session, id, reason);
  } catch (error) {
    return refused(error);
  }

  refreshLists(id);
  // Nowhere to go back to - the page this was pressed on no longer exists. A
  // skills programme goes back to its own list (Roland, 19 November 2026).
  redirect(formData.get("programme") === "yes" ? "/skills-programmes" : "/qualifications");
}

/** Retiring: hidden from the lists, every record kept (D79). */
export async function retireQualificationAction(_previous: RemoveState, formData: FormData): Promise<RemoveState> {
  const session = await requirePermission("qualification:manage");
  const id = String(formData.get("qualificationId") ?? "");
  try {
    await retireQualification(session, id, String(formData.get("reason") ?? ""));
  } catch (error) {
    return refused(error);
  }
  refreshLists(id);
  return said({ done: "Retired. It is hidden from the lists; every record is kept." });
}

/** Back in the lists, as it was before it was retired. */
export async function restoreQualificationAction(_previous: RemoveState, formData: FormData): Promise<RemoveState> {
  const session = await requirePermission("qualification:manage");
  const id = String(formData.get("qualificationId") ?? "");
  try {
    await restoreQualification(session, id);
  } catch (error) {
    return refused(error);
  }
  refreshLists(id);
  return said({ done: "Restored to the lists." });
}
