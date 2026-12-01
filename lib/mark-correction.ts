/**
 * Marks that do not add up, corrected in the document itself (job sheet D68,
 * Roland, 1 December 2026: "The LMS must load correct documents ... I don't
 * see the point of keeping an incorrect document").
 *
 * The platform cannot tell which figure is wrong: 121151 SU5 Workbook 1's
 * Part D states 20 marks and its questions add up to 24, and either the total
 * or a question's marks may be the mistake. So the person says which, and the
 * platform writes that into the Word file: the section heading's total, or the
 * questions' marks in the order they are printed. The corrected file is filed
 * in place of the earlier one (lib/document-correction.ts), the paper is read
 * again from it, and the change is in the audit trail with who and why.
 *
 * Only where the figures can be found without doubt: the heading's total by
 * the section's title, and the questions' marks only when the section prints
 * exactly one mark per question, matching what was read. Anything else is
 * refused with the reason, and is corrected by hand in the document.
 */
import { asc, desc, eq } from "drizzle-orm";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { withTenant } from "@/db/client";
import { assessmentItems, assessmentSections, captureJobs, programmeDocuments } from "@/db/schema";
import { recordAudit } from "./audit";
import { uploadCorrectedVersion } from "./document-correction";
import { getObject } from "./storage";
import { assertSessionCan, type AuthenticatedSession } from "./session";

export class MarkCorrectionError extends Error {}

export type MarkMismatch = {
  sectionIndex: number;
  title: string;
  stated: number;
  total: number;
  items: { number: string; points: number }[];
};

/** A paper's sections whose stated total and questions disagree, with its source document. */
export async function markMismatches(
  session: AuthenticatedSession,
  paperId: string,
): Promise<{ documentId: string | null; filename: string | null; documents: { id: string; filename: string }[]; sections: MarkMismatch[] }> {
  assertSessionCan(session, "assessment:author");
  return withTenant(session.organisationId, async (tx) => {
    const sections = await tx
      .select({ id: assessmentSections.id, title: assessmentSections.title, markTotal: assessmentSections.markTotal })
      .from(assessmentSections)
      .where(eq(assessmentSections.paperId, paperId))
      .orderBy(asc(assessmentSections.sortOrder));
    const items = sections.length
      ? await tx
          .select({ sectionId: assessmentItems.sectionId, points: assessmentItems.points })
          .from(assessmentItems)
          .innerJoin(assessmentSections, eq(assessmentSections.id, assessmentItems.sectionId))
          .where(eq(assessmentSections.paperId, paperId))
          .orderBy(asc(assessmentItems.sortOrder))
      : [];
    const [job] = await tx
      .select({ proposal: captureJobs.proposal, sha: captureJobs.paperSha256, guideSha: captureJobs.guideSha256 })
      .from(captureJobs)
      .where(eq(captureJobs.paperId, paperId))
      .orderBy(desc(captureJobs.committedAt))
      .limit(1);
    const read = (job?.proposal ?? null) as { sections?: { items?: { number?: string }[] }[] } | null;

    const found: MarkMismatch[] = [];
    for (const [sectionIndex, section] of sections.entries()) {
      const own = items.filter((item) => item.sectionId === section.id);
      const total = Math.round(own.reduce((sum, item) => sum + Number(item.points), 0) * 100) / 100;
      if (own.length === 0 || section.markTotal === null || Number(section.markTotal) === total) continue;
      found.push({
        sectionIndex,
        title: section.title,
        stated: Number(section.markTotal),
        total,
        items: own.map((item, index) => ({ number: read?.sections?.[sectionIndex]?.items?.[index]?.number ?? String(index + 1), points: Number(item.points) })),
      });
    }

    // The documents it was read from, the paper and then its assessor guide,
    // each provided no corrected version replaces it already: the marks may be
    // printed in either (121151 SU5 Workbook 1 prints them in its guide only).
    const current = async (sha: string | null) => {
      if (!sha) return null;
      const versions = await tx
        .select({ id: programmeDocuments.id, filename: programmeDocuments.filename })
        .from(programmeDocuments)
        .where(eq(programmeDocuments.sha256, sha));
      for (const version of versions) {
        const [later] = await tx.select({ id: programmeDocuments.id }).from(programmeDocuments).where(eq(programmeDocuments.supersedesId, version.id)).limit(1);
        if (!later) return version;
      }
      return null;
    };
    const documents = [await current(job?.sha ?? null), await current(job?.guideSha ?? null)].filter((one): one is { id: string; filename: string } => Boolean(one));
    return { documentId: documents[0]?.id ?? null, filename: documents[0]?.filename ?? null, documents, sections: found };
  });
}

// ---------------------------------------------------------------------------
// Editing the Word file
// ---------------------------------------------------------------------------

const MARKS = /([([]\s*)(\d+(?:[.,]\d+)?)(\s*Marks?\b[^)\]]*[)\]])/gi;

const decode = (text: string) =>
  text.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
const encode = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const plain = (text: string) => text.replace(/\s+/g, " ").trim().toLowerCase();
const sameNumber = (written: string, value: number) => Number(written.replace(",", ".")) === value;
const formatted = (value: number) => (Number.isInteger(value) ? String(value) : String(value).replace(".", ","));

type Paragraph = { start: number; end: number; xml: string; text: string };

function paragraphsOf(xml: string): Paragraph[] {
  const out: Paragraph[] = [];
  for (const match of xml.matchAll(/<w:p[ >][\s\S]*?<\/w:p>/g)) {
    const texts = [...match[0].matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)].map((t) => decode(t[1]));
    out.push({ start: match.index!, end: match.index! + match[0].length, xml: match[0], text: texts.join("") });
  }
  return out;
}

/** The paragraph with its text replaced: all of it in the first run, the others emptied. */
function withText(paragraph: Paragraph, text: string): string {
  let first = true;
  return paragraph.xml.replace(/<w:t(?:\s[^>]*)?>[\s\S]*?<\/w:t>/g, () => {
    if (!first) return "<w:t></w:t>";
    first = false;
    return `<w:t xml:space="preserve">${encode(text)}</w:t>`;
  });
}

/**
 * Applies a correction to one section of the paper's Word file. `total` is
 * the section's new stated total; `items` the questions' new marks in order.
 */
export function correctMarksInDocx(
  bytes: Uint8Array,
  section: { title: string; stated: number; nextTitle: string | null; items: number[]; numbers: string[] },
  change: { total?: number; items?: number[] },
): Uint8Array {
  const files = unzipSync(bytes);
  const name = "word/document.xml";
  if (!files[name]) throw new MarkCorrectionError("That file is not a Word document the platform can correct.");
  let xml = strFromU8(files[name]);
  const paragraphs = paragraphsOf(xml);

  // The section's heading: its title, with the stated total on the same line
  // or on the line after it. A guide may add a word ("Part D: Short Answer
  // Questions Memorandum (20 Marks)"), so the title's label before any colon
  // is enough where the whole title is not found.
  const title = plain(section.title);
  const label = plain(section.title.split(":")[0]);
  let headingAt = paragraphs.findIndex((p) => plain(p.text).includes(title));
  if (headingAt === -1 && label.length >= 4) headingAt = paragraphs.findIndex((p) => plain(p.text).startsWith(label) && [...p.text.matchAll(MARKS)].some((m) => sameNumber(m[2], section.stated)));
  if (headingAt === -1) throw new MarkCorrectionError(`"${section.title}" could not be found in the document. Correct it there by hand, then upload the corrected version.`);
  const totalAt = [headingAt, headingAt + 1].find((index) => paragraphs[index] && [...paragraphs[index].text.matchAll(MARKS)].some((m) => sameNumber(m[2], section.stated)));

  const nextTitle = section.nextTitle ? plain(section.nextTitle) : null;
  const endAt = nextTitle ? paragraphs.findIndex((p, index) => index > headingAt && plain(p.text).includes(nextTitle)) : -1;
  const within = paragraphs.slice((totalAt ?? headingAt) + 1, endAt === -1 ? paragraphs.length : endAt);

  const edits = new Map<number, string>();

  if (change.total !== undefined) {
    if (totalAt === undefined) {
      throw new MarkCorrectionError(`The total of ${section.stated} marks could not be found beside "${section.title}". Correct it in the document by hand, then upload the corrected version.`);
    }
    const p = paragraphs[totalAt];
    let done = false;
    edits.set(
      totalAt,
      withText(
        p,
        p.text.replace(MARKS, (all, open: string, value: string, close: string) => {
          if (done || !sameNumber(value, section.stated)) return all;
          done = true;
          return `${open}${formatted(change.total!)}${close}`;
        }),
      ),
    );
  }

  if (change.items) {
    /*
     * Each question's own line, found by its printed number ("Question 2 ...
     * (6 Marks)"), not by taking marks in order: an assessor guide also prints
     * marks inside its marking scheme ("(1 Mark)" per point), as 121151 SU5
     * Workbook 1's guide does. The mark on that line must be the one read.
     */
    const numbered = section.numbers.map((number) => {
      const start = new RegExp(`^\\s*(?:(?:question|task|activity|item)\\s*)?${number.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\d.])`, "i");
      return within.find((p) => start.test(p.text) && [...p.text.matchAll(MARKS)].length > 0);
    });
    const agrees = numbered.every((p, i) => {
      if (!p) return false;
      const marks = [...p.text.matchAll(MARKS)];
      return sameNumber(marks[marks.length - 1][2], section.items[i]);
    });
    if (!agrees) {
      throw new MarkCorrectionError(
        `The questions' marks in "${section.title}" could not each be found on the question's own line in the document, so they could not be changed safely. Correct them there by hand, then upload the corrected version.`,
      );
    }
    numbered.forEach((p, i) => {
      const next = change.items![i];
      if (!p || next === section.items[i]) return;
      const marks = [...p.text.matchAll(MARKS)];
      const last = marks[marks.length - 1];
      const at = last.index! + last[1].length;
      edits.set(paragraphs.indexOf(p), withText(p, p.text.slice(0, at) + formatted(next) + p.text.slice(at + last[2].length)));
    });
  }

  // Applied from the end, so earlier positions stay right.
  for (const index of [...edits.keys()].sort((a, b) => b - a)) {
    const p = paragraphs[index];
    xml = xml.slice(0, p.start) + edits.get(index)! + xml.slice(p.end);
  }
  files[name] = strToU8(xml);
  return zipSync(files);
}

// ---------------------------------------------------------------------------
// The correction, end to end
// ---------------------------------------------------------------------------

/**
 * Corrects one section's marks in the paper's own document, files the result
 * as its corrected version, and returns it. The person has said which figure
 * is right: `total` (the questions were right) or `items` (the total was).
 */
export async function correctPaperMarks(
  session: AuthenticatedSession,
  paperId: string,
  input: { sectionIndex: number; total?: number; items?: number[]; reason: string },
): Promise<{ documentId: string; filename: string; qualificationId: string | null }> {
  assertSessionCan(session, "qualification:manage");
  const found = await markMismatches(session, paperId);
  const section = found.sections.find((one) => one.sectionIndex === input.sectionIndex);
  if (!section) throw new MarkCorrectionError("Those marks already agree.");
  const candidates = found.documents.filter((one) => /\.docx$/i.test(one.filename));
  if (candidates.length === 0) {
    throw new MarkCorrectionError("The paper and its assessor guide are not Word documents (.docx) filed here, so they cannot be corrected here. Correct them by hand, then upload the corrected version.");
  }

  const items = input.items ?? section.items.map((item) => item.points);
  const total = input.total ?? section.stated;
  const sum = Math.round(items.reduce((a, b) => a + b, 0) * 100) / 100;
  if (items.length !== section.items.length || items.some((value) => !(value >= 0))) throw new MarkCorrectionError("Give a mark for every question.");
  if (sum !== total) throw new MarkCorrectionError(`The questions would add up to ${sum}, not ${total}. Make them agree.`);

  const sections = await withTenant(session.organisationId, (tx) =>
    tx.select({ title: assessmentSections.title }).from(assessmentSections).where(eq(assessmentSections.paperId, paperId)).orderBy(asc(assessmentSections.sortOrder)),
  );
  // The first of the paper and its guide that prints these figures is corrected.
  const shape = {
    title: section.title,
    stated: section.stated,
    nextTitle: sections[input.sectionIndex + 1]?.title ?? null,
    items: section.items.map((item) => item.points),
    numbers: section.items.map((item) => item.number),
  };
  let chosen: { id: string; filename: string; bytes: Uint8Array } | null = null;
  let refusal: MarkCorrectionError | null = null;
  for (const candidate of candidates) {
    const [document] = await withTenant(session.organisationId, (tx) =>
      tx.select({ storageKey: programmeDocuments.storageKey }).from(programmeDocuments).where(eq(programmeDocuments.id, candidate.id)),
    );
    try {
      chosen = { ...candidate, bytes: correctMarksInDocx(await getObject(document.storageKey), shape, { total: input.total, items: input.items }) };
      break;
    } catch (error) {
      if (!(error instanceof MarkCorrectionError)) throw error;
      refusal = refusal ?? error;
    }
  }
  if (!chosen) throw refusal ?? new MarkCorrectionError("The figures could not be found in the documents. Correct them by hand, then upload the corrected version.");

  const result = await uploadCorrectedVersion(session, chosen.id, { filename: chosen.filename, bytes: chosen.bytes });
  await withTenant(session.organisationId, (tx) =>
    recordAudit(tx, {
      organisationId: session.organisationId,
      actorId: session.userId,
      action: "paper.marks_corrected",
      entityType: "programme_document",
      entityId: result.id,
      before: { section: section.title, stated: section.stated, questions: section.items.map((item) => item.points) },
      after: { stated: total, questions: items, reason: input.reason.trim() || null },
    }),
  );
  return { documentId: result.id, filename: chosen.filename, qualificationId: result.qualificationId };
}
