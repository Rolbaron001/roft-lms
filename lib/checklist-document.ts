import { readDocxTables } from "./office";

/**
 * Reading a provider's evidentiary checklist from its own Word document (job
 * sheet D130). Curiosa's ("Curiosa Doc Checklist Programme Start.docx", 15
 * December 2026) lists each document in tables headed "Evidentiary
 * Documentation | Audit Purpose & Notes | Comment", with section rows such as
 * "A. Core Enrolment, Accreditation & Curriculum Agreements" between them.
 *
 * The platform reads the items and works out four things about each from the
 * words: who provides it, whether it is per learner, whether it applies only
 * to a learnership and when it is wanted. Each is a guess from the wording, so
 * the template stays in draft until somebody confirms it, and every guess can
 * be changed there.
 */

export type ChecklistProviderGuess = "contact" | "provider";
export type ChecklistDueGuess = "at_start" | "during" | "at_completion";

export type ReadChecklistItem = {
  section: string;
  title: string;
  purpose: string;
  providedBy: ChecklistProviderGuess;
  due: ChecklistDueGuess;
  perLearner: boolean;
  learnershipOnly: boolean;
};

export class ChecklistDocumentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ChecklistDocumentError";
  }
}

const HEADER = /evidentiary\s+documentation|^document(s)?$|^item$/i;
const SECTION = /^[A-Z]\.\s+\S/;

/**
 * The provider's own documents. `names` are words from the provider's name
 * ("Curiosa"), since a checklist names the provider's own records after it.
 */
export function guessProvider(title: string, names: string[]): ChecklistProviderGuess {
  if (/^(SDP|LEISA)\b/i.test(title)) return "provider";
  if (/^attendance records$/i.test(title.trim())) return "provider";
  if (/EISA attendance register/i.test(title)) return "provider";
  const lower = title.toLowerCase();
  if (names.some((name) => name.length >= 4 && lower.includes(name.toLowerCase()))) return "provider";
  return "contact";
}

export function guessDue(section: string, title: string, purpose: string): ChecklistDueGuess {
  if (/^E\.\s/.test(section) || /completion allowance|certificate of competence|statement of achievement/i.test(`${title} ${purpose}`)) {
    return "at_completion";
  }
  if (/payslip|payroll|attendance|logbook|progress report|monthly/i.test(`${title} ${purpose}`)) return "during";
  return "at_start";
}

/** One for each learner: said so, in a section of learners' records, or a learner's own certificate. */
export function guessPerLearner(section: string, title: string): boolean {
  return /\bper learner\b/i.test(title) || /\blearner personal\b/i.test(section) || /certificate of competence|statement of achievement/i.test(title);
}

/** The items of a checklist document, in order. */
export function readChecklistDocument(bytes: Uint8Array, providerNames: string[] = []): ReadChecklistItem[] {
  const names = providerNames.flatMap((name) => name.split(/[\s()]+/)).filter((word) => /^[A-Za-z]{4,}$/.test(word) && !/^(academy|foundation|limited|services|training)$/i.test(word));
  const items: ReadChecklistItem[] = [];
  for (const table of readDocxTables(bytes)) {
    const [head, ...rows] = table.rows;
    if (!head || !HEADER.test(head[0]?.trim() ?? "")) continue;
    let section = "";
    for (const row of rows) {
      const cells = row.map((cell) => cell.replace(/\s+/g, " ").trim());
      const filled = cells.filter(Boolean);
      if (filled.length === 0) continue;
      // A section heading spans the table: one cell of text.
      if (filled.length === 1 && SECTION.test(filled[0])) {
        section = filled[0];
        continue;
      }
      const title = cells[0];
      if (!title || HEADER.test(title)) continue;
      const purpose = (row[1] ?? "").split("\n").map((line) => line.trim()).filter(Boolean).join(" ");
      items.push({
        section,
        title,
        purpose,
        providedBy: guessProvider(title, names),
        due: guessDue(section, title, purpose),
        perLearner: guessPerLearner(section, title),
        learnershipOnly: /learnership/i.test(`${section} ${title} ${purpose}`),
      });
    }
  }
  if (items.length === 0) {
    throw new ChecklistDocumentError(
      "No checklist was found in that document. It needs a table whose first column is headed \"Evidentiary Documentation\", one document per row.",
    );
  }
  return items;
}
