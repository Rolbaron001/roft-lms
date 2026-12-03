"use server";

import { revalidatePath } from "next/cache";
import { requirePermission, said } from "@/lib/request";
import { PermissionDeniedError } from "@/lib/rbac";
import { acceptFinding, buildQualification, buildSummary, confirmChecked, verifyAndPublish, withdrawAcceptance } from "@/lib/qualification-build";
import { correctPaperMarks, MarkCorrectionError } from "@/lib/mark-correction";
import { DocumentCorrectionError } from "@/lib/document-correction";

export type VerifyState = { error?: string; notice?: string; problems?: string[] };

/**
 * Builds whatever the qualification's documents settle and is not built yet
 * (lib/qualification-build.ts). For a qualification loaded before the build
 * ran by itself, and for after more documents are added; it fills gaps only.
 */
export async function buildQualificationAction(_previous: VerifyState, formData: FormData): Promise<VerifyState> {
  const session = await requirePermission("course:author");
  const qualificationId = String(formData.get("qualificationId") ?? "");
  try {
    const report = await buildQualification(session, qualificationId);
    revalidatePath(`/qualifications/${qualificationId}`);
    revalidatePath(`/qualifications/${qualificationId}/verify`);
    revalidatePath("/courses");
    return said({ notice: buildSummary(report) });
  } catch (error) {
    if (error instanceof PermissionDeniedError) return said({ error: "Your role does not allow that." });
    console.error("qualification build failed", error);
    return said({ error: "The build stopped part-way. The work done is kept; select Build again to continue." });
  }
}

export type MarksState = { error?: string; done?: string; downloadHref?: string };

/**
 * Corrects a section's marks in the paper's own document, as the person says,
 * then builds again so the paper is read from the corrected file (D68).
 */
export async function correctMarksAction(_previous: MarksState, formData: FormData): Promise<MarksState> {
  const session = await requirePermission("qualification:manage");
  const qualificationId = String(formData.get("qualificationId") ?? "");
  const paperId = String(formData.get("paperId") ?? "");
  const sectionIndex = Number(formData.get("sectionIndex") ?? -1);
  const which = String(formData.get("which") ?? "");
  const total = Number(formData.get("total") ?? NaN);
  const items = formData.getAll("item").map((value) => Number(String(value).replace(",", ".")));
  try {
    const result = await correctPaperMarks(session, paperId, {
      sectionIndex,
      ...(which === "total" ? { total } : { items }),
      reason: String(formData.get("reason") ?? ""),
    });
    await buildQualification(session, qualificationId);
    revalidatePath(`/qualifications/${qualificationId}`);
    revalidatePath(`/qualifications/${qualificationId}/verify`);
    return said({
      done: `Corrected in ${result.filename} and read again. Your own copy is unchanged: download the corrected file to keep it.`,
      downloadHref: `/api/programme-documents/${result.documentId}`,
    });
  } catch (error) {
    if (error instanceof MarkCorrectionError || error instanceof DocumentCorrectionError) return said({ error: error.message });
    if (error instanceof PermissionDeniedError) return said({ error: "Your role does not allow that." });
    throw error;
  }
}

/** Accepts a finding as it is, with the reason, logged (D62). */
export async function acceptFindingAction(_previous: VerifyState, formData: FormData): Promise<VerifyState> {
  const session = await requirePermission("course:publish");
  const qualificationId = String(formData.get("qualificationId") ?? "");
  const result = await acceptFinding(session, qualificationId, String(formData.get("findingKey") ?? ""), String(formData.get("reason") ?? ""));
  if (!result.ok) return said({ error: result.error });
  revalidatePath(`/qualifications/${qualificationId}`);
  revalidatePath(`/qualifications/${qualificationId}/verify`);
  return said({ notice: "Accepted. The reason is kept with the programme." });
}

/** Withdraws an acceptance, so the finding holds the programme back again. */
export async function withdrawAcceptanceAction(_previous: VerifyState, formData: FormData): Promise<VerifyState> {
  const session = await requirePermission("course:publish");
  const qualificationId = String(formData.get("qualificationId") ?? "");
  await withdrawAcceptance(session, qualificationId, String(formData.get("findingKey") ?? ""));
  revalidatePath(`/qualifications/${qualificationId}`);
  revalidatePath(`/qualifications/${qualificationId}/verify`);
  return said({ notice: "Withdrawn." });
}

/** "I have checked it" (Roland, 3 December 2026): the step before Make it live. */
export async function confirmCheckedAction(_previous: VerifyState, formData: FormData): Promise<VerifyState> {
  const session = await requirePermission("course:publish");
  const qualificationId = String(formData.get("qualificationId") ?? "");
  try {
    const result = await confirmChecked(session, qualificationId);
    if (!result.ok) return said({ error: result.error });
  } catch (error) {
    if (error instanceof PermissionDeniedError) return said({ error: "Your role does not allow that." });
    throw error;
  }
  revalidatePath(`/qualifications/${qualificationId}`, "layout");
  return {};
}

/** The one act that makes a built qualification live, or says what holds it back. */
export async function verifyQualificationAction(_previous: VerifyState, formData: FormData): Promise<VerifyState> {
  const session = await requirePermission("course:publish");
  const qualificationId = String(formData.get("qualificationId") ?? "");
  try {
    const result = await verifyAndPublish(session, qualificationId);
    revalidatePath(`/qualifications/${qualificationId}`);
    revalidatePath(`/qualifications/${qualificationId}/verify`);
    revalidatePath("/courses");
    if (!result.ok) {
      return said({
        error: "Nothing was made live. Correct these first:",
        problems: result.blocking.map((finding) => finding.what),
      });
    }
    return said({ notice: "Verified and live. Learners can now be enrolled on its study units." });
  } catch (error) {
    if (error instanceof PermissionDeniedError) return said({ error: "Your role does not allow that." });
    throw error;
  }
}
