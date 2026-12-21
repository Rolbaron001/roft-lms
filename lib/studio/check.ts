/**
 * The Studio's own check, run before every Continue and whenever asked (job
 * sheet D148). Roland, 19 December 2026: "On selecting "Continue" the Studio
 * should run a check, confirming what it has created and what still needs to
 * be completed. I shouldn't need to come back to you everytime to make sure
 * that everything is fine."
 *
 * No AI is asked, so it costs nothing. It does two things:
 *
 *   1. Reads the programme's facts again from the documents it holds and
 *      corrects what the documents settle (a module's credits or level that
 *      were misread), saying what it changed. What the documents leave open
 *      it reports, and anything that would make the writing wrong stops the
 *      build before a token is spent.
 *   2. Says what is written and what is still to write, by kind, and which
 *      pieces were kept with problems the AI could not put right.
 */
import { parseCurriculumText } from "../curriculum-parse";
import { checkStudyUnits } from "./plan";
import type { ProgrammeSource, StudyUnitPlan } from "./model";

export type StudioCheck = {
  /** When it ran (ISO). */
  at: string;
  /** What the documents settled and the check corrected. */
  corrected: string[];
  /** What the documents leave open: reported, not blocking. */
  warnings: string[];
  /** What would make the writing wrong: the build waits until it is put right. */
  blocking: string[];
  /** Written and still to write, by kind. */
  written: { kind: string; done: number; total: number }[];
  /** Pieces kept with problems the AI could not put right in three tries. */
  troubled: string[];
  /** When `written` was counted, if after the check itself (the page counts it as it opens). */
  countedAt?: string;
};

const shortKey = (code: string) => /(KM|PM|WM)[\s\-]?(\d{2})\s*$/i.exec(code.replace(/\s+/g, " ").trim())?.slice(1, 3).join("").toUpperCase() ?? code.toUpperCase();

/**
 * The programme's module facts, read again from its own curriculum text. A
 * module with no credits, or with credits that are a total in the document,
 * takes the figure the document gives it.
 */
export function correctFromDocuments(source: ProgrammeSource): { source: ProgrammeSource; corrected: string[]; warnings: string[] } {
  const corrected: string[] = [];
  const warnings: string[] = [];
  const text = source.text?.curriculum ?? "";
  if (!text.trim()) return { source, corrected, warnings: ["The curriculum document's text is not held, so its figures could not be checked."] };
  const parsed = parseCurriculumText(text);
  const read = new Map(parsed.modules.map((m) => [shortKey(m.code), m]));
  const modules = source.modules.map((m) => {
    const fresh = read.get(shortKey(m.code));
    if (!fresh) return m;
    const next = { ...m };
    if (fresh.credits && fresh.credits !== m.credits) {
      corrected.push(`${m.code}: ${m.credits ?? 0} credits corrected to ${fresh.credits}, as the curriculum gives them.`);
      next.credits = fresh.credits;
    }
    if (fresh.nqfLevel && !m.nqfLevel) {
      corrected.push(`${m.code}: NQF Level ${fresh.nqfLevel} added from the curriculum.`);
      next.nqfLevel = fresh.nqfLevel;
    }
    return next;
  });
  for (const note of parsed.notes.filter((n) => /structure table/.test(n))) warnings.push(note);
  for (const m of modules) if (!m.credits) warnings.push(`${m.code}: the curriculum gives no credits that could be read.`);
  const sum = modules.reduce((a, m) => a + (m.credits ?? 0), 0);
  if (source.totalCredits && sum !== source.totalCredits) {
    warnings.push(`The modules' credits add up to ${sum}; the ${source.kind === "skills_programme" ? "skills programme" : "qualification"} states ${source.totalCredits}.`);
  }
  return { source: { ...source, modules }, corrected, warnings };
}

const KINDS: [RegExp, string][] = [
  [/^wb-/, "Workbooks"],
  [/^sa-/, "Summative assessments (two versions each)"],
  [/^hb-front$/, "Handbook front matter"],
  [/^hb-/, "Handbook parts"],
  [/^fp-/, "Facilitation plans"],
  [/^ho-/, "Handouts"],
  [/^rl-/, "Reading lists"],
  [/^fisa-/, "FISA"],
  [/^mock-eisa$/, "Mock EISA"],
];

const kindOf = (key: string) => KINDS.find(([pattern]) => pattern.test(key))?.[1] ?? "Other";

/**
 * What is written and what remains, against every piece the build needs.
 * `answers` is everything the Studio keeps for the programme, by key.
 */
export function writingStatus(expected: string[], answers: Map<string, unknown>): Pick<StudioCheck, "written" | "troubled"> {
  const order: string[] = [];
  const counts = new Map<string, { done: number; total: number }>();
  const troubled: string[] = [];
  for (const key of expected) {
    const kind = kindOf(key);
    if (!counts.has(kind)) {
      counts.set(kind, { done: 0, total: 0 });
      order.push(kind);
    }
    const c = counts.get(kind)!;
    c.total += 1;
    // A reading list is kept once its links are checked.
    if (answers.has(key) || answers.has(`${key}.checked`)) c.done += 1;
    const gaps = answers.get(`${key}.gaps`);
    if (Array.isArray(gaps) && gaps.length) troubled.push(`${key}: ${gaps.slice(0, 3).join("; ")}${gaps.length > 3 ? ` (and ${gaps.length - 3} more)` : ""}`);
  }
  return { written: order.map((kind) => ({ kind, ...counts.get(kind)! })), troubled };
}

/** The whole check, from the programme as held and everything kept for it. */
export function runCheck(source: ProgrammeSource, plan: StudyUnitPlan | null, expected: (s: ProgrammeSource) => string[], answers: Map<string, unknown>): { check: StudioCheck; source: ProgrammeSource } {
  const fixed = correctFromDocuments(source);
  const blocking: string[] = [];
  if (!plan) blocking.push("The study units have not been proposed yet.");
  else blocking.push(...checkStudyUnits(fixed.source, plan));
  const status = plan ? writingStatus(expected(fixed.source), answers) : { written: [], troubled: [] };
  return {
    source: fixed.source,
    check: { at: new Date().toISOString(), corrected: fixed.corrected, warnings: fixed.warnings, blocking, ...status },
  };
}
