import { requireSession } from "@/lib/request";
import { ChecklistError, readChecklistFile } from "@/lib/cohort-checklist";
import { PermissionDeniedError } from "@/lib/rbac";

/**
 * Downloads a document provided on a cohort's evidentiary checklist (D130),
 * for staff or for the cohort contact whose checklist it is. Under /checklist
 * so that a cohort contact, who may open nothing else, can reach it. Always as
 * an attachment: it comes from outside the platform.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ checklistId: string; fileId: string }> }) {
  const { checklistId, fileId } = await params;
  const session = await requireSession();
  try {
    const file = await readChecklistFile(session, checklistId, fileId);
    return new Response(new Uint8Array(file.bytes), {
      headers: {
        "content-type": file.mimeType,
        "content-disposition": `attachment; filename="${file.filename.replace(/["\\]/g, "")}"`,
        "content-length": String(file.bytes.byteLength),
        "cache-control": "private, no-store",
        "x-content-type-options": "nosniff",
      },
    });
  } catch (error) {
    if (error instanceof ChecklistError || error instanceof PermissionDeniedError) {
      return new Response(error.message, { status: 404 });
    }
    throw error;
  }
}
