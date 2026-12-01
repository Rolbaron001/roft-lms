/**
 * A corrected version of one document, taken in without reloading the whole
 * programme (job sheet D67, 1 December 2026).
 *
 * Heidi corrected 121151 SU5 Workbook 1 (Part D's marks added up to 24 against
 * a stated 20) in the shared drive, and the platform went on reading the copy
 * it had been given; the only way round it was to delete and reload the whole
 * qualification. Now the corrected file is uploaded on the document's own
 * page: it is filed in the same place, as the same kind, replacing the earlier
 * one (kept in the record), whatever the new file is called, and keeps the
 * guide and study units confirmed for it on the programme map. Build again
 * then reads it in place of the earlier paper (lib/qualification-build.ts).
 */
import { and, eq, ne } from "drizzle-orm";
import { withTenant } from "@/db/client";
import { programmeDocuments } from "@/db/schema";
import { recordAudit } from "./audit";
import { uploadProgrammeDocument } from "./programme-documents";
import { assertSessionCan, type AuthenticatedSession } from "./session";

export class DocumentCorrectionError extends Error {}

export async function uploadCorrectedVersion(
  session: AuthenticatedSession,
  documentId: string,
  file: { filename: string; bytes: Uint8Array },
): Promise<{ id: string; qualificationId: string | null; unchanged: boolean }> {
  assertSessionCan(session, "qualification:manage");

  const [earlier] = await withTenant(session.organisationId, (tx) => tx.select().from(programmeDocuments).where(eq(programmeDocuments.id, documentId)));
  if (!earlier) throw new DocumentCorrectionError("That document was not found.");
  const [later] = await withTenant(session.organisationId, (tx) =>
    tx.select({ id: programmeDocuments.id }).from(programmeDocuments).where(eq(programmeDocuments.supersedesId, documentId)).limit(1),
  );
  if (later) throw new DocumentCorrectionError("A later version of this document has already been uploaded. Correct that one instead.");

  // Filed where the earlier one is: its study unit, or else what it belongs to.
  const scope = earlier.studyUnitId
    ? { studyUnitId: earlier.studyUnitId }
    : earlier.qualificationId
      ? { qualificationId: earlier.qualificationId }
      : earlier.curriculumModuleId
        ? { curriculumModuleId: earlier.curriculumModuleId }
        : earlier.courseId
          ? { courseId: earlier.courseId }
          : earlier.learningPathId
            ? { learningPathId: earlier.learningPathId }
            : null;
  if (!scope) throw new DocumentCorrectionError("That document is not filed with anything that can take a corrected version.");

  const uploaded = await uploadProgrammeDocument(session, { kind: earlier.kind, title: earlier.title, ...scope }, file);
  // The very same file uploaded again: nothing to replace.
  if (uploaded.id === earlier.id) return { id: earlier.id, qualificationId: earlier.qualificationId, unchanged: true };

  await withTenant(session.organisationId, async (tx) => {
    // It replaces this document, whatever its contents made of its kind or title.
    await tx
      .update(programmeDocuments)
      .set({
        supersedesId: earlier.id,
        // What was confirmed for the earlier one on the programme map (D60).
        guideDocumentId: earlier.guideDocumentId,
        alsoStudyUnits: earlier.alsoStudyUnits,
      })
      .where(eq(programmeDocuments.id, uploaded.id));
    // A paper marked with the earlier version, when it is a guide, is marked with this one.
    await tx
      .update(programmeDocuments)
      .set({ guideDocumentId: uploaded.id })
      .where(and(eq(programmeDocuments.guideDocumentId, earlier.id), ne(programmeDocuments.id, uploaded.id)));
    await recordAudit(tx, {
      organisationId: session.organisationId,
      actorId: session.userId,
      action: "programme_document.corrected",
      entityType: "programme_document",
      entityId: uploaded.id,
      before: { documentId: earlier.id, filename: earlier.filename },
      after: { filename: file.filename },
    });
  });
  return { id: uploaded.id, qualificationId: earlier.qualificationId, unchanged: false };
}
