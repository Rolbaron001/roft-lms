"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { ZodError } from "zod";
import { currentTenant, requestContext, requireSession, said } from "@/lib/request";
import {
  ChecklistDocumentError,
  ChecklistError,
  confirmChecklistTemplate,
  createChecklistTemplate,
  finaliseChecklist,
  identifyFromInvite,
  provideChecklistDocuments,
  removeChecklistFile,
  resendChecklistLink,
  retireChecklistTemplate,
  reviewChecklistLine,
  saveChecklistHeader,
  startCohortChecklist,
  updateChecklistItem,
} from "@/lib/cohort-checklist";
import { PermissionDeniedError } from "@/lib/rbac";
import { WeakPasswordError } from "@/lib/password";
import { signIn, SESSION_COOKIE } from "@/lib/session";
import { unexpected } from "@/lib/fault";

/**
 * Every action of the cohort's evidentiary checklist (D130): staff reading a
 * checklist and starting one on a cohort, the cohort contact identifying
 * themselves and providing documents, and staff reviewing them. Permission is
 * checked in lib/cohort-checklist.ts, by checklist, not here.
 */

export type ChecklistActionState = { error?: string; done?: string };

const text = (formData: FormData, name: string) => String(formData.get(name) ?? "").trim();
const yesNo = (value: string) => (value === "yes" || value === "no" ? value : undefined);

async function failed(error: unknown): Promise<ChecklistActionState> {
  if (error instanceof ChecklistError || error instanceof ChecklistDocumentError || error instanceof PermissionDeniedError || error instanceof WeakPasswordError) {
    return said({ error: error.message });
  }
  if (error instanceof ZodError) return said({ error: error.issues[0]?.message ?? "Check what you entered." });
  return { error: unexpected(error) };
}

function refresh(cohortId?: string) {
  revalidatePath("/checklist");
  if (cohortId) revalidatePath(`/cohorts/${cohortId}/checklist`);
}

// ---------------------------------------------------------------- templates

export async function readChecklistAction(_previous: ChecklistActionState, formData: FormData): Promise<ChecklistActionState> {
  const session = await requireSession();
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return said({ error: "Choose the checklist document first." });
  let id: string;
  try {
    const made = await createChecklistTemplate(session, { filename: file.name, bytes: new Uint8Array(await file.arrayBuffer()), title: text(formData, "title") });
    id = made.id;
  } catch (error) {
    return failed(error);
  }
  redirect(`/templates/checklists/${id}`);
}

export async function updateChecklistItemAction(_previous: ChecklistActionState, formData: FormData): Promise<ChecklistActionState> {
  const session = await requireSession();
  try {
    await updateChecklistItem(session, text(formData, "itemId"), {
      providedBy: text(formData, "providedBy") as "contact" | "provider",
      due: text(formData, "due") as "at_start" | "during" | "at_completion",
      perLearner: formData.get("perLearner") === "on",
      learnershipOnly: formData.get("learnershipOnly") === "on",
    });
  } catch (error) {
    return failed(error);
  }
  revalidatePath(`/templates/checklists/${text(formData, "templateId")}`);
  return said({ done: "Saved." });
}

export async function confirmChecklistAction(_previous: ChecklistActionState, formData: FormData): Promise<ChecklistActionState> {
  const session = await requireSession();
  try {
    await confirmChecklistTemplate(session, text(formData, "templateId"));
  } catch (error) {
    return failed(error);
  }
  revalidatePath("/templates/checklists");
  revalidatePath(`/templates/checklists/${text(formData, "templateId")}`);
  return said({ done: "Confirmed. It can now be used on cohorts." });
}

export async function retireChecklistAction(_previous: ChecklistActionState, formData: FormData): Promise<ChecklistActionState> {
  const session = await requireSession();
  try {
    await retireChecklistTemplate(session, text(formData, "templateId"));
  } catch (error) {
    return failed(error);
  }
  redirect("/templates/checklists");
}

// ------------------------------------------------------------ on a cohort

export async function startChecklistAction(_previous: ChecklistActionState, formData: FormData): Promise<ChecklistActionState> {
  const session = await requireSession();
  const cohortId = text(formData, "cohortId");
  try {
    await startCohortChecklist(session, { cohortId, templateId: text(formData, "templateId"), email: text(formData, "email"), message: text(formData, "message") || undefined });
  } catch (error) {
    return failed(error);
  }
  refresh(cohortId);
  return said({ done: "The link has been sent." });
}

export async function resendChecklistAction(_previous: ChecklistActionState, formData: FormData): Promise<ChecklistActionState> {
  const session = await requireSession();
  try {
    await resendChecklistLink(session, text(formData, "checklistId"), text(formData, "email") || undefined);
  } catch (error) {
    return failed(error);
  }
  refresh(text(formData, "cohortId"));
  return said({ done: "The link has been sent again." });
}

export async function saveHeaderAction(_previous: ChecklistActionState, formData: FormData): Promise<ChecklistActionState> {
  const session = await requireSession();
  try {
    await saveChecklistHeader(session, text(formData, "checklistId"), {
      employerName: text(formData, "employerName"),
      employerAddress: text(formData, "employerAddress"),
      projectManaged: yesNo(text(formData, "projectManaged")),
      funder: text(formData, "funder"),
      industryFunded: yesNo(text(formData, "industryFunded")),
      qpFunded: yesNo(text(formData, "qpFunded")),
      learnership: yesNo(text(formData, "learnership")),
      constituentQp: text(formData, "constituentQp"),
      comments: text(formData, "comments"),
    });
  } catch (error) {
    return failed(error);
  }
  refresh(text(formData, "cohortId"));
  return said({ done: "Saved." });
}

export async function provideAction(_previous: ChecklistActionState, formData: FormData): Promise<ChecklistActionState> {
  const session = await requireSession();
  const files = formData.getAll("files").filter((file): file is File => file instanceof File && file.size > 0);
  try {
    await provideChecklistDocuments(session, {
      checklistId: text(formData, "checklistId"),
      itemId: text(formData, "itemId"),
      learnerId: text(formData, "learnerId") || null,
      comment: text(formData, "comment") || undefined,
      files: await Promise.all(files.map(async (file) => ({ filename: file.name, bytes: new Uint8Array(await file.arrayBuffer()) }))),
    });
  } catch (error) {
    return failed(error);
  }
  refresh(text(formData, "cohortId"));
  return said({ done: files.length ? "Provided." : "Saved." });
}

export async function removeFileAction(_previous: ChecklistActionState, formData: FormData): Promise<ChecklistActionState> {
  const session = await requireSession();
  try {
    await removeChecklistFile(session, text(formData, "checklistId"), text(formData, "fileId"));
  } catch (error) {
    return failed(error);
  }
  refresh(text(formData, "cohortId"));
  return said({ done: "Removed." });
}

export async function reviewAction(_previous: ChecklistActionState, formData: FormData): Promise<ChecklistActionState> {
  const session = await requireSession();
  try {
    await reviewChecklistLine(session, {
      checklistId: text(formData, "checklistId"),
      itemId: text(formData, "itemId"),
      learnerId: text(formData, "learnerId") || null,
      decision: text(formData, "decision") as "accepted" | "returned" | "not_applicable" | "outstanding",
      note: text(formData, "note") || undefined,
    });
  } catch (error) {
    return failed(error);
  }
  refresh(text(formData, "cohortId"));
  return said({ done: "Saved." });
}

export async function finaliseAction(_previous: ChecklistActionState, formData: FormData): Promise<ChecklistActionState> {
  const session = await requireSession();
  try {
    await finaliseChecklist(session, text(formData, "checklistId"), formData.get("reopen") === "yes");
  } catch (error) {
    return failed(error);
  }
  refresh(text(formData, "cohortId"));
  return said({ done: formData.get("reopen") === "yes" ? "Reopened." : "Finalised." });
}

// ------------------------------------------------------------ the link

/**
 * The first visit by the link: the person says who they are, chooses a
 * password (or gives the one they have) and is signed in. No sign-in needed
 * to reach it: the link is the proof.
 */
export async function identifyAction(_previous: ChecklistActionState, formData: FormData): Promise<ChecklistActionState> {
  const tenant = await currentTenant();
  if (!tenant) return said({ error: "This address is not configured for an organisation." });
  const password = String(formData.get("password") ?? "");
  const hasPassword = formData.get("hasPassword") === "yes";
  if (!hasPassword && password !== String(formData.get("confirm") ?? "")) return said({ error: "The two passwords are not the same." });
  let email: string;
  try {
    const done = await identifyFromInvite(tenant.id, text(formData, "token"), {
      firstName: text(formData, "firstName"),
      lastName: text(formData, "lastName"),
      idNumber: text(formData, "idNumber"),
      cellNumber: text(formData, "cellNumber"),
      designation: text(formData, "designation"),
      companyName: text(formData, "companyName"),
      capacity: text(formData, "capacity") as "project_manager" | "employer",
      password: hasPassword ? undefined : password,
    });
    email = done.email;
  } catch (error) {
    return failed(error);
  }
  const result = await signIn(tenant.id, email, password, await requestContext());
  if (!result.ok) redirect("/login");
  (await cookies()).set(SESSION_COOKIE, result.token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    // Matches the session's absolute lifetime in lib/session.ts.
    maxAge: 12 * 60 * 60,
  });
  redirect("/checklist");
}
