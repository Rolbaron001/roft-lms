"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requirePermission, said } from "@/lib/request";
import { DocumentRemovalError, removeProgrammeDocument } from "@/lib/document-removal";
import { DocumentCorrectionError, uploadCorrectedVersion } from "@/lib/document-correction";
import { UploadError } from "@/lib/uploads";
import { ProgrammeDocumentError } from "@/lib/programme-documents";
import type { LibraryCategory } from "@/lib/records";

export type RemoveState = { error?: string };
export type CorrectState = { error?: string; done?: string; buildHref?: string };

/** Takes in a corrected version of the document, replacing it (D67). */
export async function correctDocumentAction(_previous: CorrectState, formData: FormData): Promise<CorrectState> {
  const session = await requirePermission("qualification:manage");
  const documentId = String(formData.get("documentId") ?? "");
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return said({ error: "Choose the corrected file." });
  try {
    const result = await uploadCorrectedVersion(session, documentId, { filename: file.name, bytes: new Uint8Array(await file.arrayBuffer()) });
    if (result.qualificationId) {
      revalidatePath(`/qualifications/${result.qualificationId}`);
      revalidatePath(`/qualifications/${result.qualificationId}/verify`);
    }
    if (result.unchanged) return said({ error: "That is the same file as the one already filed. Nothing was changed." });
    return said({
      done: "The corrected version is filed in place of this one. Select Build again on Check and make live to read it.",
      buildHref: result.qualificationId ? `/qualifications/${result.qualificationId}/verify` : undefined,
    });
  } catch (error) {
    if (error instanceof DocumentCorrectionError || error instanceof UploadError || error instanceof ProgrammeDocumentError) return said({ error: error.message });
    throw error;
  }
}

/** Takes one document off its programme, optionally keeping it in the Library (D63). */
export async function removeDocumentAction(_previous: RemoveState, formData: FormData): Promise<RemoveState> {
  const session = await requirePermission("qualification:manage");
  const documentId = String(formData.get("documentId") ?? "");
  const keep = String(formData.get("keepInLibraryAs") ?? "");
  let qualificationId: string | null = null;
  try {
    const result = await removeProgrammeDocument(session, documentId, {
      reason: String(formData.get("reason") ?? ""),
      keepInLibraryAs: keep ? (keep as LibraryCategory) : null,
    });
    qualificationId = result.qualificationId;
  } catch (error) {
    if (error instanceof DocumentRemovalError) return said({ error: error.message });
    throw error;
  }
  if (qualificationId) {
    revalidatePath(`/qualifications/${qualificationId}`);
    revalidatePath(`/qualifications/${qualificationId}/verify`);
    redirect(`/qualifications/${qualificationId}#documents`);
  }
  redirect("/qualifications");
}
