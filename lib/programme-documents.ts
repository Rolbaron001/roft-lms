import { and, desc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { withTenant } from "@/db/client";
import {
  curriculumModules,
  programmeDocuments,
  qualifications,
  studyUnits,
  users,
} from "@/db/schema";
import { detectMedia, describeSize, SIZE_LIMITS } from "./media";
import { buildStorageKey, getObject, putObject } from "./storage";
import { inProviderFonts } from "./document-fonts";
import { documentLine } from "./document-style";
import { inProviderStyle } from "./document-look";
import { describeScan, readScans } from "./document-scans";
import {
  readDocxText,
  readPdfText,
  readPptxText,
  readXlsxSheets,
  OfficeReadError,
} from "./office";
import { AlignmentMatrixError, importAlignmentMatrix, type MatrixImportSummary } from "./alignment-matrix";
import { convertInBackground, isDeck } from "./slides-to-pdf";
import {
  looksLikeAlignmentDocument,
  readAlignmentDocument,
} from "./alignment-document";
import {
  applyAlignmentDocument,
  type AlignmentApplied,
} from "./study-unit-alignment";
import { recordAudit } from "./audit";
import { assertSessionCan, type AuthenticatedSession } from "./session";
import { modulesOfCondition } from "./part-qualifications";

/**
 * The programme document library.
 *
 * A provider's learning material is written in Word and Excel and always
 * will be: handbooks, workbooks, marking memoranda and workplace sign-off
 * sheets are print artefacts that a facilitator annotates and a moderator
 * marks up by hand. Trying to author them in a web form would produce worse
 * documents and a tool nobody uses.
 *
 * What the platform is for is holding the authoritative copy — attached to the
 * part of the curriculum it serves, at a known version, hashed so it can be
 * proved unchanged — and reading the ones that carry structure so they fill
 * the platform rather than sitting in it. Today that means the alignment
 * matrix; the rest are held, searchable, and downloadable.
 */

export class ProgrammeDocumentError extends Error {
  constructor(
    message: string,
    public readonly code: "not_found" | "rejected" | "too_large" | "unreadable",
  ) {
    super(message);
    this.name = "ProgrammeDocumentError";
  }
}

export const DOCUMENT_KINDS = [
  "qualification_document",
  "curriculum_document",
  "assessment_specification",
  "alignment_matrix",
  "learner_handbook",
  "theory_guide",
  "workbook",
  "workbook_memorandum",
  "summative_assessment",
  "summative_memorandum",
  "workplace_signoff",
  "workplace_coach_guide",
  "workplace_agreement",
  "learning_programme_guide",
  "facilitation_plan",
  "rollout_schedule",
  "induction",
  "learning_roadmap",
  "moderation_report",
  "other",
] as const;

export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

export const DOCUMENT_KIND_LABELS: Record<DocumentKind, string> = {
  qualification_document: "SAQA qualification document",
  curriculum_document: "Curriculum document",
  assessment_specification: "Assessment specification",
  alignment_matrix: "Curriculum alignment matrix",
  learner_handbook: "Learner handbook",
  theory_guide: "Theory guide",
  workbook: "Workbook",
  workbook_memorandum: "Workbook marking memorandum",
  summative_assessment: "Summative assessment",
  summative_memorandum: "Summative marking memorandum",
  workplace_signoff: "Workplace sign-off sheet",
  workplace_coach_guide: "Workplace coach guide",
  workplace_agreement: "Workplace experience agreement",
  learning_programme_guide: "Learning programme guide",
  facilitation_plan: "Facilitation plan",
  rollout_schedule: "Roll-out schedule",
  induction: "Induction pack",
  learning_roadmap: "Learning roadmap",
  moderation_report: "Moderation report",
  other: "Other document",
};

/**
 * Memoranda hold the answers. A learner who can download one has been handed
 * the assessment, so they are marked here and the download path refuses them
 * to anybody without the right to assess.
 */
/**
 * The kinds that are material somebody learns or is assessed from.
 *
 * Named positively, one by one, rather than as "everything that is not a
 * source document". The exclusion version lasted an hour: it listed the three
 * documents a qualification is built from, so uploading the alignment matrix -
 * which is structure, not teaching - marked a qualification's material
 * complete on the strength of one spreadsheet. Roland saw "3 of 3 done" having
 * uploaded exactly one file and said, correctly, that it could not be true.
 *
 * A list of what counts has to be edited when a new kind is added, which is
 * the point: a new kind of document is not teaching material until somebody
 * says it is. The exclusion list failed silently in the other direction.
 */
export const TEACHING_KINDS = new Set<DocumentKind>([
  "learner_handbook",
  "theory_guide",
  "workbook",
  "workbook_memorandum",
  "summative_assessment",
  "summative_memorandum",
  "workplace_signoff",
  "workplace_coach_guide",
  "learning_programme_guide",
  "facilitation_plan",
  "induction",
]);

export const RESTRICTED_TO_ASSESSORS = new Set<DocumentKind>([
  "workbook_memorandum",
  "summative_memorandum",
  // A moderator's report on the programme is for staff, never for learners.
  "moderation_report",
  "summative_assessment",
]);

/**
 * Documents that are never a step on a learner's path.
 *
 * The three kept from learners, and three more written for staff: the
 * alignment matrix, which plans how the curriculum is delivered; the
 * facilitation plan, which is the facilitator's; and the workplace coach's
 * guide, which is the coach's. A learner may be entitled to read some of
 * these, but none is something a learner works through. Found on
 * 26 September, when SU1's step editor offered the alignment document.
 */
export const NOT_A_LEARNER_STEP = new Set<DocumentKind>([
  ...RESTRICTED_TO_ASSESSORS,
  "alignment_matrix",
  "facilitation_plan",
  "workplace_coach_guide",
]);

export const documentInput = z.object({
  kind: z.enum(DOCUMENT_KINDS),
  title: z.string().trim().min(2).max(300),
  version: z.string().trim().max(50).optional(),
  qualificationId: z.string().uuid().optional(),
  studyUnitId: z.string().uuid().optional(),
  curriculumModuleId: z.string().uuid().optional(),
  courseId: z.string().uuid().optional(),
  learningPathId: z.string().uuid().optional(),
});

export type DocumentInput = z.input<typeof documentInput>;

/**
 * Pulls readable text out of a file so it can be searched later, and so a
 * curriculum can be transcribed from the document rather than from a printout
 * beside the keyboard.
 *
 * Word, Excel and PDF. A file that cannot be read is still worth keeping: the
 * upload succeeds and the text is null, which is the truth. What it must not
 * do is be quiet about it — a scanned PDF files perfectly and then helps with
 * nothing, and the person who uploaded it is the only one who can go and find
 * a digital copy.
 */
async function extractText(
  bytes: Uint8Array,
  mimeType: string,
): Promise<{ text: string | null; notice?: string }> {
  try {
    if (mimeType.includes("wordprocessingml")) {
      return { text: readDocxText(bytes).slice(0, 500_000) };
    }

    if (mimeType.includes("presentationml")) {
      return { text: readPptxText(bytes).slice(0, 500_000) };
    }

    if (mimeType.includes("spreadsheetml")) {
      return {
        text: readXlsxSheets(bytes)
          .map(
            (sheet) =>
              `${sheet.name}\n${sheet.rows.map((row) => row.join("\t")).join("\n")}`,
          )
          .join("\n\n")
          .slice(0, 500_000),
      };
    }

    if (mimeType.includes("pdf")) {
      const pdf = await readPdfText(bytes);

      return { text: pdf.text.length > 0 ? pdf.text.slice(0, 500_000) : null };
    }
  } catch (error) {
    if (!(error instanceof OfficeReadError)) throw error;
    // The reader's own words: they say which file and why, which a caller
    // cannot reconstruct from a null.
    return { text: null, notice: error.message };
  }

  return { text: null };
}

export async function uploadProgrammeDocument(
  session: AuthenticatedSession,
  input: DocumentInput,
  file: { filename: string; bytes: Uint8Array },
): Promise<{
  id: string;
  matrix?: MatrixImportSummary;
  alignment?: AlignmentApplied;
  notice?: string;
  /** What it was filed as, which is not always what was chosen. */
  kind: DocumentKind;
  /** True when the contents overrode the choice. Always reported. */
  reclassified?: boolean;
}> {
  assertSessionCan(session, "qualification:manage");
  const parsed = documentInput.parse(input);

  const scopes = [
    parsed.qualificationId,
    parsed.studyUnitId,
    parsed.curriculumModuleId,
    parsed.courseId,
    parsed.learningPathId,
  ].filter(Boolean);

  if (scopes.length !== 1) {
    throw new ProgrammeDocumentError(
      "Attach the document to exactly one of a qualification, a study unit, a module, a course or a programme.",
      "rejected",
    );
  }

  // In the provider's own faces before anything else: serif fonts out (Heidi,
  // 18 December 2026; lib/document-fonts.ts). Checked, hashed and filed as converted.
  file = { ...file, bytes: (await inProviderFonts(session.organisationId, file.filename, file.bytes)).bytes };
  // Then in the provider's Learning Material style, where it has one (Roland
  // and Heidi, 22 December 2026; lib/document-style.ts).
  file = { ...file, bytes: (await inProviderStyle(session.organisationId, file.filename, file.bytes, documentLine(file.filename))).bytes };

  const detected = detectMedia(file.bytes, file.filename);
  if (!detected.ok) {
    throw new ProgrammeDocumentError(detected.reason, "rejected");
  }

  const limit = SIZE_LIMITS[detected.kind];
  if (file.bytes.byteLength > limit) {
    throw new ProgrammeDocumentError(
      `That ${detected.label.toLowerCase()} is ${describeSize(file.bytes.byteLength)}. The limit for this kind of file is ${describeSize(limit)}.`,
      "too_large",
    );
  }

  // Read before storing. An alignment matrix that cannot be understood should
  // fail the upload rather than land in the library looking imported.
  // A scan is transcribed first (24 December 2026). One that could not be is
  // filed all the same and the notice says what to do about it.
  const [scan] = await readScans(session, [file]);
  const { text: extractedText, notice: unreadable } = await extractText(
    file.bytes,
    detected.mimeType,
  );
  const notice = scan ? describeScan(scan) : unreadable;

  /*
   * What the file is, decided by what is in it rather than by the dropdown.
   *
   * Roland, 20 September: "Uploading the alignment document still doesn't
   * work. The document is uploaded but nothing seems to happen from it."
   *
   * It had been filed and nothing more, because the reading below was gated on
   * the kind somebody chose in a select whose first option - and so its
   * default - is "SAQA qualification document". The pointer on the screen said
   * to set the kind to Curriculum Alignment Matrix; leaving it as it came was
   * a single missed click, it produced no error, and the only sign was a
   * progress map that still said study units were outstanding.
   *
   * This file already held the right principle two hundred lines down - "the
   * platform decides by what a document contains rather than by what it is
   * called" - and applied it only *inside* the alignment branch, to tell the
   * spreadsheet from the Word table. Applying it to reach the branch at all is
   * the same rule one step earlier.
   *
   * The test is deliberately narrow: the text must name a numbered study unit
   * and a numbered ELO, and the reader must then find at least one study unit
   * with modules under it. A theory guide mentioning "Study Unit 1" does not
   * qualify. And the correction is reported, never silent - see the returned
   * `reclassified`.
   */
  let kind = parsed.kind;
  let reclassified = false;

  // The reader refuses (throws) a document with no study units in it, which
  // is the answer "this is not one", not a failure of the upload. Found 5
  // October 2026: SU1's theory guide names "Study Unit 1" and "ELO 1", passed
  // the first test, and then could not be uploaded at all.
  const readsAsAlignment = (text: string) => {
    try {
      return readAlignmentDocument(text).studyUnits.some((unit) => unit.moduleCodes.length > 0);
    } catch {
      return false;
    }
  };
  if (
    kind !== "alignment_matrix" &&
    extractedText &&
    looksLikeAlignmentDocument(extractedText) &&
    readsAsAlignment(extractedText)
  ) {
    kind = "alignment_matrix";
    reclassified = true;
  }

  const key = buildStorageKey(
    session.organisationId,
    kind,
    file.filename,
    "programme",
  );
  const stored = await putObject(key, file.bytes, detected.mimeType);

  const id = await withTenant(session.organisationId, async (tx) => {
    // Resolving the owning qualification for a study unit or module, so the
    // library can be listed by qualification whatever the document hangs off.
    let qualificationId = parsed.qualificationId ?? null;

    if (!qualificationId && parsed.studyUnitId) {
      const [unit] = await tx
        .select({ qualificationId: studyUnits.qualificationId })
        .from(studyUnits)
        .where(eq(studyUnits.id, parsed.studyUnitId));
      if (!unit) {
        throw new ProgrammeDocumentError("Study unit not found.", "not_found");
      }
      qualificationId = unit.qualificationId;
    }

    if (!qualificationId && parsed.curriculumModuleId) {
      const [curriculumModule] = await tx
        .select({ qualificationId: curriculumModules.qualificationId })
        .from(curriculumModules)
        .where(eq(curriculumModules.id, parsed.curriculumModuleId));
      if (!curriculumModule) {
        throw new ProgrammeDocumentError("Module not found.", "not_found");
      }
      qualificationId = curriculumModule.qualificationId;
    }

    /*
     * The identical file, already filed.
     *
     * Superseding below is for a *new* version of a document; the same bytes
     * again are not a new version. Curiosa's folder carries their three base
     * documents inside it as well as beside it, so importing the qualification
     * from its documents and then importing the folder filed each of them
     * twice - two curriculum documents, two qualification documents, one of
     * each of them a copy of the other with no way to tell which.
     *
     * Matched on the digest rather than the name, because the same file under
     * two names is still the same file, and a different file under the same
     * name is not.
     */
    const [same] = await tx
      .select({ id: programmeDocuments.id })
      .from(programmeDocuments)
      .where(
        and(
          eq(programmeDocuments.sha256, stored.sha256),
          qualificationId
            ? eq(programmeDocuments.qualificationId, qualificationId)
            : isNull(programmeDocuments.qualificationId),
        ),
      )
      .limit(1);

    if (same) return same.id;

    // Supersedes the previous document of the same kind and title, so the
    // library shows the current one and the chain back is still there.
    const [previous] = await tx
      .select({ id: programmeDocuments.id })
      .from(programmeDocuments)
      .where(
        and(
          // The kind it is being filed as, not the one that was chosen. A
          // document whose kind the contents corrected would otherwise look
          // for its predecessor under a kind it is not, and supersede nothing.
          eq(programmeDocuments.kind, kind),
          eq(programmeDocuments.title, parsed.title),
        ),
      )
      .orderBy(desc(programmeDocuments.createdAt))
      .limit(1);

    const [created] = await tx
      .insert(programmeDocuments)
      .values({
        organisationId: session.organisationId,
        qualificationId,
        studyUnitId: parsed.studyUnitId ?? null,
        curriculumModuleId: parsed.curriculumModuleId ?? null,
        courseId: parsed.courseId ?? null,
        learningPathId: parsed.learningPathId ?? null,
        kind,
        title: parsed.title,
        version: parsed.version ?? null,
        filename: file.filename,
        storageKey: stored.storageKey,
        mimeType: detected.mimeType,
        sizeBytes: stored.sizeBytes,
        sha256: stored.sha256,
        extractedText,
        uploadedById: session.userId,
        supersedesId: previous?.id ?? null,
      })
      .returning({ id: programmeDocuments.id });

    await recordAudit(tx, {
      organisationId: session.organisationId,
      actorId: session.userId,
      actorRole: session.roles[0],
      action: "programme_document.uploaded",
      entityType: "programme_document",
      entityId: created.id,
      after: {
        kind: parsed.kind,
        title: parsed.title,
        version: parsed.version ?? null,
        filename: file.filename,
        sha256: stored.sha256,
        supersedes: previous?.id ?? null,
      },
    });

    return created.id;
  });

  /*
   * An alignment document is not just filed: it is read, and what it says
   * about the qualification is recorded. That is the whole point of accepting
   * it.
   *
   * Two quite different documents are called "alignment" by the people who
   * write them, and the platform decides by what a document contains rather
   * than by what it is called.
   *
   * The Curriculum Alignment Matrix is a spreadsheet, one row per curriculum
   * line, saying what teaches and tests it. The alignment document proper —
   * Curiosa's is a Word table — is the level above: which modules belong to
   * which study unit, and which Exit Level Outcome they serve. Roland put that
   * second one "almost on the same level as the 3 base documents", and he is
   * right, because it carries the one thing no other document does. A
   * curriculum publishes modules and says nothing about study units, since
   * grouping them is the provider's own decision.
   */
  let matrix: MatrixImportSummary | undefined;
  let alignment: AlignmentApplied | undefined;

  if (kind === "alignment_matrix") {
    const target = parsed.qualificationId;
    if (target) {
      if (extractedText && looksLikeAlignmentDocument(extractedText)) {
        alignment = await applyAlignmentDocument(session, target, extractedText);
      } else {
        /*
         * A matrix for another programme is said plainly: SP-260508's folder
         * held "CA LD_Advisor_Alignment_Matrix.docx", which maps curriculum
         * 242401002, not the RPL Advisor's 900537 (19 November 2026).
         */
        const [own] = await withTenant(session.organisationId, (tx) =>
          tx.select({ code: qualifications.curriculumCode, saqaId: qualifications.saqaId }).from(qualifications).where(eq(qualifications.id, target)),
        );
        const foreign = foreignCurriculum(extractedText ?? "", own?.code ?? null, [own?.saqaId ?? null]);
        if (foreign) {
          throw new AlignmentMatrixError(
            `This matrix maps curriculum ${foreign}, not this programme's ${own?.code}. It is filed and is not used for this programme. Check whether it belongs in this folder.`,
          );
        }
        try {
          matrix = await importAlignmentMatrix(session, target, file.bytes);
        } catch (error) {
          // A Word matrix whose tables do not map curriculum lines to
          // criteria is still filed and searchable. The user is not asked to
          // convert it (Roland, 19 November 2026).
          if (!(error instanceof AlignmentMatrixError && /\.docx$/i.test(file.filename))) throw error;
        }
      }
    }
  }

  // A deck is turned into a PDF in the background, one at a time; the upload
  // does not wait for it and is not affected if it fails (D56).
  if (isDeck(file.filename, null)) convertInBackground(session, id);

  return { id, matrix, alignment, notice, kind, reclassified };
}

/**
 * Who may see an assessor guide or a summative: an assessor, and whoever
 * both manages the qualification and writes its assessments (the provider's
 * administrator). Heidi and Roland, 5 October 2026: the guides were filed and
 * nowhere to be seen, because only an assessor was shown them. An instructor,
 * a facilitator and a learner still are not.
 */
/**
 * The curriculum a matrix names, when it is not this programme's: curriculum
 * codes written before module codes ("242401002-KM-01"), compared by their
 * digits with the programme's own ("900537-000-00-00"). Null when the matrix
 * names this programme, names none, or the programme has no code.
 *
 * A document that names the programme itself, by its own curriculum code
 * written out or its programme ID ("SP-220320"), is the programme's whatever
 * its module codes say. A skills programme or part qualification takes its
 * modules from a parent qualification and keeps the parent's code in their
 * names: SP-220320 (curriculum 900096-000-00-00) is made of 242401001-KM-05,
 * -PM-06 and -WM-06, and its alignment document was wrongly asked about as
 * another programme's (Roland, 25 November 2026).
 */
export function foreignCurriculum(text: string, ownCode: string | null, ownIds: (string | null)[] = []): string | null {
  const own = (ownCode ?? "").replace(/\D/g, "").slice(0, 9);
  if (own.length < 6) return null;
  const named = new Set(Array.from(text.matchAll(/\b(\d{6})-?(\d{3})-?(?:KM|PM|WM)\b/g)).map((match) => `${match[1]}${match[2]}`));
  if (named.size === 0 || named.has(own)) return null;
  if (namesItself(text, ownCode, ownIds)) return null;
  return [...named][0];
}

/**
 * Whether the text names the programme: its curriculum code in full
 * ("900096-000-00-00", hyphens optional), or an identifier with letters in it
 * ("SP-220320"). A bare number such as a SAQA ID is not looked for, since
 * a number of that length can appear in a document for other reasons.
 */
function namesItself(text: string, ownCode: string | null, ownIds: (string | null)[]): boolean {
  const flat = text.replace(/[\s\-‐-―]/g, "").toUpperCase();
  const code = (ownCode ?? "").replace(/[\s\-‐-―]/g, "").toUpperCase();
  if (code.length >= 12 && flat.includes(code)) return true;
  return ownIds.some((id) => {
    const bare = (id ?? "").replace(/[\s\-‐-―]/g, "").toUpperCase();
    return /[A-Z]/.test(bare) && /\d{4,}/.test(bare) && flat.includes(bare);
  });
}

export function maySeeMemoranda(session: AuthenticatedSession): boolean {
  return (
    session.permissions.includes("assessment:assess") ||
    (session.permissions.includes("assessment:author") && session.permissions.includes("qualification:manage"))
  );
}

export async function listProgrammeDocuments(
  session: AuthenticatedSession,
  qualificationId: string,
) {
  assertSessionCan(session, "course:read");

  const canSeeMemoranda = maySeeMemoranda(session);

  return withTenant(session.organisationId, async (tx) => {
    const rows = await tx
      .select({
        id: programmeDocuments.id,
        kind: programmeDocuments.kind,
        title: programmeDocuments.title,
        version: programmeDocuments.version,
        filename: programmeDocuments.filename,
        mimeType: programmeDocuments.mimeType,
        sizeBytes: programmeDocuments.sizeBytes,
        sha256: programmeDocuments.sha256,
        createdAt: programmeDocuments.createdAt,
        studyUnitCode: studyUnits.code,
        moduleCode: curriculumModules.code,
        uploadedBy: users.firstName,
        uploadedBySurname: users.lastName,
      })
      .from(programmeDocuments)
      .leftJoin(studyUnits, eq(studyUnits.id, programmeDocuments.studyUnitId))
      .leftJoin(
        curriculumModules,
        eq(curriculumModules.id, programmeDocuments.curriculumModuleId),
      )
      .leftJoin(users, eq(users.id, programmeDocuments.uploadedById))
      .where(eq(programmeDocuments.qualificationId, qualificationId))
      .orderBy(desc(programmeDocuments.createdAt));

    return rows.filter(
      (row) =>
        canSeeMemoranda || !RESTRICTED_TO_ASSESSORS.has(row.kind as DocumentKind),
    );
  });
}

/**
 * A document's bytes, for download.
 *
 * The permission check is here rather than in the route, so no future caller
 * can reach a marking memorandum by a different path.
 */
export async function readProgrammeDocument(
  session: AuthenticatedSession,
  documentId: string,
  /** `asPdf`: a deck's converted PDF where there is one (D56); the deck otherwise. */
  options: { forAuthoring?: boolean; asPdf?: boolean } = {},
) {
  assertSessionCan(session, "course:read");

  const document = await withTenant(session.organisationId, async (tx) => {
    const [row] = await tx
      .select()
      .from(programmeDocuments)
      .where(eq(programmeDocuments.id, documentId));
    return row;
  });

  if (!document) {
    throw new ProgrammeDocumentError("Document not found.", "not_found");
  }

  if (
    RESTRICTED_TO_ASSESSORS.has(document.kind as DocumentKind) &&
    !maySeeMemoranda(session) &&
    !(options.forAuthoring && session.permissions.includes("assessment:author"))
  ) {
    throw new ProgrammeDocumentError(
      "Marking memoranda and summative assessments are limited to assessors.",
      "not_found",
    );
  }

  if (options.asPdf && document.pdfStorageKey) {
    return {
      bytes: await getObject(document.pdfStorageKey),
      filename: document.filename.replace(/\.pptx$/i, ".pdf"),
      mimeType: "application/pdf",
    };
  }

  const bytes = await getObject(document.storageKey);

  return {
    bytes,
    filename: document.filename,
    mimeType: document.mimeType,
  };
}

export async function qualificationForDocumentUpload(
  session: AuthenticatedSession,
  qualificationId: string,
) {
  assertSessionCan(session, "qualification:manage");

  return withTenant(session.organisationId, async (tx) => {
    const [qualification] = await tx
      .select({
        id: qualifications.id,
        title: qualifications.title,
        parentId: qualifications.parentQualificationId,
      })
      .from(qualifications)
      .where(eq(qualifications.id, qualificationId));

    // A part's study units are its parent's, like everything else curricular.
    const units = await tx
      .select({ id: studyUnits.id, code: studyUnits.code, title: studyUnits.title })
      .from(studyUnits)
      .where(
        eq(
          studyUnits.qualificationId,
          qualification?.parentId ?? qualificationId,
        ),
      );

    const modules = await tx
      .select({
        id: curriculumModules.id,
        code: curriculumModules.code,
        title: curriculumModules.title,
      })
      .from(curriculumModules)
      .where(
        modulesOfCondition(qualificationId, qualification?.parentId ?? null),
      );

    return { qualification, units, modules };
  });
}

/**
 * The same bytes, read in order to build an assessment from them.
 *
 * This looks like a hole in the rule above and is the opposite of one. That
 * rule exists to stop a *download* of a summative or a marking memorandum
 * reaching somebody who should not have it - a facilitator, a learner with a
 * guessed address. It is about distribution.
 *
 * Capture is not distribution. It reads a workbook and its answer guide in
 * order to turn them into questions, and the review screen it produces shows
 * the correct answers, because those are the thing being confirmed. The
 * permission that governs it is `assessment:author`, held by the administrator
 * and the instructor - the two roles whose job is writing assessments.
 *
 * Insisting on `assessment:assess` here, as the plain reader does, would have
 * meant only an assessor could author an assessment. That is exactly backwards
 * from what the roles say: the assessor's own definition in lib/rbac.ts is
 * that they mark evidence and "cannot author the assessment they mark".
 *
 * Found by pressing the button rather than by reading the code - capturing a
 * summative from the qualification page was refused with "limited to
 * assessors" for the tenant administrator who had just filed it.
 */
export async function readProgrammeDocumentForAuthoring(
  session: AuthenticatedSession,
  documentId: string,
) {
  assertSessionCan(session, "assessment:author");
  return readProgrammeDocument(session, documentId, { forAuthoring: true });
}
