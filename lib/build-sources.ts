import { asc, eq } from "drizzle-orm";
import { withTenant } from "@/db/client";
import { programmeDocuments, studyUnits } from "@/db/schema";
import { assertSessionCan, type AuthenticatedSession } from "./session";

export type BuildSource = {
  id: string;
  filename: string;
  studyUnitCode: string | null;
  filedAt: Date;
};

/**
 * The files a build reads, shown before "Build again" runs (D78, 2 December
 * 2026). Roland: "Build again" should ask for the folder or file to build
 * from, instead of just building. The build reads the documents already filed
 * against the qualification, so the person sees exactly those, with the date
 * each was filed, and chooses between building from them and uploading the
 * folder again first.
 *
 * Current versions only: a corrected document replaces the one it supersedes,
 * as the build itself does (D67).
 */
export async function buildSources(session: AuthenticatedSession, qualificationId: string): Promise<BuildSource[]> {
  assertSessionCan(session, "course:author");
  return withTenant(session.organisationId, async (tx) => {
    const rows = await tx
      .select({
        id: programmeDocuments.id,
        filename: programmeDocuments.filename,
        studyUnitCode: studyUnits.code,
        filedAt: programmeDocuments.createdAt,
        supersedesId: programmeDocuments.supersedesId,
      })
      .from(programmeDocuments)
      .leftJoin(studyUnits, eq(studyUnits.id, programmeDocuments.studyUnitId))
      .where(eq(programmeDocuments.qualificationId, qualificationId))
      .orderBy(asc(studyUnits.code), asc(programmeDocuments.filename));
    const replaced = new Set(rows.map((row) => row.supersedesId).filter(Boolean));
    return rows
      .filter((row) => !replaced.has(row.id))
      .map(({ id, filename, studyUnitCode, filedAt }) => ({ id, filename, studyUnitCode, filedAt }));
  });
}
