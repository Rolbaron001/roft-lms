import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { bestGuide } from "./document-linking";
import { withTenant } from "@/db/client";
import {
  assessments,
  captureJobs,
  courses,
  programmeDocuments,
  studyUnits,
} from "@/db/schema";
import { createCourse } from "./authoring";
import { ensureStudyUnitCompetency } from "./unit-competency";
import { createAssessment } from "./assessment";
import { namingConventionFor, proposeCapture } from "./capture";
import { bareFilename, classifyFilename } from "./naming-convention";
import { readProgrammeDocumentForAuthoring } from "./programme-documents";
import { assertSessionCan, type AuthenticatedSession } from "./session";

/**
 * Capturing a workbook the platform already holds.
 *
 * Roland, 21 September: "I don't see why this is a separate process. The
 * workbooks and assessments are in the folder, they have been read and linked.
 * Why can't they just be captured?"
 *
 * He is right. A folder import stores eighty files, classifies each one and
 * files it against its study unit - and then Capture asked the same person to
 * find those files on their own computer and upload them a second time. The
 * bytes were already in the platform, under a known kind, beside the study
 * unit they belong to. Uploading them again was work the platform was making
 * somebody do to compensate for two screens not knowing about each other.
 *
 * What cannot be skipped is the *review*. A parser that reads question three's
 * correct answer wrongly produces confidently wrong marking, and nobody finds
 * out until a moderator does or a learner appeals. So this removes the second
 * upload and nothing else: it builds the same proposal, from the same parser,
 * and lands on the same screen for the same person to confirm.
 *
 * Pairing the answer guide is the other half. Curiosa file
 * `CA 121151 SU1 WB1.docx` beside `CA 121151 SU1 WB1 AG.docx`, and the
 * tenant's own naming convention already knows that `AG` marks a memorandum -
 * the same convention Capture uses to read an uploaded filename. So the pair
 * is found rather than asked for.
 */

/** A paper that could be captured, with its memorandum where one is filed. */
export type Capturable = {
  documentId: string;
  filename: string;
  title: string;
  kind: string;
  studyUnitId: string | null;
  studyUnitCode: string | null;
  /**
   * The answer guide filed beside it: matched by the naming convention, by
   * number, or failing those by what the two documents say, in which case
   * `linkedBy` says why (lib/document-linking.ts).
   */
  guide: { documentId: string; filename: string; linkedBy?: string } | null;
  /**
   * Whether these exact bytes have been through Capture already.
   *
   * Matched on the digest rather than the name: the same paper under two names
   * is the same paper, and a corrected V2 under the same name is not.
   */
  captured: boolean;
  /**
   * The document this one is a corrected version of, where it is one (D67,
   * 1 December 2026), so the build reads it in place of the paper read from
   * the earlier version rather than beside it.
   */
  replaces: string | null;
};

/** The kinds worth capturing: a paper a learner answers. */
const PAPERS = new Set(["workbook", "summative_assessment"]);

/** The memorandum that belongs with each of them. */
const MEMORANDUM_FOR: Record<string, string> = {
  workbook: "workbook_memorandum",
  summative_assessment: "summative_memorandum",
};

/**
 * What a document is, under this tenant's naming convention, reduced to the
 * part that identifies one artefact: its study unit, its kind and its number.
 *
 * `SU1 WB1` and `SU1 WB1 AG` share this; `SU1 WB2 AG` does not. Falling back
 * to the filename without the memorandum marker means a provider whose
 * convention the classifier cannot read still gets a pairing, rather than
 * every guide being reported as missing.
 */
function artefactKey(
  filename: string,
  convention: Parameters<typeof classifyFilename>[1],
): string {
  const read = classifyFilename(filename, convention);

  if (read.studyUnit && read.artefact && read.number) {
    return `${read.studyUnit}/${read.artefact}${read.number}`.toUpperCase();
  }

  const marker = convention?.memorandumMarker ?? "AG";
  return (
    bareFilename(filename)
      .replace(/_/g, " ")
      .replace(new RegExp(`\\b${marker}\\b`, "gi"), "")
      /*
       * The words that only say which half of the pair a file is. SP-260508
       * names a paper "Summative_Assessment_1_Governance_Research_Policy" and
       * its guide "Summative_Assessor_Guide_1_Governance_Research_Policy"
       * (17 November 2026); with these left in, no paper found its guide and
       * each would have been captured without its answers.
       */
      .replace(/\b(assessment|assessor'?s?|guide|memo(randum)?|marking|answers?|rubric|instrument)\b/gi, "")
      .replace(/[^a-z0-9]+/gi, "")
      .toUpperCase()
  );
}

/**
 * The version a filename carries: "V2" in "CA 121151 SU5 SA5 V2 AG.docx", or
 * "Version 2". Null where it carries none.
 */
export function versionOf(filename: string): string | null {
  const match = /(?:^|[\s_-])(?:V|Version\s*)(\d+)(?=$|[\s_.-])/i.exec(bareFilename(filename));
  return match ? match[1] : null;
}

/**
 * Which of the guides filed for the same study unit, type and number belongs
 * to this paper: the one of the same version; failing that, one that names no
 * version and so serves them all; never a guide for another version.
 *
 * Until 27 September the version was not looked at, so SU5's Version 1 and
 * Version 2 papers each took whichever guide was filed first, and Version 1
 * was read against Version 2's guide (job sheet D10).
 */
/**
 * The number a paper or guide carries after its kind: "Workbook 1", "WB1",
 * "Summative Assessment 2", "Assessor Guide 2". Null where it carries none.
 */
export function artefactNumber(filename: string): string | null {
  const name = bareFilename(filename).replace(/_/g, " ");
  const match =
    /\b(?:workbook|WB)\s*(\d{1,2})\b/i.exec(name) ??
    /\b(?:summative(?:\s+assessment)?|assessment|assessor'?s?\s+guide|guide|SA)\s*(\d{1,2})\b/i.exec(name);
  if (match) return String(Number(match[1]));
  // A lettered part: "Formative_Workbook_Part_A" with
  // "Formative_Assessor_Guide_Part_A" (SP-220320, 23 November 2026).
  const part = /\bPart\s+([A-Z])\b/i.exec(name);
  return part ? String(part[1].toUpperCase().charCodeAt(0) - 64) : null;
}

/**
 * The guide of the same number, when the names differ by more than the words
 * that say which half is which: "Formative_Workbook_1_Part1_Theory_Governance"
 * and "Assessor_Guide_Memo_Formative_Workbook_1" (18 November 2026). Only
 * where exactly one guide in the study unit carries that number, or one of
 * them is that paper's version.
 */
function byNumber<T extends { filename: string }>(paperFilename: string, candidates: T[]): T | null {
  const number = artefactNumber(paperFilename);
  if (!number) return null;
  const same = candidates.filter((one) => artefactNumber(one.filename) === number);
  return same.length === 1 ? same[0] : chooseGuide(paperFilename, same);
}

export function chooseGuide<T extends { filename: string }>(paperFilename: string, candidates: T[]): T | null {
  const version = versionOf(paperFilename);
  const same = candidates.find((one) => versionOf(one.filename) === version);
  if (same) return same;
  const general = candidates.find((one) => versionOf(one.filename) === null);
  if (general) return general;
  // A paper that names no version, with only one guide to choose from.
  return version === null && candidates.length === 1 ? candidates[0] : null;
}

/**
 * Every paper filed against this qualification, and whether it is captured.
 *
 * Read from the documents rather than from a list somebody maintains, so a
 * file added to the folder later appears here without anybody being told to
 * look again.
 */
export async function capturableDocuments(
  session: AuthenticatedSession,
  qualificationId: string,
): Promise<Capturable[]> {
  assertSessionCan(session, "assessment:author");

  const convention = await namingConventionFor(session);

  return withTenant(session.organisationId, async (tx) => {
    const allRows = await tx
      .select({
        id: programmeDocuments.id,
        filename: programmeDocuments.filename,
        title: programmeDocuments.title,
        kind: programmeDocuments.kind,
        sha256: programmeDocuments.sha256,
        studyUnitId: programmeDocuments.studyUnitId,
        studyUnitCode: studyUnits.code,
        guideDocumentId: programmeDocuments.guideDocumentId,
        supersedesId: programmeDocuments.supersedesId,
      })
      .from(programmeDocuments)
      .leftJoin(studyUnits, eq(studyUnits.id, programmeDocuments.studyUnitId))
      .where(eq(programmeDocuments.qualificationId, qualificationId));

    /*
     * Only the current version of each document (D67, 1 December 2026). A
     * corrected workbook or guide replaces the earlier one in the records, and
     * the build read both: the corrected paper beside the old one, and either
     * guide. Heidi corrected 121151 SU5 Workbook 1's marks and the platform
     * went on reading the version it had been given.
     */
    const replaced = new Set(allRows.map((row) => row.supersedesId).filter(Boolean));
    const rows = allRows.filter((row) => !replaced.has(row.id));

    // Not a FISA instrument: the external integrated assessment is set and run
    // under the QCTO, not captured into a study unit (SP-260508, 19 November
    // 2026: its FISA papers held "Built from the folder" open after it was live).
    const papers = rows.filter((row) => PAPERS.has(row.kind) && !/\bFISA\b/i.test(row.filename.replace(/[_-]+/g, " ")));
    if (papers.length === 0) return [];

    // Everything already captured, by digest. One query rather than one per
    // paper: a folder import files eighty documents and this screen is opened
    // every time somebody looks at the qualification.
    //
    // Captured means committed. A capture started and never committed left
    // its paper counted as done, so every later build skipped it and no
    // assessment was ever made for it (121151 SU2 WB1, 13 October 2026).
    const done = await tx
      .select({ sha256: captureJobs.paperSha256 })
      .from(captureJobs)
      .where(
        and(
          eq(captureJobs.qualificationId, qualificationId),
          isNotNull(captureJobs.paperSha256),
          isNotNull(captureJobs.committedAt),
        ),
      );
    const captured = new Set(done.map((row) => row.sha256));

    const memoranda = rows.filter((row) =>
      Object.values(MEMORANDUM_FOR).includes(row.kind),
    );

    const listed = papers
      .map((paper) => {
        const wanted = MEMORANDUM_FOR[paper.kind];
        const key = artefactKey(paper.filename, convention);

        /*
         * A guide for this kind of paper: filed as its memorandum, or named as
         * one. Roland, 18 November 2026: "Assessor_Guide_Memo_Formative_
         * Workbook_1.docx" was filed as a summative memorandum ("Assessor
         * Guide" was matched before "Workbook"), so no workbook found its guide
         * and every written question showed "no marking guidance".
         */
        const forThisKind = (one: (typeof memoranda)[number]) =>
          paper.kind === "workbook"
            ? one.kind === "workbook_memorandum" || /workbook|\bWB\s?\d/i.test(one.filename)
            : one.kind === wanted && !/workbook|\bWB\s?\d/i.test(one.filename);
        const sameUnit = memoranda.filter((one) => forThisKind(one) && one.studyUnitId === paper.studyUnitId);

        // The guide confirmed on "Check the map" (D60) comes before any reading
        // of names, numbers or content: a person chose it.
        const confirmed = paper.guideDocumentId ? rows.find((one) => one.id === paper.guideDocumentId) : undefined;
        const guide =
          confirmed ??
          chooseGuide(
            paper.filename,
            sameUnit.filter((one) => artefactKey(one.filename, convention) === key),
          ) ??
          byNumber(paper.filename, sameUnit);

        return {
          documentId: paper.id,
          filename: paper.filename,
          title: paper.title,
          kind: paper.kind,
          studyUnitId: paper.studyUnitId,
          studyUnitCode: paper.studyUnitCode,
          guide: guide
            ? ({ documentId: guide.id, filename: guide.filename } as Capturable["guide"])
            : null,
          captured: captured.has(paper.sha256),
          replaces: paper.supersedesId ?? null,
        };
      })
      .sort(
        (a, b) =>
          (a.studyUnitCode ?? "").localeCompare(b.studyUnitCode ?? "") ||
          a.filename.localeCompare(b.filename),
      );

    /*
     * Papers the names and numbers found no guide for: matched by what the
     * documents say (Roland, 18 November 2026: the platform must first try to
     * link them itself). Text is read only here, for these papers and the
     * guides that could be theirs, since this list is opened every time a
     * qualification is looked at.
     */
    const unguided = listed.filter((one) => !one.guide);
    if (unguided.length > 0 && memoranda.length > 0) {
      const texts = new Map(
        (
          await tx
            .select({ id: programmeDocuments.id, text: programmeDocuments.extractedText })
            .from(programmeDocuments)
            .where(inArray(programmeDocuments.id, [...unguided.map((one) => one.documentId), ...memoranda.map((one) => one.id)]))
        ).map((row) => [row.id, row.text]),
      );
      // A guide another paper already took by its name is not offered again.
      const taken = new Set(listed.map((one) => one.guide?.documentId).filter(Boolean));
      for (const paper of unguided) {
        const pool = memoranda.filter((one) => !taken.has(one.id));
        const near = pool.filter((one) => one.studyUnitId === paper.studyUnitId);
        const asCandidates = (list: typeof pool) => list.map((one) => ({ id: one.id, filename: one.filename, text: texts.get(one.id) ?? null }));
        const subject = { filename: paper.filename, text: texts.get(paper.documentId) ?? null };
        const link = bestGuide(subject, asCandidates(near)) ?? bestGuide(subject, asCandidates(pool));
        if (!link) continue;
        const found = memoranda.find((one) => one.id === link.id)!;
        paper.guide = { documentId: found.id, filename: found.filename, linkedBy: link.because };
        taken.add(found.id);
      }
    }
    return listed;
  });
}

/**
 * Builds a capture proposal from documents the platform already holds.
 *
 * Nothing is uploaded and nothing is stored twice: the bytes come back out of
 * the store they went into. What comes out the other end is an ordinary
 * capture job, indistinguishable from an uploaded one, waiting on the same
 * review.
 */
export async function captureFiledDocument(
  session: AuthenticatedSession,
  input: { qualificationId: string; documentId: string },
): Promise<{ jobId: string; assessmentId: string | null }> {
  assertSessionCan(session, "assessment:author");

  const candidates = await capturableDocuments(
    session,
    input.qualificationId,
  );
  const chosen = candidates.find(
    (one) => one.documentId === input.documentId,
  );

  if (!chosen) {
    throw new Error(
      "That document is not one of this qualification's papers.",
    );
  }

  /*
   * Read as an authoring act rather than as a download.
   *
   * The plain reader refuses a summative or a memorandum to anybody without
   * `assessment:assess`, which is right for a download and wrong here: it
   * would mean only an assessor could author an assessment, and the assessor
   * role exists on the stated basis that it "cannot author the assessment they
   * mark". See readProgrammeDocumentForAuthoring.
   */
  const paper = await readProgrammeDocumentForAuthoring(
    session,
    chosen.documentId,
  );
  const guide = chosen.guide
    ? await readProgrammeDocumentForAuthoring(session, chosen.guide.documentId)
    : null;

  const { jobId } = await proposeCapture(session, {
    qualificationId: input.qualificationId,
    paper: { filename: paper.filename, bytes: paper.bytes },
    guide: guide
      ? { filename: guide.filename, bytes: guide.bytes }
      : undefined,
  });

  /*
   * Somewhere for it to land, made now rather than left to the review screen.
   *
   * A capture commits into a draft assessment, and a folder import creates no
   * courses at all, so the review screen offered an empty list and the work
   * stopped: the paper was read, checked, and had nowhere to go. Creating the
   * course and the assessment here means the person arrives at a screen that
   * can be finished.
   *
   * Only where the document names a study unit. A paper filed against the
   * qualification as a whole has no unit to deliver it, and guessing one would
   * put a workbook under a unit it does not belong to.
   */
  let assessmentId: string | null = null;

  if (chosen.studyUnitId) {
    const courseId = await courseForStudyUnit(session, chosen.studyUnitId);
    assessmentId = await assessmentForPaper(session, {
      courseId,
      title: chosen.title,
      kind: chosen.kind,
    });
  }

  return { jobId, assessmentId };
}

/** How far this qualification's papers have got, for a progress map. */
export async function captureProgress(
  session: AuthenticatedSession,
  qualificationId: string,
): Promise<{ total: number; captured: number; withoutGuide: number }> {
  const papers = await capturableDocuments(session, qualificationId);

  return {
    total: papers.length,
    captured: papers.filter((one) => one.captured).length,
    withoutGuide: papers.filter((one) => !one.guide).length,
  };
}

/**
 * Somewhere for a captured paper to land.
 *
 * A capture becomes an assessment, an assessment belongs to a course, and a
 * course is what a learner is put onto. A folder import creates study units
 * and no courses, so until now the review screen offered an empty list and the
 * work stopped there: the paper was read, checked, and had nowhere to go.
 *
 * The course is the study unit's own delivery record. It carries the unit's
 * guide, its workbooks and its summative, which is what `courses.studyUnitId`
 * exists for. A provider who calls that thing a study unit rather than a
 * course sees their own word for it, because the word is a tenant setting and
 * this is the record beneath it. See lib/features.ts.
 *
 * Found rather than made wherever possible. Running this twice on the same
 * study unit must not leave two courses with the same name and the material
 * split between them.
 */
export async function courseForStudyUnit(
  session: AuthenticatedSession,
  studyUnitId: string,
): Promise<string> {
  assertSessionCan(session, "course:author");

  const existing = await withTenant(session.organisationId, (tx) =>
    tx
      .select({ id: courses.id })
      .from(courses)
      .where(eq(courses.studyUnitId, studyUnitId))
      .limit(1),
  );

  if (existing[0]) return existing[0].id;

  const [unit] = await withTenant(session.organisationId, (tx) =>
    tx
      .select({ code: studyUnits.code, title: studyUnits.title })
      .from(studyUnits)
      .where(eq(studyUnits.id, studyUnitId)),
  );

  if (!unit) {
    throw new Error("That study unit does not exist.");
  }

  /*
   * Named after the study unit rather than after the qualification or the
   * paper. Somebody looking at a list of these is looking for SU3, and a
   * course called "Workbook 2" tells them nothing about where it belongs.
   */
  const created = await createCourse(session, {
    title: `${unit.code} ${unit.title}`.trim(),
    studyUnitId,
  });

  // Tagged with what the unit achieves from the start, so nobody has to find
  // a competency in a list that has nothing to do with the qualification (W5).
  await withTenant(session.organisationId, (tx) =>
    ensureStudyUnitCompetency(tx, session.organisationId, created.id),
  );

  return created.id;
}

/**
 * The draft assessment a captured paper commits into, made if it is missing.
 *
 * Draft, always. `commitCapture` writes the questions into it and publishing is
 * a separate, deliberate act with its own checks: an assessment that published
 * itself the moment a workbook was read would put an unreviewed paper in front
 * of a learner.
 *
 * A summative is marked as one. It is not a label: a summative is moderated in
 * full rather than sampled, and getting that wrong silences the moderation the
 * qualification depends on.
 */
export async function assessmentForPaper(
  session: AuthenticatedSession,
  input: { courseId: string; title: string; kind: string },
): Promise<string> {
  assertSessionCan(session, "assessment:author");

  const existing = await withTenant(session.organisationId, (tx) =>
    tx
      .select({ id: assessments.id })
      .from(assessments)
      .where(
        and(
          eq(assessments.courseId, input.courseId),
          eq(assessments.title, input.title),
        ),
      )
      .limit(1),
  );

  if (existing[0]) return existing[0].id;

  const created = await createAssessment(session, {
    courseId: input.courseId,
    title: input.title,
    purpose: input.kind === "summative_assessment" ? "summative" : "formative",
  });

  return created.id;
}
