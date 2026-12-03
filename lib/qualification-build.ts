import { and, asc, desc, eq, inArray, isNotNull, isNull, ne, sql } from "drizzle-orm";
import { withTenant } from "@/db/client";
import {
  auditLog,
  assessmentCriteria,
  assessmentItemCriteria,
  assessmentItems,
  assessmentPapers,
  assessmentSubmissions,
  assessmentSections,
  assessments,
  captureJobs,
  courseSteps,
  courses,
  curriculumModules,
  curriculumTopics,
  findingAcceptances,
  programmeDocuments,
  qualifications,
  stepProgress,
  studyUnitModules,
  studyUnits,
  users,
} from "@/db/schema";
import { foreignCurriculum } from "./programme-documents";
import { markMismatches, type MarkMismatch } from "./mark-correction";
import { recordAudit } from "./audit";
import { createAssessment, publishAssessment } from "./assessment";
import { STEP_ORDER } from "./assessment-order";
import { coursePublishChecks, publishCourse } from "./authoring";
import { commitCapture, proposeCapture } from "./capture";
import type { ParsedPaper } from "./capture-parse";
import { capturableDocuments, courseForStudyUnit, versionOf } from "./capture-from-documents";
import { resolvePaperCriteria, type CriterionCandidate } from "./criterion-resolve";
import { tagItemCriteria } from "./marking";
import { readDocxText } from "./office";
import { paperProblems, publishPaper } from "./papers";
import { enrolCohortsOnCourse } from "./cohorts";
import { NOT_A_LEARNER_STEP, readProgrammeDocumentForAuthoring, type DocumentKind } from "./programme-documents";
import { assertSessionCan, type AuthenticatedSession } from "./session";
import { addPrerequisite, addStep, reorderSteps } from "./spine";
import { getObject } from "./storage";
import { bareFilename } from "./naming-convention";
import { bestAlignmentUnits } from "./alignment-document";
import { paperKey, placeMaterial, type PlacementUnit } from "./material-placement";

/**
 * Building a qualification from what the platform already holds, and making it
 * live in one act. Roland, 2 October 2026.
 *
 * "Having to Capture workbooks and assessments as a separate process is a
 * schlepp... Why not automatically build. The LMS must be clever. It knows how
 * everything is supposed to be connected and work together."
 *
 * Once a folder has been read, every document is filed against its study unit
 * under a known kind, and each paper is paired with its answer guide. That is
 * everything needed to build each study unit, so the platform builds it:
 *
 *   - a course for each study unit, tagged with what the unit achieves;
 *   - every workbook and summative captured and its questions linked to the
 *     unit's criteria (lib/criterion-resolve.ts); a paper the reader was unsure
 *     of is captured anyway and its findings listed, and one it cannot capture
 *     at all (a multiple-choice question with no answer) waits for a person,
 *     linked from the checklist;
 *   - the unit's steps in the order Roland chose: theory guides first; each
 *     workbook once the one before is handed in; the summative once every
 *     workbook is marked; workplace modules open throughout.
 *
 * All of it stays in draft. Nothing reaches a learner until somebody presses
 * the one "Verified, make it live" on the qualification, and that refuses for
 * as long as any regulatory check fails, saying what is missing (his choice:
 * hold everything rather than go live in parts).
 *
 * Run again, it fills gaps only: a paper captured, or steps somebody arranged
 * by hand, are left as they are.
 */

export type Finding = {
  studyUnit: string | null;
  what: string;
  /** Where to put it right. */
  href: string | null;
  /**
   * The assessor guide the problem is in, where it is in one. Heidi, 5
   * October 2026: a missing model answer is a fault in the guide, so the link
   * must reach the guide, not only the question.
   */
  guideHref?: string | null;
  /**
   * Job sheet D62 (Roland, 25 November 2026): every finding says what to do
   * about it and where, and one that holds the programme back can be passed
   * only by a person accepting it with a logged reason.
   */
  /** A stable name for it, so an acceptance stays with the right finding. */
  key?: string;
  /** The file or place it is in, in words. */
  where?: string;
  /** How to put it right. */
  fix?: string;
  /**
   * Whether going live with it is possible at all. A paper with no marking
   * guidance cannot be opened to learners however it is signed off, so it is
   * fixed, not accepted.
   */
  acceptable?: boolean;
  /** Accepted as it is: by whom, when and why. */
  accepted?: { reason: string; by: string | null; at: Date };
  /**
   * Sections whose marks do not add up, for correcting them in the document
   * from the check page (D68, 1 December 2026).
   */
  marks?: { paperId: string; sections: MarkMismatch[] };
};

export type BuildReport = {
  units: { code: string; courseId: string; captured: number; reread: number; relinked: number; stepsAdded: number; stepsKept: boolean }[];
  /** Captured anyway, worth a look before verifying. */
  toCheck: Finding[];
  /** Could not be done without a person. */
  waiting: Finding[];
};

/** The kinds of document a learner works through as a step of their own. */
const LEARNER_MATERIAL = new Set<DocumentKind>(["theory_guide", "learner_handbook", "learning_roadmap", "induction"]);

// ---------------------------------------------------------------------------
// Material and papers shared between study units (job sheet D57)
// ---------------------------------------------------------------------------

export type SharedLinks = {
  /** Learner material filed in a later unit that also covers this one, by this unit's code. */
  material: Map<string, { id: string; title: string; kind: string; filename: string; from: string }[]>;
  /**
   * Paper keys ("workbook:1") a unit shares with an earlier unit, by the later
   * unit's code: its workbook opens from the start rather than after the
   * guide, so it can be begun in the earlier unit (Heidi and Roland, 20
   * November 2026).
   */
  sharedWithEarlier: Map<string, Set<string>>;
};

/**
 * What the alignment document and the documents' own names and text say about
 * material that covers more than one study unit. A document is filed once, in
 * the last unit it covers, so that it comes after what it covers; Roland, 23
 * November 2026: it "must be reachable from every study unit it is linked to".
 * Worked out from what is filed, by the same rule the folder import placed it
 * with, so nothing extra is stored and a document filed by hand is treated
 * the same way.
 */
export async function sharedLinksOf(session: AuthenticatedSession, qualificationId: string): Promise<SharedLinks> {
  const { units, documents, alignment } = await withTenant(session.organisationId, async (tx) => {
    const rows = await tx
      .select({ code: studyUnits.code, module: curriculumModules.code })
      .from(studyUnits)
      .leftJoin(studyUnitModules, eq(studyUnitModules.studyUnitId, studyUnits.id))
      .leftJoin(curriculumModules, eq(curriculumModules.id, studyUnitModules.curriculumModuleId))
      .where(eq(studyUnits.qualificationId, qualificationId))
      .orderBy(asc(studyUnits.sortOrder), asc(studyUnits.code));
    const units: PlacementUnit[] = [];
    for (const row of rows) {
      let unit = units.find((one) => one.code === row.code);
      if (!unit) units.push((unit = { code: row.code, moduleCodes: [], topics: {} }));
      const code = row.module?.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
      if (code && !unit.moduleCodes.includes(code)) unit.moduleCodes.push(code);
    }
    const documents = await tx
      .select({
        id: programmeDocuments.id,
        title: programmeDocuments.title,
        kind: programmeDocuments.kind,
        filename: programmeDocuments.filename,
        text: programmeDocuments.extractedText,
        unit: studyUnits.code,
        also: programmeDocuments.alsoStudyUnits,
      })
      .from(programmeDocuments)
      .innerJoin(studyUnits, eq(studyUnits.id, programmeDocuments.studyUnitId))
      .where(eq(studyUnits.qualificationId, qualificationId));
    const alignment = await tx
      .select({ text: programmeDocuments.extractedText })
      .from(programmeDocuments)
      .where(and(eq(programmeDocuments.qualificationId, qualificationId), eq(programmeDocuments.kind, "alignment_matrix")));
    return { units, documents, alignment };
  });

  for (const read of bestAlignmentUnits(alignment.map((one) => one.text))) {
    const unit = units.find((one) => one.code === read.code);
    if (unit) {
      unit.topics = read.topics;
      unit.papers = read.papers;
    }
  }

  const material: SharedLinks["material"] = new Map();
  for (const doc of documents) {
    if (!LEARNER_MATERIAL.has(doc.kind as DocumentKind) || NOT_A_LEARNER_STEP.has(doc.kind as DocumentKind)) continue;
    // What was confirmed on "Check the map" (D60) first; worked out again only
    // for a document filed before the map existed.
    let covers: string[];
    if (doc.also) {
      covers = [...doc.also, doc.unit];
    } else {
      const placed = placeMaterial(units, { filename: doc.filename, kind: doc.kind, text: doc.text });
      // Only where it sits in the last unit it covers, as the import placed it:
      // a document somebody moved by hand stays where they put it.
      if (!placed || placed.covers.length < 2 || placed.studyUnitCode !== doc.unit) continue;
      covers = placed.covers;
    }
    for (const code of covers) {
      if (code === doc.unit) continue;
      const list = material.get(code) ?? [];
      list.push({ id: doc.id, title: doc.title, kind: doc.kind, filename: doc.filename, from: doc.unit });
      material.set(code, list);
    }
  }

  const sharedWithEarlier: SharedLinks["sharedWithEarlier"] = new Map();
  units.forEach((unit, index) => {
    const earlier = new Set(units.slice(0, index).flatMap((one) => one.papers ?? []));
    const shared = (unit.papers ?? []).filter((key) => key.startsWith("workbook:") && earlier.has(key));
    if (shared.length > 0) sharedWithEarlier.set(unit.code, new Set(shared));
  });
  // A workbook confirmed on "Check the map" as covering an earlier unit too (D60).
  for (const doc of documents) {
    if (doc.kind !== "workbook" || !doc.also?.length) continue;
    const key = paperKey(doc.filename, "workbook");
    if (!key) continue;
    sharedWithEarlier.set(doc.unit, new Set([...(sharedWithEarlier.get(doc.unit) ?? []), key]));
  }

  return { material, sharedWithEarlier };
}

// ---------------------------------------------------------------------------
// The study unit's criteria, as the resolver wants them
// ---------------------------------------------------------------------------

export async function criteriaOfStudyUnit(
  session: AuthenticatedSession,
  studyUnitId: string,
): Promise<CriterionCandidate[]> {
  return withTenant(session.organisationId, async (tx) => {
    const rows = await tx
      .select({
        id: assessmentCriteria.id,
        code: assessmentCriteria.code,
        moduleCode: curriculumModules.code,
        topicId: assessmentCriteria.topicId,
        topicCode: curriculumTopics.code,
      })
      .from(studyUnitModules)
      .innerJoin(curriculumModules, eq(curriculumModules.id, studyUnitModules.curriculumModuleId))
      .innerJoin(assessmentCriteria, eq(assessmentCriteria.curriculumModuleId, curriculumModules.id))
      .leftJoin(curriculumTopics, eq(curriculumTopics.id, assessmentCriteria.topicId))
      .where(eq(studyUnitModules.studyUnitId, studyUnitId))
      .orderBy(asc(curriculumModules.sortOrder), asc(curriculumTopics.sortOrder), asc(assessmentCriteria.sortOrder));

    const seen = new Map<string, number>();
    return rows.map((row) => {
      const position = row.topicId ? (seen.get(row.topicId) ?? 0) + 1 : null;
      if (row.topicId) seen.set(row.topicId, position!);
      return { id: row.id, code: row.code, moduleCode: row.moduleCode, topicCode: row.topicCode, positionInTopic: position };
    });
  });
}

// ---------------------------------------------------------------------------
// Capturing without a separate review
// ---------------------------------------------------------------------------

/**
 * What would stop a paper being saved at all. A multiple-choice or true-false
 * question needs at least two options and a correct answer among them, or
 * nothing could mark it; these the platform cannot decide for anybody.
 */
export function blockersIn(paper: ParsedPaper): string[] {
  if (paper.sections.length === 0) return ["No sections or questions could be read from it."];
  const blockers: string[] = [];
  for (const section of paper.sections) {
    for (const item of section.items) {
      if (item.type !== "multiple_choice" && item.type !== "true_false") continue;
      if (item.options.length < 2) {
        blockers.push(`"${item.stem.slice(0, 60)}" in "${section.title}" has fewer than two options.`);
      } else if (item.correctIndex === null || item.correctIndex >= item.options.length) {
        blockers.push(`"${item.stem.slice(0, 60)}" in "${section.title}" has no correct answer in the guide.`);
      }
    }
  }
  return blockers;
}

/** The assessment a paper belongs to: versions of one paper are papers of one assessment. */
async function assessmentFor(
  session: AuthenticatedSession,
  courseId: string,
  title: string,
  kind: string,
): Promise<string> {
  // A title taken from "SU2 WB1.docx.docx" keeps one ".docx"; the assessment is "SU2 WB1".
  const base = bareFilename(title).replace(/\s*\b(?:V|Version\s*)\d+\b/gi, "").replace(/\s{2,}/g, " ").trim() || title;
  const [existing] = await withTenant(session.organisationId, (tx) =>
    tx
      .select({ id: assessments.id })
      .from(assessments)
      .where(and(eq(assessments.courseId, courseId), eq(assessments.title, base)))
      .limit(1),
  );
  if (existing) return existing.id;
  const created = await createAssessment(session, {
    courseId,
    title: base,
    purpose: kind === "summative_assessment" ? "summative" : "formative",
  });
  return created.id;
}

// ---------------------------------------------------------------------------
// Re-linking papers captured before the criteria were resolved in context
// ---------------------------------------------------------------------------

async function relinkCourse(
  session: AuthenticatedSession,
  courseId: string,
  candidates: CriterionCandidate[],
): Promise<number> {
  const allowed = new Set(candidates.map((candidate) => candidate.id));
  const jobs = await withTenant(session.organisationId, (tx) =>
    tx
      .select({ id: captureJobs.id, paperId: captureJobs.paperId, proposal: captureJobs.proposal, storageKey: captureJobs.paperStorageKey })
      .from(captureJobs)
      .innerJoin(assessmentPapers, eq(assessmentPapers.id, captureJobs.paperId))
      .innerJoin(assessments, eq(assessments.id, assessmentPapers.assessmentId))
      .where(and(eq(assessments.courseId, courseId), isNotNull(captureJobs.committedAt))),
  );

  let changed = 0;
  for (const job of jobs) {
    const proposal = job.proposal as ParsedPaper;
    const { sections, items, tags } = await withTenant(session.organisationId, async (tx) => {
      const sections = await tx
        .select({ id: assessmentSections.id })
        .from(assessmentSections)
        .where(eq(assessmentSections.paperId, job.paperId!))
        .orderBy(asc(assessmentSections.sortOrder));
      const items = sections.length
        ? await tx
            .select({ id: assessmentItems.id, sectionId: assessmentItems.sectionId })
            .from(assessmentItems)
            .where(inArray(assessmentItems.sectionId, sections.map((s) => s.id)))
            .orderBy(asc(assessmentItems.sortOrder))
        : [];
      const tags = items.length
        ? await tx
            .select({ itemId: assessmentItemCriteria.itemId, criterionId: assessmentItemCriteria.criterionId })
            .from(assessmentItemCriteria)
            .where(inArray(assessmentItemCriteria.itemId, items.map((i) => i.id)))
        : [];
      return { sections, items, tags };
    });

    // Only where the paper still has the shape it was captured with; one
    // edited since is somebody's own work and is not second-guessed.
    if (sections.length !== proposal.sections.length) continue;
    const bySection = sections.map((section) => items.filter((item) => item.sectionId === section.id));
    if (bySection.some((list, index) => list.length !== proposal.sections[index].items.length)) continue;

    let text = "";
    try {
      text = readDocxText(await getObject(job.storageKey));
    } catch {
      // The section headings carry the topics; the heading of the paper helps
      // but is not essential.
    }
    const { perItem } = resolvePaperCriteria(proposal, candidates, text);

    for (const [sectionIndex, list] of bySection.entries()) {
      for (const [itemIndex, item] of list.entries()) {
        const current = tags.filter((tag) => tag.itemId === item.id).map((tag) => tag.criterionId);
        const resolved = perItem[sectionIndex][itemIndex];
        const wrong = current.length === 0 || current.some((id) => !allowed.has(id));
        if (wrong && resolved.length > 0) {
          await tagItemCriteria(session, item.id, resolved);
          changed += 1;
        }
      }
    }
  }
  return changed;
}

/**
 * The paper a document was captured as, if building again may read it afresh:
 * a draft in this course that nobody has sat, still in the shape it was
 * captured in, and failing a check or holding a question linked to nothing.
 */
async function rereadable(
  session: AuthenticatedSession,
  documentId: string,
  courseId: string,
): Promise<{ paperId: string; assessmentId: string; code: string } | null> {
  const found = await withTenant(session.organisationId, async (tx) => {
    const [job] = await tx
      .select({
        paperId: assessmentPapers.id,
        assessmentId: assessmentPapers.assessmentId,
        code: assessmentPapers.code,
        status: assessmentPapers.status,
        proposal: captureJobs.proposal,
        readWithGuide: captureJobs.guideSha256,
        confirmedGuide: programmeDocuments.guideDocumentId,
      })
      .from(captureJobs)
      .innerJoin(programmeDocuments, eq(programmeDocuments.sha256, captureJobs.paperSha256))
      .innerJoin(assessmentPapers, eq(assessmentPapers.id, captureJobs.paperId))
      .innerJoin(assessments, eq(assessments.id, assessmentPapers.assessmentId))
      .where(and(eq(programmeDocuments.id, documentId), eq(assessments.courseId, courseId), isNotNull(captureJobs.committedAt)))
      .orderBy(desc(captureJobs.committedAt))
      .limit(1);
    if (!job) return null;

    /*
     * The guide it was read with has since been corrected (D67, 1 December
     * 2026): read again with the corrected one, even once the paper is open to
     * learners, as long as nobody has answered it.
     */
    const [guideRead] = job.readWithGuide
      ? await tx
          .select({ id: programmeDocuments.id })
          .from(programmeDocuments)
          .where(and(eq(programmeDocuments.sha256, job.readWithGuide), eq(programmeDocuments.organisationId, session.organisationId)))
          .limit(1)
      : [];
    const [corrected] = guideRead
      ? await tx.select({ id: programmeDocuments.id }).from(programmeDocuments).where(eq(programmeDocuments.supersedesId, guideRead.id)).limit(1)
      : [];
    const guideReplaced = Boolean(corrected);
    if (job.status === "published" && !guideReplaced) return null;

    const [sat] = await tx.select({ id: assessmentSubmissions.id }).from(assessmentSubmissions).where(eq(assessmentSubmissions.paperId, job.paperId)).limit(1);
    if (sat) return null;
    // A paper read with a guide since corrected is read again outright.
    if (guideReplaced) return { job, unlinked: false, guideChanged: true };

    const sections = await tx
      .select({ id: assessmentSections.id })
      .from(assessmentSections)
      .where(eq(assessmentSections.paperId, job.paperId))
      .orderBy(asc(assessmentSections.sortOrder));
    const items = sections.length
      ? await tx
          .select({ id: assessmentItems.id, sectionId: assessmentItems.sectionId, linked: assessmentItemCriteria.id })
          .from(assessmentItems)
          .leftJoin(assessmentItemCriteria, eq(assessmentItemCriteria.itemId, assessmentItems.id))
          .where(inArray(assessmentItems.sectionId, sections.map((s) => s.id)))
      : [];

    // Worked on by hand since: somebody's own work, left alone.
    const proposal = job.proposal as ParsedPaper;
    if (sections.length !== proposal.sections.length) return null;
    const counts = sections.map((section) => new Set(items.filter((item) => item.sectionId === section.id).map((item) => item.id)).size);
    if (counts.some((count, index) => count !== proposal.sections[index].items.length)) return null;

    const unlinked = items.some((item) => item.linked === null);
    /*
     * Read with another guide than the one now confirmed on the programme map
     * (D60 stage 4): read again with the confirmed one, even if nothing fails.
     */
    let guideChanged = false;
    if (job.confirmedGuide) {
      const [guide] = await tx.select({ sha: programmeDocuments.sha256 }).from(programmeDocuments).where(eq(programmeDocuments.id, job.confirmedGuide));
      guideChanged = Boolean(guide && guide.sha !== job.readWithGuide);
    }
    return { job, unlinked, guideChanged };
  });
  if (!found) return null;

  const failing = found.guideChanged || (await paperProblems(session, found.job.paperId)).length > 0;
  if (!failing && !found.unlinked) return null;
  return { paperId: found.job.paperId, assessmentId: found.job.assessmentId, code: found.job.code };
}

/**
 * The paper read from an earlier version of a document, for its corrected
 * version to be read in place of it (D67, 1 December 2026). "answered" where
 * a learner has already handed in an answer to it: the paper stays as it was,
 * since a mark may already rest on it. Null where nothing was read from it.
 */
async function replaceablePaper(
  session: AuthenticatedSession,
  earlierDocumentId: string,
  qualificationId: string,
): Promise<{ paperId: string; assessmentId: string; code: string } | "answered" | null> {
  return withTenant(session.organisationId, async (tx) => {
    const [job] = await tx
      .select({ paperId: assessmentPapers.id, assessmentId: assessmentPapers.assessmentId, code: assessmentPapers.code })
      .from(captureJobs)
      .innerJoin(programmeDocuments, eq(programmeDocuments.sha256, captureJobs.paperSha256))
      .innerJoin(assessmentPapers, eq(assessmentPapers.id, captureJobs.paperId))
      .where(
        and(
          eq(programmeDocuments.id, earlierDocumentId),
          eq(captureJobs.qualificationId, qualificationId),
          isNotNull(captureJobs.committedAt),
        ),
      )
      .orderBy(desc(captureJobs.committedAt))
      .limit(1);
    if (!job) return null;
    const [answered] = await tx.select({ id: assessmentSubmissions.id }).from(assessmentSubmissions).where(eq(assessmentSubmissions.paperId, job.paperId)).limit(1);
    return answered ? "answered" : job;
  });
}

/** The assessor guide a captured paper was read with, as a filed document. */
async function guideDocumentOf(session: AuthenticatedSession, paperId: string, qualificationId: string): Promise<string | null> {
  return withTenant(session.organisationId, async (tx) => {
    const [row] = await tx
      .select({ id: programmeDocuments.id })
      .from(captureJobs)
      .innerJoin(programmeDocuments, eq(programmeDocuments.sha256, captureJobs.guideSha256))
      .where(and(eq(captureJobs.paperId, paperId), eq(programmeDocuments.qualificationId, qualificationId)))
      .orderBy(desc(captureJobs.committedAt))
      .limit(1);
    return row?.id ?? null;
  });
}

/** An assessment's papers that are still drafts. */
async function draftPaperIds(session: AuthenticatedSession, assessmentId: string): Promise<string[]> {
  const rows = await withTenant(session.organisationId, (tx) =>
    tx
      .select({ id: assessmentPapers.id })
      .from(assessmentPapers)
      .where(and(eq(assessmentPapers.assessmentId, assessmentId), ne(assessmentPapers.status, "published"))),
  );
  return rows.map((row) => row.id);
}

// ---------------------------------------------------------------------------
// The steps
// ---------------------------------------------------------------------------

/** "WB1" before "WB2" before "WB10", by the numbers in the title. */
function natural(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
}

async function buildSteps(
  session: AuthenticatedSession,
  courseId: string,
  studyUnitId: string,
  shared: { material: { id: string; kind: string; filename: string }[]; openWorkbooks: Set<string> } = { material: [], openWorkbooks: new Set() },
): Promise<{ added: number; kept: boolean }> {
  const { existing, guides, papers, workplace } = await withTenant(session.organisationId, async (tx) => {
    const existing = await tx.select({ id: courseSteps.id }).from(courseSteps).where(eq(courseSteps.courseId, courseId)).limit(1);
    const guides = await tx
      .select({ id: programmeDocuments.id, kind: programmeDocuments.kind, filename: programmeDocuments.filename })
      .from(programmeDocuments)
      .where(eq(programmeDocuments.studyUnitId, studyUnitId));
    const papers = await tx
      .select({ id: assessments.id, title: assessments.title, purpose: assessments.purpose })
      .from(assessments)
      .where(eq(assessments.courseId, courseId));
    const workplace = await tx
      .select({ id: curriculumModules.id, code: curriculumModules.code })
      .from(studyUnitModules)
      .innerJoin(curriculumModules, eq(curriculumModules.id, studyUnitModules.curriculumModuleId))
      .where(and(eq(studyUnitModules.studyUnitId, studyUnitId), eq(curriculumModules.component, "workplace")))
      .orderBy(asc(curriculumModules.sortOrder));
    return { existing, guides, papers, workplace };
  });

  // Steps somebody arranged are theirs.
  if (existing.length > 0) return { added: 0, kept: true };

  let added = 0;
  // Its own material, and material filed in a later unit that also covers
  // this one, so a learner reaches it from here too (D57).
  const material = [...guides, ...shared.material.filter((one) => !guides.some((own) => own.id === one.id))]
    .filter((doc) => LEARNER_MATERIAL.has(doc.kind as DocumentKind) && !NOT_A_LEARNER_STEP.has(doc.kind as DocumentKind))
    .sort((a, b) => natural(a.filename, b.filename));
  for (const doc of material) {
    await addStep(session, { courseId, kind: "document", programmeDocumentId: doc.id, release: "open" });
    added += 1;
  }

  const workbooks = papers.filter((p) => p.purpose !== "summative").sort((a, b) => natural(a.title, b.title));
  const summatives = papers.filter((p) => p.purpose === "summative").sort((a, b) => natural(a.title, b.title));

  const workbookSteps: string[] = [];
  for (const [index, workbook] of workbooks.entries()) {
    // A workbook the alignment also lists for an earlier unit opens from the
    // start, so it can be begun there; it is handed in here (D57).
    const key = paperKey(workbook.title, "workbook");
    const startsEarlier = key !== null && shared.openWorkbooks.has(key);
    const step = await addStep(session, {
      courseId,
      kind: "assessment",
      assessmentId: workbook.id,
      release: startsEarlier || (material.length === 0 && index === 0) ? "open" : "sequential",
      // The first once the guide is opened; each after that once the one before is handed in.
      sequentialRule: index === 0 ? "opened" : "submitted",
    });
    workbookSteps.push(step.id);
    added += 1;
  }

  for (const summative of summatives) {
    const step = await addStep(session, {
      courseId,
      kind: "assessment",
      assessmentId: summative.id,
      release: workbookSteps.length > 0 ? "prerequisites" : "sequential",
      sequentialRule: "opened",
    });
    // Once every workbook has been marked.
    for (const required of workbookSteps) {
      await addPrerequisite(session, { stepId: step.id, requiredStepId: required, rule: "reviewed" });
    }
    added += 1;
  }

  for (const workplaceModule of workplace) {
    await addStep(session, { courseId, kind: "workplace", curriculumModuleId: workplaceModule.id, release: "open" });
    added += 1;
  }

  return { added, kept: false };
}

// ---------------------------------------------------------------------------
// Following the map after a change (D60 stage 4)
// ---------------------------------------------------------------------------

/**
 * Moves a learner step to the study unit its document is now filed in.
 *
 * Roland's programme map (24 November 2026) lets a person change a built
 * qualification's links. Until this, a guide or workbook moved to another
 * unit kept its step in the unit it was first built into, because steps a
 * person may have arranged are left alone. A step is now moved when the map
 * says it belongs elsewhere and no learner has opened it: the old step goes
 * and one is added in the new unit, after that unit's steps of the same
 * kind. A paper moves with its assessment only while nobody has sat it. A
 * step a learner has already opened stays where it is, and is listed for a
 * person to check, since moving it would lose that learner's record.
 *
 * Material shared with an earlier unit (D57) is in the right place in both.
 */
async function followTheMap(
  session: AuthenticatedSession,
  units: { id: string; code: string }[],
  shared: SharedLinks,
  report: BuildReport,
): Promise<number> {
  const codeOf = new Map(units.map((unit) => [unit.id, unit.code]));
  const unitIds = units.map((unit) => unit.id);
  if (unitIds.length === 0) return 0;

  const found = await withTenant(session.organisationId, async (tx) => {
    const placed = await tx
      .select({
        stepId: courseSteps.id,
        courseId: courseSteps.courseId,
        stepUnit: courses.studyUnitId,
        kind: courseSteps.kind,
        documentId: courseSteps.programmeDocumentId,
        assessmentId: courseSteps.assessmentId,
      })
      .from(courseSteps)
      .innerJoin(courses, eq(courses.id, courseSteps.courseId))
      .where(and(inArray(courses.studyUnitId, unitIds), inArray(courseSteps.kind, ["document", "assessment"])));
    const documents = await tx
      .select({ id: programmeDocuments.id, unit: programmeDocuments.studyUnitId, kind: programmeDocuments.kind, filename: programmeDocuments.filename, sha256: programmeDocuments.sha256 })
      .from(programmeDocuments)
      .where(inArray(programmeDocuments.studyUnitId, unitIds));
    // Which document each captured paper was read from.
    const papersRead = await tx
      .select({ assessmentId: assessmentPapers.assessmentId, sha256: captureJobs.paperSha256, purpose: assessments.purpose })
      .from(captureJobs)
      .innerJoin(assessmentPapers, eq(assessmentPapers.id, captureJobs.paperId))
      .innerJoin(assessments, eq(assessments.id, assessmentPapers.assessmentId))
      .where(isNotNull(captureJobs.committedAt));
    const opened = placed.length
      ? await tx.select({ stepId: stepProgress.stepId }).from(stepProgress).where(inArray(stepProgress.stepId, placed.map((one) => one.stepId)))
      : [];
    const sat = await tx
      .select({ assessmentId: assessmentPapers.assessmentId })
      .from(assessmentSubmissions)
      .innerJoin(assessmentPapers, eq(assessmentPapers.id, assessmentSubmissions.paperId));
    return { placed, documents, papersRead, opened: new Set(opened.map((one) => one.stepId)), sat: new Set(sat.map((one) => one.assessmentId)) };
  });

  const documentById = new Map(found.documents.map((one) => [one.id, one]));
  const documentBySha = new Map(found.documents.map((one) => [one.sha256, one]));
  const readFrom = new Map(found.papersRead.map((one) => [one.assessmentId, { document: documentBySha.get(one.sha256), purpose: one.purpose }]));
  const sharedInto = (documentId: string) =>
    new Set([...shared.material.entries()].filter(([, list]) => list.some((one) => one.id === documentId)).map(([code]) => code));

  let moved = 0;
  for (const step of found.placed) {
    const document =
      step.kind === "document" ? (step.documentId ? documentById.get(step.documentId) : undefined) : step.assessmentId ? readFrom.get(step.assessmentId)?.document : undefined;
    if (!document?.unit || !step.stepUnit || document.unit === step.stepUnit) continue;
    const here = codeOf.get(step.stepUnit) ?? "";
    const there = codeOf.get(document.unit) ?? "";
    if (step.kind === "document" && sharedInto(document.id).has(here)) continue;

    if (found.opened.has(step.stepId) || (step.assessmentId && found.sat.has(step.assessmentId))) {
      report.toCheck.push({
        studyUnit: here,
        what: `${document.filename} is now filed in ${there}, but learners have already opened it in ${here}, so it stays a step there as well. Remove that step by hand if it should not be there.`,
        href: null,
      });
      continue;
    }

    const targetCourse = await courseForStudyUnit(session, document.unit);
    const purpose = step.assessmentId ? readFrom.get(step.assessmentId)?.purpose : null;
    await withTenant(session.organisationId, async (tx) => {
      await tx.delete(courseSteps).where(eq(courseSteps.id, step.stepId));
      // The paper belongs to the unit it is filed in now.
      if (step.assessmentId) await tx.update(assessments).set({ courseId: targetCourse }).where(eq(assessments.id, step.assessmentId));
      await recordAudit(tx, {
        organisationId: session.organisationId,
        actorId: session.userId,
        action: "course.step_moved",
        entityType: "course_step",
        entityId: step.stepId,
        before: { studyUnit: here },
        after: { studyUnit: there, document: document.filename },
      });
    });

    // A unit not built yet gets every step when its turn comes; one already
    // built gets this one, after its steps of the same kind.
    const [already] = await withTenant(session.organisationId, (tx) =>
      tx.select({ id: courseSteps.id }).from(courseSteps).where(eq(courseSteps.courseId, targetCourse)).limit(1),
    );
    if (already) {
      const added =
        step.kind === "document"
          ? await addStep(session, { courseId: targetCourse, kind: "document", programmeDocumentId: document.id, release: "open" })
          : await addStep(session, {
              courseId: targetCourse,
              kind: "assessment",
              assessmentId: step.assessmentId!,
              release: "sequential",
              sequentialRule: purpose === "summative" ? "opened" : "submitted",
            });
      await placeAmongItsKind(session, targetCourse, added.id, step.kind === "document" ? "document" : purpose === "summative" ? "summative" : "workbook");
    }
    report.toCheck.push({ studyUnit: there, what: `${document.filename} moved from ${here} to ${there}, as the programme map says.`, href: null });
    moved += 1;
  }
  return moved;
}

/** Puts a step just after the last step of its own kind, keeping the rest of the order. */
async function placeAmongItsKind(session: AuthenticatedSession, courseId: string, stepId: string, group: "document" | "workbook" | "summative"): Promise<void> {
  const steps = await withTenant(session.organisationId, (tx) =>
    tx
      .select({ id: courseSteps.id, kind: courseSteps.kind, purpose: assessments.purpose })
      .from(courseSteps)
      .leftJoin(assessments, eq(assessments.id, courseSteps.assessmentId))
      .where(eq(courseSteps.courseId, courseId))
      .orderBy(asc(courseSteps.sortOrder)),
  );
  const groupOf = (one: (typeof steps)[number]) =>
    one.kind === "document" ? "document" : one.kind === "assessment" ? (one.purpose === "summative" ? "summative" : "workbook") : "other";
  const rank = { document: 0, workbook: 1, summative: 2 } as const;
  const rest = steps.filter((one) => one.id !== stepId);
  // After the last step of its group, or of an earlier group where it has none.
  let at = 0;
  rest.forEach((one, index) => {
    const g = groupOf(one);
    if (g !== "other" && rank[g] <= rank[group]) at = index + 1;
  });
  const order = [...rest.slice(0, at).map((one) => one.id), stepId, ...rest.slice(at).map((one) => one.id)];
  await reorderSteps(session, courseId, order);
}

// ---------------------------------------------------------------------------
// The build
// ---------------------------------------------------------------------------

export async function buildQualification(
  session: AuthenticatedSession,
  qualificationId: string,
): Promise<BuildReport> {
  assertSessionCan(session, "course:author");
  assertSessionCan(session, "assessment:author");

  const units = await withTenant(session.organisationId, (tx) =>
    tx
      .select({ id: studyUnits.id, code: studyUnits.code })
      .from(studyUnits)
      .where(eq(studyUnits.qualificationId, qualificationId))
      .orderBy(asc(studyUnits.sortOrder), asc(studyUnits.code)),
  );
  const documents = await capturableDocuments(session, qualificationId);
  const shared = await sharedLinksOf(session, qualificationId);

  const report: BuildReport = { units: [], toCheck: [], waiting: [] };
  // Steps first moved to where the programme map now files their documents.
  await followTheMap(session, units, shared, report);

  for (const unit of units) {
    const courseId = await courseForStudyUnit(session, unit.id);
    const candidates = await criteriaOfStudyUnit(session, unit.id);
    let captured = 0;

    /**
     * Reads one paper with its guide and commits it. `replacing` is a draft
     * paper captured earlier that this one takes the place of, removed only
     * once the new reading is known to be capturable.
     */
    const capture = async (document: (typeof documents)[number], replacing?: { paperId: string; assessmentId: string; code: string }) => {
      const paper = await readProgrammeDocumentForAuthoring(session, document.documentId);
      const guide = document.guide ? await readProgrammeDocumentForAuthoring(session, document.guide.documentId) : null;
      // Linked by what the two documents say rather than by their names: done,
      // and listed once for a person to confirm (Roland, 18 November 2026).
      if (document.guide?.linkedBy) {
        report.toCheck.push({
          studyUnit: unit.code,
          what: `${document.filename} was paired with ${document.guide.filename} by its content: ${document.guide.linkedBy} Check that this is its guide.`,
          href: null,
        });
      }
      const proposed = await proposeCapture(session, {
        qualificationId,
        paper: { filename: paper.filename, bytes: paper.bytes },
        guide: guide ? { filename: guide.filename, bytes: guide.bytes } : undefined,
      });
      const href = `/capture/${proposed.jobId}`;

      const blockers = blockersIn(proposed.proposal);
      if (blockers.length > 0) {
        report.waiting.push({
          studyUnit: unit.code,
          what: `${document.filename} was read but cannot be captured without a decision: ${blockers.slice(0, 2).join(" ")}${blockers.length > 2 ? ` There are ${blockers.length - 2} more.` : ""}`,
          href,
        });
        return false;
      }

      let text = "";
      try {
        text = readDocxText(paper.bytes);
      } catch {
        // Section headings are enough to resolve most codes.
      }
      const { perItem, unresolved } = resolvePaperCriteria(proposed.proposal, candidates, text);
      const assessmentId = replacing?.assessmentId ?? (await assessmentFor(session, courseId, document.title, document.kind));
      const version = versionOf(document.filename);
      if (replacing) {
        // Its sections, questions and criterion links go with it. Nobody has
        // sat it: that was checked before it was chosen for re-reading.
        await withTenant(session.organisationId, (tx) => tx.delete(assessmentPapers).where(eq(assessmentPapers.id, replacing.paperId)));
      }
      const committed = await commitCapture(session, {
        jobId: proposed.jobId,
        assessmentId,
        paperCode: replacing?.code ?? (version ? `V${version}` : "V1"),
        confirmed: proposed.proposal,
        criterionIds: {},
        itemCriterionIds: perItem,
        acknowledgedProblems: true,
      });

      const paperHref = `/papers/${committed.paperId}/preview`;
      for (const problem of proposed.problems) report.toCheck.push({ studyUnit: unit.code, what: `${document.filename}: ${problem}`, href: paperHref });
      for (const reason of unresolved) report.toCheck.push({ studyUnit: unit.code, what: `${document.filename}: ${reason}`, href: paperHref });
      if (!committed.published.ok) {
        report.waiting.push({
          studyUnit: unit.code,
          what: `${document.filename} was captured, but learners cannot answer it yet: ${committed.published.reasons.slice(0, 2).join(" ")}`,
          href: paperHref,
        });
      }
      return true;
    };

    const ofUnit = documents.filter((one) => one.studyUnitId === unit.id);
    for (const document of ofUnit.filter((one) => !one.captured)) {
      /*
       * A corrected version of a paper already read is read in place of it,
       * keeping its place and code, unless a learner has answered it (D67).
       */
      if (document.replaces) {
        const earlier = await replaceablePaper(session, document.replaces, qualificationId);
        if (earlier === "answered") {
          report.toCheck.push({
            studyUnit: unit.code,
            what: `${document.filename} is a corrected version, but learners have already answered the paper read from the earlier one, so that paper stays as it is.`,
            href: null,
          });
          continue;
        }
        if (earlier) {
          if (await capture(document, earlier)) {
            captured += 1;
            report.toCheck.push({ studyUnit: unit.code, what: `${document.filename} was read in place of its earlier version.`, href: null });
          }
          continue;
        }
      }
      if (await capture(document)) captured += 1;
    }

    /*
     * Building again re-reads what was captured badly. Roland, 2 October:
     * SU1's papers had been captured before the reader took model answers
     * from the guide, so they could not be opened to learners, and building
     * again left them as they were. A paper is re-read only while it is a
     * draft nobody has sat, still in the shape it was captured in (so
     * nobody has worked on it by hand), and short of something: a check it
     * fails, or a question linked to no criterion.
     */
    let reread = 0;
    for (const document of ofUnit.filter((one) => one.captured)) {
      const earlier = await rereadable(session, document.documentId, courseId);
      if (earlier && (await capture(document, earlier))) reread += 1;
    }

    const relinked = await relinkCourse(session, courseId, candidates);
    const steps = await buildSteps(session, courseId, unit.id, {
      material: shared.material.get(unit.code) ?? [],
      openWorkbooks: shared.sharedWithEarlier.get(unit.code) ?? new Set(),
    });
    report.units.push({ code: unit.code, courseId, captured, reread, relinked, stepsAdded: steps.added, stepsKept: steps.kept });
  }

  await withTenant(session.organisationId, (tx) =>
    recordAudit(tx, {
      organisationId: session.organisationId,
      actorId: session.userId,
      action: "qualification.built",
      entityType: "qualification",
      entityId: qualificationId,
      after: {
        units: report.units,
        toCheck: report.toCheck.length,
        waiting: report.waiting.length,
      },
    }),
  );

  return report;
}

/** What the qualification navigator lists: the qualification and each study unit's course. */
export async function qualificationNavigation(
  session: AuthenticatedSession,
  qualificationId: string,
): Promise<{ units: { code: string; title: string; courseId: string | null }[] }> {
  return withTenant(session.organisationId, async (tx) => {
    const rows = await tx
      .select({ code: studyUnits.code, title: studyUnits.title, courseId: courses.id })
      .from(studyUnits)
      .leftJoin(courses, eq(courses.studyUnitId, studyUnits.id))
      .where(eq(studyUnits.qualificationId, qualificationId))
      .orderBy(asc(studyUnits.sortOrder), asc(studyUnits.code));
    // One course per study unit; a second version would list the unit twice.
    const units = new Map<string, { code: string; title: string; courseId: string | null }>();
    for (const row of rows) if (!units.has(row.code)) units.set(row.code, row);
    return { units: [...units.values()] };
  });
}

/** The qualification a study unit's course belongs to, for the navigator on its page. */
export async function qualificationOfCourse(session: AuthenticatedSession, courseId: string): Promise<string | null> {
  const [row] = await withTenant(session.organisationId, (tx) =>
    tx
      .select({ qualificationId: studyUnits.qualificationId })
      .from(courses)
      .innerJoin(studyUnits, eq(studyUnits.id, courses.studyUnitId))
      .where(eq(courses.id, courseId)),
  );
  return row?.qualificationId ?? null;
}

/** One sentence saying what a build did, for the notice after it. */
export function buildSummary(report: BuildReport): string {
  const units = report.units.length;
  // Heidi, 17 November 2026, building SP-260508 before its alignment document
  // had been read: four times "Built 0 study units ... make it live".
  if (units === 0) {
    return "Nothing was built: this qualification has no study units yet. Upload the alignment document first, then build.";
  }
  const captured = report.units.reduce((sum, unit) => sum + unit.captured, 0);
  const steps = report.units.reduce((sum, unit) => sum + unit.stepsAdded, 0);
  const reread = report.units.reduce((sum, unit) => sum + unit.reread, 0);
  const parts = [
    `Built ${units} ${units === 1 ? "study unit" : "study units"}`,
    `${captured} ${captured === 1 ? "paper" : "papers"} captured`,
    ...(reread > 0 ? [`${reread} ${reread === 1 ? "paper" : "papers"} read again from ${reread === 1 ? "its guide" : "their guides"}`] : []),
    `${steps} ${steps === 1 ? "step" : "steps"} laid out`,
  ];
  const waiting = report.waiting.length > 0 ? ` ${report.waiting.length} ${report.waiting.length === 1 ? "thing needs" : "things need"} a person.` : "";
  return `${parts.join(", ")}, all in draft. Check it and make it live from the qualification's verification page.${waiting}`;
}

// ---------------------------------------------------------------------------
// Verifying, and making it live
// ---------------------------------------------------------------------------

export type UnitVerification = {
  id: string;
  code: string;
  title: string;
  courseId: string | null;
  live: boolean;
  steps: number;
  assessments: { id: string; title: string; purpose: string; status: string; papers: number; answerable: number; unlinked: number }[];
  /** Holds the whole qualification back. */
  blocking: Finding[];
  /** Worth a look; does not hold it back. */
  toCheck: Finding[];
  /**
   * Papers the alignment document lists for this unit that are done in a
   * later one: "SU2: Formative Workbook 1". SP-260508 lists Workbook 1 for SU1
   * and SU2; it is done once, after SU2 (Roland, 19 November 2026).
   */
  assessedWith: { code: string; title: string }[];
  /** The other side: papers done here that the alignment document also lists for an earlier unit. */
  alsoCovers: { code: string; title: string }[];
};

export type Verification = {
  units: UnitVerification[];
  /** What concerns the programme as a whole rather than one study unit (D62). */
  programme: { blocking: Finding[]; toCheck: Finding[] };
  /** Findings that would hold it back, accepted with a reason (D62). */
  accepted: Finding[];
  /** Every study unit live. */
  live: boolean;
  /** Nothing holding it back. */
  ready: boolean;
  /** Built at all: at least one study unit has its course. */
  built: boolean;
  /**
   * Somebody confirmed they have checked it, since it was last built (Roland,
   * 3 December 2026: the guide must move to "Checked", then to "Make live").
   */
  checked: boolean;
};

/** Whether "I have checked it" was pressed after the last build. */
async function checkedSinceBuild(session: AuthenticatedSession, qualificationId: string): Promise<boolean> {
  return withTenant(session.organisationId, async (tx) => {
    const latest = async (action: string) =>
      (
        await tx
          .select({ at: auditLog.occurredAt })
          .from(auditLog)
          .where(and(eq(auditLog.entityId, qualificationId), eq(auditLog.action, action)))
          .orderBy(desc(auditLog.occurredAt))
          .limit(1)
      )[0]?.at ?? null;
    const checked = await latest("qualification.checked");
    const built = await latest("qualification.built");
    return Boolean(checked && (!built || checked > built));
  });
}

/** Records that somebody has checked a built qualification, ready to make it live. */
export async function confirmChecked(
  session: AuthenticatedSession,
  qualificationId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  assertSessionCan(session, "course:publish");
  // The button is greyed out while anything holds it back; this is the same
  // rule enforced where it counts.
  const verification = await verificationOf(session, qualificationId);
  if (!verification.ready) return { ok: false, error: "Correct what holds it back first. Each item is listed on this page." };
  await withTenant(session.organisationId, (tx) =>
    recordAudit(tx, {
      organisationId: session.organisationId,
      actorId: session.userId,
      actorRole: session.roles[0],
      action: "qualification.checked",
      entityType: "qualification",
      entityId: qualificationId,
      after: { checked: true },
    }),
  );
  return { ok: true };
}

export async function verificationOf(
  session: AuthenticatedSession,
  qualificationId: string,
): Promise<Verification> {
  assertSessionCan(session, "course:read");

  const units = await withTenant(session.organisationId, async (tx) => {
    const list = await tx
      .select({ id: studyUnits.id, code: studyUnits.code, title: studyUnits.title })
      .from(studyUnits)
      .where(eq(studyUnits.qualificationId, qualificationId))
      .orderBy(asc(studyUnits.sortOrder), asc(studyUnits.code));
    return Promise.all(
      list.map(async (unit) => {
        const [course] = await tx
          .select({ id: courses.id, status: courses.status })
          .from(courses)
          .where(eq(courses.studyUnitId, unit.id))
          .limit(1);
        const steps = course ? await tx.select({ id: courseSteps.id }).from(courseSteps).where(eq(courseSteps.courseId, course.id)) : [];
        const papers = course
          ? await tx
              .select({
                assessmentId: assessments.id,
                title: assessments.title,
                purpose: assessments.purpose,
                status: assessments.status,
                paperId: assessmentPapers.id,
                paperStatus: assessmentPapers.status,
              })
              .from(assessments)
              .leftJoin(assessmentPapers, eq(assessmentPapers.assessmentId, assessments.id))
              .where(eq(assessments.courseId, course.id))
              // In the order a learner walks them, then by name. Unordered,
              // they came out as the database chose (Cecelia, 19 October 2026).
              .orderBy(asc(STEP_ORDER), asc(assessments.title), asc(assessmentPapers.sortOrder))
          : [];
        const paperIds = papers.map((p) => p.paperId).filter(Boolean) as string[];
        const unlinked = paperIds.length
          ? await tx
              .select({ paperId: assessmentSections.paperId, itemId: assessmentItems.id })
              .from(assessmentItems)
              .innerJoin(assessmentSections, eq(assessmentSections.id, assessmentItems.sectionId))
              .leftJoin(assessmentItemCriteria, eq(assessmentItemCriteria.itemId, assessmentItems.id))
              .where(and(inArray(assessmentSections.paperId, paperIds), isNull(assessmentItemCriteria.id)))
          : [];
        const uncommitted = await tx
          .select({ id: captureJobs.id, filename: captureJobs.paperFilename, sha256: captureJobs.paperSha256, uploadedAt: captureJobs.uploadedAt })
          .from(captureJobs)
          .innerJoin(programmeDocuments, eq(programmeDocuments.sha256, captureJobs.paperSha256))
          .where(
            and(
              eq(captureJobs.qualificationId, qualificationId),
              isNull(captureJobs.committedAt),
              eq(programmeDocuments.studyUnitId, unit.id),
              // Not a paper already committed by a later capture: an abandoned
              // reading is not work waiting for anybody.
              sql`not exists (select 1 from capture_jobs done where done.qualification_id = ${qualificationId} and done.paper_sha256 = ${captureJobs.paperSha256} and done.committed_at is not null)`,
            ),
          )
          .orderBy(desc(captureJobs.uploadedAt));
        // One line per paper: its latest reading.
        const seenPapers = new Set<string | null>();
        const waitingJobs = uncommitted.filter((job) => (seenPapers.has(job.sha256) ? false : (seenPapers.add(job.sha256), true)));
        const assessable = await tx
          .select({ id: curriculumModules.id })
          .from(studyUnitModules)
          .innerJoin(curriculumModules, eq(curriculumModules.id, studyUnitModules.curriculumModuleId))
          .where(and(eq(studyUnitModules.studyUnitId, unit.id), ne(curriculumModules.component, "workplace")))
          .limit(1);
        /*
         * Where this unit's criteria are assessed by another unit's papers.
         * SP-260508 assesses SU1 and SU2 together in a summative after SU2
         * (17 November 2026), so SU1 has no papers of its own and is still
         * assessed: its modules' criteria are linked from SU2's questions.
         */
        const [assessedIn] = await tx
          .select({ code: studyUnits.code })
          .from(assessmentItemCriteria)
          .innerJoin(assessmentItems, eq(assessmentItems.id, assessmentItemCriteria.itemId))
          .innerJoin(assessmentSections, eq(assessmentSections.id, assessmentItems.sectionId))
          .innerJoin(assessmentPapers, eq(assessmentPapers.id, assessmentSections.paperId))
          .innerJoin(assessments, eq(assessments.id, assessmentPapers.assessmentId))
          .innerJoin(courses, eq(courses.id, assessments.courseId))
          .innerJoin(studyUnits, eq(studyUnits.id, courses.studyUnitId))
          .innerJoin(assessmentCriteria, eq(assessmentCriteria.id, assessmentItemCriteria.criterionId))
          .innerJoin(
            studyUnitModules,
            and(eq(studyUnitModules.curriculumModuleId, assessmentCriteria.curriculumModuleId), eq(studyUnitModules.studyUnitId, unit.id)),
          )
          .where(and(eq(studyUnits.qualificationId, qualificationId), ne(studyUnits.id, unit.id)))
          .limit(1);
        return { unit, course, steps: steps.length, papers, unlinked, waitingJobs, assessable: assessable.length > 0, assessedIn: assessedIn?.code ?? null };
      }),
    );
  });

  const result: UnitVerification[] = [];
  for (const { unit, course, steps, papers, unlinked, waitingJobs, assessable, assessedIn } of units) {
    const blocking: Finding[] = [];
    const toCheck: Finding[] = [];
    const byAssessment = new Map<string, UnitVerification["assessments"][number]>();
    for (const row of papers) {
      const entry =
        byAssessment.get(row.assessmentId) ??
        { id: row.assessmentId, title: row.title, purpose: row.purpose, status: row.status, papers: 0, answerable: 0, unlinked: 0 };
      if (row.paperId) {
        entry.papers += 1;
        if (row.paperStatus === "published") entry.answerable += 1;
        entry.unlinked += unlinked.filter((u) => u.paperId === row.paperId).length;
      }
      byAssessment.set(row.assessmentId, entry);
    }

    if (!course) {
      blocking.push({
        studyUnit: unit.code,
        what: `${unit.code} has not been built yet.`,
        href: null,
        key: `unbuilt:${unit.id}`,
        where: `${unit.code} ${unit.title}`,
        fix: "Select Build again at the top of this page.",
        acceptable: false,
      });
    } else {
      // The alignment matrix can say every criterion is assessed by papers
      // the platform has never been given, and the coverage check takes its
      // word. A unit with nothing for a learner to answer could then be
      // finished without anybody being assessed. A unit of workplace modules
      // only is signed off at work, not answered on paper.
      if (assessable && byAssessment.size === 0 && course.status !== "published" && assessedIn) {
        toCheck.push({
          studyUnit: unit.code,
          what: `${unit.code} has no workbooks or assessments of its own. Its criteria are assessed in ${assessedIn}'s papers, so a learner is assessed on it there.`,
          href: null,
          key: `assessed-elsewhere:${unit.id}`,
          where: `${unit.code} ${unit.title}`,
          fix: `Nothing, if the alignment document means ${unit.code} to be assessed in ${assessedIn}.`,
        });
      } else if (assessable && byAssessment.size === 0 && course.status !== "published") {
        blocking.push({
          studyUnit: unit.code,
          what: `${unit.code} has no workbooks or assessments, so a learner could finish it without being assessed.`,
          href: `/qualifications/${qualificationId}?view=build#material`,
          key: `no-papers:${unit.id}`,
          where: `${unit.code} ${unit.title}`,
          fix: `Add ${unit.code}'s workbooks and assessments, with their assessor guides, to the programme's documents, then select Build again. If ${unit.code} is meant to have none, accept it with the reason.`,
          acceptable: true,
        });
      }
      if (course.status !== "published") {
        const checks = await coursePublishChecks(session, course.id);
        if (!checks.ok) {
          for (const [index, reason] of checks.reasons.entries()) {
            blocking.push({
              studyUnit: unit.code,
              what: reason,
              href: `/courses/${course.id}`,
              key: `course:${course.id}:${index}`,
              where: `${unit.code} ${unit.title}`,
              fix: "Open the study unit (the link) and correct what it names.",
              acceptable: false,
            });
          }
        }
      }
      for (const assessment of byAssessment.values()) {
        if (assessment.answerable === 0) {
          // Why, not only that. Roland, 2 October: "the system doesn't help to
          // indicate what is wrong." A paper that fails its own checks says
          // which question and what is missing.
          const draftPapers = papers.filter((row) => row.assessmentId === assessment.id && row.paperId).map((row) => row.paperId!);
          if (draftPapers.length === 0) {
            blocking.push({
              studyUnit: unit.code,
              what: `"${assessment.title}" has no paper captured yet.`,
              href: `/courses/${course.id}/assessments`,
              key: `no-paper:${assessment.id}`,
              where: `${unit.code}, "${assessment.title}"`,
              fix: "Add the paper and its assessor guide to the programme's documents and select Build again, or capture it by hand from the link.",
              acceptable: false,
            });
          }
          // One finding a paper, linking to the paper and to the assessor
          // guide it was read with (Heidi, 5 October 2026). A paper that
          // passes its checks is opened when the qualification is made live,
          // so it holds nothing back.
          for (const paperId of draftPapers) {
            const reasons = await paperProblems(session, paperId);
            if (reasons.length === 0) continue;
            const guideId = await guideDocumentOf(session, paperId, qualificationId);
            // Marks that do not add up can be corrected in the document from here (D68).
            const mismatched = reasons.some((reason) => /but its questions add up to/.test(reason))
              ? await markMismatches(session, paperId).catch(() => null)
              : null;
            blocking.push({
              studyUnit: unit.code,
              what: `"${assessment.title}" cannot be answered yet: ${reasons.slice(0, 3).join(" ")}${reasons.length > 3 ? ` There are ${reasons.length - 3} more like these.` : ""}`,
              href: `/papers/${paperId}/preview`,
              guideHref: guideId ? `/api/programme-documents/${guideId}` : null,
              key: `paper:${paperId}`,
              where: `${unit.code}, "${assessment.title}"${guideId ? " and its assessor guide" : ""}`,
              fix: guideId
                ? "Add what is missing to the assessor guide, upload the corrected guide on the Programme map or the documents page, and select Build again. A single answer can also be entered on the paper (the link)."
                : "This paper has no assessor guide. Add its guide to the programme's documents, or choose it on the Programme map, and select Build again.",
              acceptable: false,
              marks: mismatched && mismatched.sections.length > 0 && mismatched.documentId ? { paperId, sections: mismatched.sections } : undefined,
            });
          }
        }
        // A question linked to no criterion is not reported: workbooks are
        // taken as they are (Heidi, 5 October 2026).
      }
    }
    for (const job of waitingJobs) {
      blocking.push({
        studyUnit: unit.code,
        what: `${job.filename} is waiting for a person to review it in Capture.`,
        href: `/capture/${job.id}`,
        key: `capture:${job.sha256}`,
        where: job.filename,
        fix: "Open it (the link), answer what it asks, and commit it.",
        acceptable: false,
      });
    }
    // A deck that could not be turned into a PDF: learners can still download
    // it, so it holds nothing back, but it is said (D56).
    const unconverted = await withTenant(session.organisationId, (tx) =>
      tx
        .select({ id: programmeDocuments.id, filename: programmeDocuments.filename, note: programmeDocuments.pdfNote })
        .from(programmeDocuments)
        .where(and(eq(programmeDocuments.studyUnitId, unit.id), isNull(programmeDocuments.pdfStorageKey), isNotNull(programmeDocuments.pdfNote))),
    );
    for (const deck of unconverted) {
      toCheck.push({
        studyUnit: unit.code,
        what: `${deck.filename}: ${deck.note}`,
        href: `/documents/${deck.id}`,
        key: `deck:${deck.id}`,
        where: deck.filename,
        fix: "Learners can still download the deck. To have it read on screen, save it as a PDF and upload that in its place.",
      });
    }

    result.push({
      id: unit.id,
      code: unit.code,
      title: unit.title,
      courseId: course?.id ?? null,
      live: course?.status === "published",
      steps,
      assessments: [...byAssessment.values()],
      blocking,
      toCheck,
      assessedWith: [],
      alsoCovers: [],
    });
  }

  // Where the alignment document lists one paper for several units.
  const alignment = await withTenant(session.organisationId, (tx) =>
    tx
      .select({ text: programmeDocuments.extractedText })
      .from(programmeDocuments)
      .where(and(eq(programmeDocuments.qualificationId, qualificationId), eq(programmeDocuments.kind, "alignment_matrix"))),
  );
  const listed = bestAlignmentUnits(alignment.map((one) => one.text));
  const keyOf = (assessment: UnitVerification["assessments"][number]) =>
    paperKey(assessment.title, assessment.purpose === "summative" ? "summative_assessment" : "workbook");
  for (const unit of result) {
    const keys = listed.find((one) => one.code === unit.code)?.papers ?? [];
    for (const key of keys) {
      if (unit.assessments.some((assessment) => keyOf(assessment) === key)) continue;
      for (const other of result) {
        if (other === unit) continue;
        const found = other.assessments.find((assessment) => keyOf(assessment) === key);
        if (found) {
          unit.assessedWith.push({ code: other.code, title: found.title });
          other.alsoCovers.push({ code: unit.code, title: found.title });
        }
      }
    }
  }

  /*
   * A unit the alignment assesses with a later unit's papers has them (D65,
   * 1 December 2026). The RPL Advisor's SU3 begins Workbook 2, which is filed
   * with SU4 and handed in there (D57), and learners open it from SU3; the
   * check still said "SU3 has no workbooks or assessments" and held the whole
   * programme back, so it could not go live. The page says what it is
   * assessed with instead.
   */
  for (const unit of result) {
    if (unit.assessedWith.length === 0) continue;
    unit.blocking = unit.blocking.filter((finding) => finding.key !== `no-papers:${unit.id}`);
    unit.toCheck = unit.toCheck.filter((finding) => finding.key !== `assessed-elsewhere:${unit.id}`);
  }

  const programme = await programmeFindings(session, qualificationId);

  // Accepted with a reason: passed, and shown as accepted (D62). An
  // acceptance whose finding has gone (its cause put right) is left unused.
  const acceptances = await acceptancesOf(session, qualificationId);
  const accepted: Finding[] = [];
  const open = (list: Finding[]) =>
    list.filter((finding) => {
      const given = finding.key && finding.acceptable ? acceptances.get(finding.key) : undefined;
      if (!given) return true;
      accepted.push({ ...finding, accepted: given });
      return false;
    });
  for (const unit of result) unit.blocking = open(unit.blocking);
  programme.blocking = open(programme.blocking);

  return {
    units: result,
    programme,
    accepted,
    live: result.length > 0 && result.every((unit) => unit.live),
    ready: result.length > 0 && programme.blocking.length === 0 && result.every((unit) => unit.blocking.length === 0),
    built: result.some((unit) => unit.courseId !== null),
    checked: await checkedSinceBuild(session, qualificationId),
  };
}

/**
 * What concerns the programme as a whole (D62, 25 November 2026).
 *
 * A filed alignment matrix or schedule that maps another programme holds it
 * back: it is the wrong document in the programme's record, whether or not
 * anything reads it (Roland: "It's wrong - surely ... it should be
 * replaced"). A file the platform could not recognise is worth a look.
 */
async function programmeFindings(session: AuthenticatedSession, qualificationId: string): Promise<{ blocking: Finding[]; toCheck: Finding[] }> {
  const { qualification, documents } = await withTenant(session.organisationId, async (tx) => {
    const [qualification] = await tx
      .select({ code: qualifications.curriculumCode, saqaId: qualifications.saqaId, title: qualifications.title })
      .from(qualifications)
      .where(eq(qualifications.id, qualificationId));
    const documents = await tx
      .select({
        id: programmeDocuments.id,
        kind: programmeDocuments.kind,
        filename: programmeDocuments.filename,
        text: programmeDocuments.extractedText,
        supersedesId: programmeDocuments.supersedesId,
        unit: programmeDocuments.studyUnitId,
      })
      .from(programmeDocuments)
      .where(eq(programmeDocuments.qualificationId, qualificationId));
    return { qualification, documents };
  });
  const replaced = new Set(documents.map((one) => one.supersedesId).filter(Boolean));
  const current = documents.filter((one) => !replaced.has(one.id));
  const blocking: Finding[] = [];
  const toCheck: Finding[] = [];

  for (const document of current) {
    if (document.kind !== "alignment_matrix" && document.kind !== "rollout_schedule") continue;
    const foreign = foreignCurriculum(document.text ?? "", qualification?.code ?? null, [qualification?.saqaId ?? null]);
    if (!foreign) continue;
    blocking.push({
      studyUnit: null,
      what: `${document.filename} maps curriculum ${foreign}, not this programme's (${qualification?.code}). It is the wrong document for this programme.`,
      href: `/documents/${document.id}`,
      key: `foreign:${document.id}`,
      where: `${document.filename}, filed with the whole programme`,
      fix: "Open it (the link) and select Remove from this programme; take it out of the folder it came from too, so it is not uploaded again. If this programme needs a matrix, upload its own. If it is kept on purpose, for example as reading, accept it with the reason.",
      acceptable: true,
    });
  }

  // Only a file filed for no study unit and on no learner's path: one filed in
  // a unit as "other" (SP-260508's practical tools) still reaches learners.
  const onAPath = new Set(
    (
      await withTenant(session.organisationId, (tx) =>
        tx
          .select({ id: courseSteps.programmeDocumentId })
          .from(courseSteps)
          .innerJoin(programmeDocuments, eq(programmeDocuments.id, courseSteps.programmeDocumentId))
          .where(eq(programmeDocuments.qualificationId, qualificationId)),
      )
    ).map((row) => row.id),
  );
  for (const document of current) {
    if (document.kind !== "other" || document.unit || onAPath.has(document.id)) continue;
    toCheck.push({
      studyUnit: null,
      what: `${document.filename} was not recognised and is filed for no study unit, so nothing uses it.`,
      href: `/documents/${document.id}`,
      key: `other:${document.id}`,
      where: document.filename,
      fix: "Say what it is on the Programme map. If it does not belong to this programme, open it (the link) and select Remove from this programme, keeping it in the Library if it is needed elsewhere.",
    });
  }

  return { blocking, toCheck };
}

/** The acceptances given for a qualification's findings, by finding key. */
async function acceptancesOf(session: AuthenticatedSession, qualificationId: string): Promise<Map<string, { reason: string; by: string | null; at: Date }>> {
  const rows = await withTenant(session.organisationId, (tx) =>
    tx
      .select({ key: findingAcceptances.findingKey, reason: findingAcceptances.reason, at: findingAcceptances.acceptedAt, first: users.firstName, last: users.lastName })
      .from(findingAcceptances)
      .leftJoin(users, eq(users.id, findingAcceptances.acceptedById))
      .where(eq(findingAcceptances.qualificationId, qualificationId)),
  );
  return new Map(rows.map((row) => [row.key, { reason: row.reason, by: row.first ? `${row.first} ${row.last ?? ""}`.trim() : null, at: row.at }]));
}

/**
 * Accepts a finding that holds the programme back, with the reason (D62).
 * Only a finding that can be accepted, and only with a reason a reader can
 * act on: at least fifteen characters. Recorded in the audit trail.
 */
export async function acceptFinding(
  session: AuthenticatedSession,
  qualificationId: string,
  findingKey: string,
  reason: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  assertSessionCan(session, "course:publish");
  const why = reason.trim();
  if (why.length < 15) return { ok: false, error: "Give the reason in a sentence. It is kept with the programme for anyone checking it later." };
  const verification = await verificationOf(session, qualificationId);
  const finding = [...verification.programme.blocking, ...verification.units.flatMap((unit) => unit.blocking)].find((one) => one.key === findingKey);
  if (!finding) return { ok: false, error: "That is no longer holding the programme back." };
  if (!finding.acceptable) return { ok: false, error: "That cannot be accepted as it is. It has to be put right." };
  await withTenant(session.organisationId, async (tx) => {
    await tx
      .insert(findingAcceptances)
      .values({ organisationId: session.organisationId, qualificationId, findingKey, what: finding.what, reason: why, acceptedById: session.userId })
      .onConflictDoUpdate({ target: [findingAcceptances.qualificationId, findingAcceptances.findingKey], set: { reason: why, what: finding.what, acceptedById: session.userId, acceptedAt: new Date() } });
    await recordAudit(tx, {
      organisationId: session.organisationId,
      actorId: session.userId,
      action: "qualification.finding_accepted",
      entityType: "qualification",
      entityId: qualificationId,
      after: { finding: finding.what, reason: why },
    });
  });
  return { ok: true };
}

/** Withdraws an acceptance: the finding holds the programme back again. */
export async function withdrawAcceptance(session: AuthenticatedSession, qualificationId: string, findingKey: string): Promise<void> {
  assertSessionCan(session, "course:publish");
  await withTenant(session.organisationId, async (tx) => {
    const [gone] = await tx
      .delete(findingAcceptances)
      .where(and(eq(findingAcceptances.qualificationId, qualificationId), eq(findingAcceptances.findingKey, findingKey)))
      .returning({ what: findingAcceptances.what, reason: findingAcceptances.reason });
    if (gone) {
      await recordAudit(tx, {
        organisationId: session.organisationId,
        actorId: session.userId,
        action: "qualification.finding_acceptance_withdrawn",
        entityType: "qualification",
        entityId: qualificationId,
        before: { finding: gone.what, reason: gone.reason },
      });
    }
  });
}

/**
 * The one act that makes a built qualification live: every study unit's
 * assessments and course published together, or nothing at all while any
 * check fails (Roland's choice, 2 October: hold everything, show why).
 */
export async function verifyAndPublish(
  session: AuthenticatedSession,
  qualificationId: string,
): Promise<{ ok: true; published: number } | { ok: false; blocking: Finding[] }> {
  assertSessionCan(session, "course:publish");
  assertSessionCan(session, "assessment:author");

  const verification = await verificationOf(session, qualificationId);
  // Accepted findings are already taken out; what is left holds it back (D62).
  const blocking = [...verification.programme.blocking, ...verification.units.flatMap((unit) => unit.blocking)];
  if (blocking.length > 0) return { ok: false, blocking };

  let published = 0;
  for (const unit of verification.units) {
    if (!unit.courseId || unit.live) continue;
    for (const assessment of unit.assessments) {
      // Papers that passed their checks but were never opened: opened now.
      for (const paperId of await draftPaperIds(session, assessment.id)) {
        const opened = await publishPaper(session, paperId);
        if (!opened.ok) return { ok: false, blocking: opened.reasons.map((what) => ({ studyUnit: unit.code, what, href: `/courses/${unit.courseId}/assessments` })) };
      }
      if (assessment.status !== "published") await publishAssessment(session, assessment.id);
    }
    const result = await publishCourse(session, unit.courseId);
    // Checked a moment ago; a refusal now means something changed underneath.
    if (!result.ok) return { ok: false, blocking: result.reasons.map((what) => ({ studyUnit: unit.code, what, href: `/courses/${unit.courseId}` })) };
    published += 1;
    // A cohort formed for the whole qualification gains the unit now it is live.
    if (session.permissions.includes("enrolment:manage")) await enrolCohortsOnCourse(session, unit.courseId);
  }

  await withTenant(session.organisationId, (tx) =>
    recordAudit(tx, {
      organisationId: session.organisationId,
      actorId: session.userId,
      action: "qualification.verified",
      entityType: "qualification",
      entityId: qualificationId,
      after: { studyUnitsPublished: published },
    }),
  );

  return { ok: true, published };
}
