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
import { settleModuleCredits } from "../qualification-document-parse";
import { checkStudyUnits } from "./plan";
import { mendTitle, tidyTitle } from "./sources";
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
  /** Pieces written with gaps that Continue goes back to and closes (23 December 2026). */
  repairs?: number;
  /** When `written` was counted, if after the check itself (the page counts it as it opens). */
  countedAt?: string;
};

const shortKey = (code: string) => /(KM|PM|WM)[\s\-]?(\d{2})\s*$/i.exec(code.replace(/\s+/g, " ").trim())?.slice(1, 3).join("").toUpperCase() ?? code.toUpperCase();

/**
 * The programme's module facts, read again from its own curriculum text. A
 * module with no credits, or with credits that are a total in the document,
 * takes the figure the document gives it.
 */
export function correctFromDocuments(source: ProgrammeSource): { source: ProgrammeSource; corrected: string[]; warnings: string[]; criteriaAdded: string[] } {
  const corrected: string[] = [];
  const criteriaAdded: string[] = [];
  let renamed = 0;
  const warnings: string[] = [];
  const text = source.text?.curriculum ?? "";
  if (!text.trim()) return { source, corrected, warnings: ["The curriculum document's text is not held, so its figures could not be checked."], criteriaAdded };
  const parsed = parseCurriculumText(text);
  // The qualification document's credits stay where the curriculum's do not add up (Heidi, 24 December 2026).
  const own = parsed.modules.filter((m) => source.modules.some((held) => shortKey(held.code) === shortKey(m.code)));
  const settled = settleModuleCredits(source.text?.qualification ?? "", own, source.totalCredits);
  for (const m of own) m.credits = settled.credits.get(m.code) ?? m.credits;
  const read = new Map(parsed.modules.map((m) => [shortKey(m.code), m]));
  const modules = source.modules.map((m) => {
    const fresh = read.get(shortKey(m.code));
    if (!fresh) return m;
    const next = { ...m };
    // Names and weights a better reading settles (23 December 2026: titles
    // that had run on into the next line of a list, weights not read).
    // The first reading may have mended a title the document cuts in half, so a
    // raw reading never replaces a longer one (24 December 2026).
    const freshTitle = tidyTitle(fresh.title ?? "");
    if (freshTitle && !m.title.startsWith(freshTitle) && !/\d{6}-\d{3}|\b\d\.\s/.test(freshTitle)) next.title = freshTitle;
    if (fresh.criteriaForWholeModule && !m.criteriaForWholeModule) next.criteriaForWholeModule = true;
    if (fresh.credits && fresh.credits !== m.credits) {
      corrected.push(`${m.code}: ${m.credits ?? 0} credits corrected to ${fresh.credits}, as the ${settled.note ? "qualification document gives" : "curriculum gives"} them.`);
      next.credits = fresh.credits;
    }
    if (fresh.nqfLevel && !m.nqfLevel) {
      corrected.push(`${m.code}: NQF Level ${fresh.nqfLevel} added from the curriculum.`);
      next.nqfLevel = fresh.nqfLevel;
    }
    // Criteria the first reading missed (97154, 22 December 2026: its
    // curriculum numbers them 1, 2, 3 and every topic was held without any).
    const topics = new Map(fresh.topics.map((t) => [t.code, t]));
    let added = 0;
    next.topics = m.topics.map((held) => {
      const again = topics.get(held.code);
      const missing = again?.elements.filter((e) => !held.elements.some((h) => h.code === e.code)) ?? [];
      const t = {
        ...held,
        title: again?.title ? tidyTitle(mendTitle(again.title, held.code, text)) : held.title,
        weightPercent: held.weightPercent ?? again?.weightPercent ?? null,
        elements: missing.length ? [...held.elements, ...missing.map((e) => ({ code: e.code, kind: e.kind, description: e.description }))] : held.elements,
      };
      if (t.title !== held.title || t.weightPercent !== held.weightPercent) renamed += 1;
      if (missing.length) corrected.push(`${t.code}: ${missing.length} more lines to teach added from the curriculum (${missing.map((e) => e.code).join(", ")}).`);
      const criteria = topics.get(t.code)?.criteria ?? [];
      if (t.criteria.length) {
        // The next section's heading had run on into a module's last criterion
        // ("... career opportunities 1.3 Provider Programme Accreditation Criteria").
        const clean = t.criteria.map((c) => {
          const now = criteria.find((f) => f.code === c.code)?.description;
          return now && c.description !== now && c.description.startsWith(now) && /Accreditation Criteria/i.test(c.description.slice(now.length)) ? { ...c, description: now } : c;
        });
        if (clean.every((c, i) => c === t.criteria[i])) return t;
        corrected.push(`${t.code}: a heading that had run on into its last criterion taken off.`);
        return { ...t, criteria: clean };
      }
      if (m.component === "workplace" || !criteria.length) return t;
      criteriaAdded.push(t.code);
      added += criteria.length;
      return { ...t, criteria: criteria.map((c) => ({ code: c.code, description: c.description })) };
    });
    if (next.title !== m.title) renamed += 1;
    if (added) corrected.push(`${m.code}: ${added} internal assessment criteria added from the curriculum.`);
    return next;
  });
  if (renamed) corrected.push(`${renamed} module and topic titles or weights completed from the curriculum.`);
  const curriculumCode = source.curriculumCode ?? parsed.qualification.curriculumCode;
  if (curriculumCode && !source.curriculumCode) corrected.push(`Curriculum code ${curriculumCode} added from the curriculum.`);
  for (const note of parsed.notes.filter((n) => /structure table/.test(n))) warnings.push(note);
  for (const m of modules) if (!m.credits) warnings.push(`${m.code}: the curriculum gives no credits that could be read.`);
  const sum = modules.reduce((a, m) => a + (m.credits ?? 0), 0);
  if (source.totalCredits && sum !== source.totalCredits) {
    warnings.push(`The modules' credits add up to ${sum}; the ${source.kind === "skills_programme" ? "skills programme" : "qualification"} states ${source.totalCredits}.`);
  }
  const { missing } = withoutCriteria(modules);
  if (missing.length) warnings.push(`No internal assessment criteria were read under ${missing.join(", ")}. Check the curriculum: some leave them out of a topic.`);
  return { source: { ...source, curriculumCode, modules }, corrected, warnings, criteriaAdded };
}

/** The knowledge and practical topics held without internal assessment criteria. */
function withoutCriteria(modules: ProgrammeSource["modules"]): { missing: string[]; total: number } {
  // Not where one list of criteria serves the whole module: they stand under its first topic.
  const topics = modules.filter((m) => m.component !== "workplace" && !(m.criteriaForWholeModule && m.topics.some((t) => t.criteria.length))).flatMap((m) => m.topics);
  return { missing: topics.filter((t) => !t.criteria.length).map((t) => t.code), total: topics.length };
}

/**
 * Why nothing may be written yet, where the criteria are missing widely.
 *
 * Published curricula do leave the criteria out of a topic here and there
 * (three of 118709's 60), which is reported and does not stop the work. A
 * third or more missing is the reading that failed, not the document, and
 * everything would be written without what competence is judged against.
 */
export function criteriaBlock(source: ProgrammeSource): string | null {
  const { missing, total } = withoutCriteria(source.modules);
  if (!missing.length || missing.length * 3 < total) return null;
  return `No internal assessment criteria could be read for ${missing.length} of the ${total} knowledge and practical topics. The workbooks and assessments are written against them, so nothing is written until they are read. Report it to platform support with the curriculum document.`;
}

const KINDS: [RegExp, string][] = [
  [/^ld-/, "Learning designs, with research"],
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
export function runCheck(source: ProgrammeSource, plan: StudyUnitPlan | null, expected: (s: ProgrammeSource) => string[], answers: Map<string, unknown>, measure?: (s: ProgrammeSource) => Map<string, string[]>): { check: StudioCheck; source: ProgrammeSource } {
  const fixed = correctFromDocuments(source);
  const blocking: string[] = [];
  const unread = criteriaBlock(fixed.source);
  if (unread) blocking.push(unread);
  if (!fixed.source.exitLevelOutcomes.length) blocking.push("No exit level outcomes were read from the programme's own document. Everything is written towards them, so nothing can be written yet. Report it to platform support with the document.");
  if (!plan) blocking.push("The study units have not been proposed yet.");
  else blocking.push(...checkStudyUnits(fixed.source, plan));
  const keys = plan ? expected(fixed.source) : [];
  // The gaps as they are now, where they can be measured, rather than as noted when a piece was written.
  const gaps = plan && measure ? measure(fixed.source) : new Map<string, string[]>();
  const now = new Map(answers);
  for (const [key, found] of gaps) now.set(`${key}.gaps`, found);
  const status = plan ? writingStatus(keys, now) : { written: [], troubled: [] };
  const repairs = [...gaps].filter(([key, found]) => keys.includes(key) && found.length && ((answers.get(`${key}.tried`) as { times?: number } | undefined)?.times ?? 0) < 2).length;
  return {
    source: fixed.source,
    check: { at: new Date().toISOString(), corrected: fixed.corrected, warnings: fixed.warnings, blocking, ...status, repairs },
  };
}
