/**
 * A programme's files in the LMS, in its filing system (Roland, 17 December
 * 2026: "this filing system must be visible and usable from the actual
 * Programme ... once it has already been uploaded (moved) from the Studio
 * into the LMS ... same download checkbox etc").
 *
 * The current version of every document filed against the qualification, its
 * study units or its modules, filed by lib/programme-filing.ts exactly as the
 * studio files them. Marked documents go to the holding folder; an edited one
 * comes back as a corrected version (lib/document-correction.ts), so the
 * earlier one stays in the record and Build again reads the new one.
 */
import { and, eq, inArray, or, sql } from "drizzle-orm";
import { withTenant } from "@/db/client";
import { curriculumModules, programmeDocuments, qualifications, studyUnits } from "@/db/schema";
import { DocumentCorrectionError, uploadCorrectedVersion } from "./document-correction";
import { fileTree, type FilingFolder } from "./programme-filing";
import { assertSessionCan, type AuthenticatedSession } from "./session";

/** The regulator's own documents, filed apart from what the provider wrote. */
const REGULATOR_KINDS = new Set(["qualification_document", "curriculum_document", "assessment_specification"]);

export type ProgrammeFile = {
  id: string;
  filename: string;
  title: string;
  kind: string;
  mimeType: string;
  pdf: boolean;
  markedAt: Date | null;
};

/** The qualification's title and its current documents, or null if it is not this tenant's. */
export async function programmeFiles(session: AuthenticatedSession, qualificationId: string): Promise<{ title: string; saqaId: string | null; files: ProgrammeFile[]; tree: FilingFolder[] } | null> {
  assertSessionCan(session, "qualification:manage");
  return withTenant(session.organisationId, async (tx) => {
    const [qualification] = await tx.select({ title: qualifications.title, saqaId: qualifications.saqaId }).from(qualifications).where(eq(qualifications.id, qualificationId));
    if (!qualification) return null;
    const units = tx.select({ id: studyUnits.id }).from(studyUnits).where(eq(studyUnits.qualificationId, qualificationId));
    const modules = tx.select({ id: curriculumModules.id }).from(curriculumModules).where(eq(curriculumModules.qualificationId, qualificationId));
    const rows = await tx
      .select({
        id: programmeDocuments.id,
        filename: programmeDocuments.filename,
        title: programmeDocuments.title,
        kind: programmeDocuments.kind,
        mimeType: programmeDocuments.mimeType,
        pdfStorageKey: programmeDocuments.pdfStorageKey,
        markedAt: programmeDocuments.markedAt,
        unitCode: studyUnits.code,
      })
      .from(programmeDocuments)
      .leftJoin(studyUnits, eq(studyUnits.id, programmeDocuments.studyUnitId))
      .where(
        and(
          or(eq(programmeDocuments.qualificationId, qualificationId), inArray(programmeDocuments.studyUnitId, units), inArray(programmeDocuments.curriculumModuleId, modules)),
          // Only the current version: one replaced by a correction is in the record, not the files.
          sql`not exists (select 1 from programme_documents later where later.supersedes_id = ${programmeDocuments.id})`,
        ),
      );
    const files = rows.map((r) => ({ id: r.id, filename: r.filename, title: r.title, kind: r.kind, mimeType: r.mimeType, pdf: Boolean(r.pdfStorageKey), markedAt: r.markedAt }));
    // Filed by what the LMS knows first (its study unit and kind), then by the name.
    const unitOf = new Map(rows.map((r) => [r.id, r.unitCode]));
    const tree = fileTree(files.map((f) => ({ id: f.id, path: f.filename, kind: REGULATOR_KINDS.has(f.kind) ? "source" : f.kind, unit: unitOf.get(f.id) ?? null })));
    return { title: qualification.title, saqaId: qualification.saqaId, files, tree };
  });
}

/** Marks a document of this qualification for editing, or takes the mark off. */
export async function markProgrammeFile(session: AuthenticatedSession, qualificationId: string, documentId: string, marked: boolean) {
  const found = await programmeFiles(session, qualificationId);
  if (!found?.files.some((f) => f.id === documentId)) throw new DocumentCorrectionError("That document is not one of this programme's.");
  await withTenant(session.organisationId, (tx) =>
    tx
      .update(programmeDocuments)
      .set(marked ? { markedAt: new Date(), markedById: session.userId } : { markedAt: null, markedById: null })
      .where(eq(programmeDocuments.id, documentId)),
  );
}

export type TakenBack = { replaced: string[]; unchanged: string[]; refused: string[] };

/**
 * Takes edited copies back, each as a corrected version of its document. The
 * file must keep its type; one that did not change replaces nothing and keeps
 * its mark.
 */
export async function takeBackProgrammeFiles(session: AuthenticatedSession, qualificationId: string, uploads: { fileId: string; name: string; bytes: Uint8Array }[]): Promise<TakenBack> {
  const found = await programmeFiles(session, qualificationId);
  if (!found) throw new DocumentCorrectionError("That programme was not found.");
  const result: TakenBack = { replaced: [], unchanged: [], refused: [] };
  const extension = (n: string) => n.split(".").pop()?.toLowerCase();
  for (const upload of uploads) {
    const file = found.files.find((f) => f.id === upload.fileId);
    if (!file || extension(upload.name) !== extension(file.filename) || upload.bytes.byteLength === 0) {
      result.refused.push(upload.name);
      continue;
    }
    try {
      const done = await uploadCorrectedVersion(session, file.id, { filename: file.filename, bytes: upload.bytes });
      (done.unchanged ? result.unchanged : result.replaced).push(file.filename);
    } catch (error) {
      if (error instanceof DocumentCorrectionError) result.refused.push(`${file.filename} (${error.message})`);
      else throw error;
    }
  }
  return result;
}

/** How many documents of this qualification are marked, for its page. */
export async function markedCount(session: AuthenticatedSession, qualificationId: string): Promise<number> {
  const found = await programmeFiles(session, qualificationId);
  return found?.files.filter((f) => f.markedAt).length ?? 0;
}
