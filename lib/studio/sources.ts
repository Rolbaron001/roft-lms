import { readOfficeText } from "../office";
import { parseCurriculumText } from "../curriculum-parse";
import { parseQualificationDocument, settleModuleCredits } from "../qualification-document-parse";
import { isSkillsProgrammeDocument, parseSkillsProgrammeDocument } from "../skills-programme-parse";
import { fisaSection } from "./fisa";
import { assessmentForPart, partsOffered, partsOnlyNamed } from "../part-qualification-parse";
import type { ProgrammeSource, SourceModule } from "./model";

/**
 * Reads the regulator documents into one programme record, by rules.
 *
 * Three kinds of programme (D144, 18 December 2026):
 *
 *   - a full qualification: qualification document, curriculum, assessment
 *     specification;
 *   - a part qualification: the same three, but its curriculum is usually
 *     the whole qualification's, so only the modules its own document lists
 *     are kept (118710 is 9 of the curriculum's 22 modules, 47 of 120
 *     credits). Without its own document it is read from the section the
 *     whole qualification's documents give it, once somebody chooses it;
 *   - a skills programme: its Skills Programme Document and its curriculum.
 *     The SP document stands where the qualification document does, and its
 *     FISA section where an assessment specification would. Until then it was
 *     taken for an assessment specification, which left a skills programme
 *     with no outcomes, no SP number and the kind "full".
 *
 * No model is involved: the curriculum parser already reads modules, topics,
 * elements and criteria from a QCTO curriculum, and the qualification parser
 * reads the exit level outcomes. What this adds is the repair of the places
 * where a PDF's line breaks cut a title in half, and the module titles that
 * the curriculum's contents page runs together.
 */

export type SourceFile = { filename: string; bytes: Uint8Array };

export class StudioSourceError extends Error {}

/** Which of the uploaded files is which, by name first and contents second. */
export function sortSources(files: SourceFile[], texts: string[]): { curriculum: number; qualification: number; assessment: number } {
  const score = (i: number, kind: "curriculum" | "qualification" | "assessment") => {
    const name = files[i].filename.toLowerCase();
    const head = texts[i].slice(0, 4000).toLowerCase();
    // A Skills Programme Document is the programme's own document, never its
    // curriculum or an assessment specification, whatever words it contains.
    if (isSkillsProgrammeDocument(texts[i])) return kind === "qualification" ? 100 : -100;
    if (kind === "curriculum") return (name.includes("curriculum") ? 10 : 0) + (head.includes("curriculum") ? 2 : 0) + (/km-0\d-kt0\d/i.test(texts[i]) ? 5 : 0);
    if (kind === "assessment") return (/eisa|assessment spec|fisa/.test(name) ? 10 : 0) + (head.includes("external integrated summative") ? 4 : 0) + (head.includes("assessment specification") ? 4 : 0);
    return (/qualification|saqa/.test(name) ? 10 : 0) + (head.includes("qualification rules") ? 3 : 0) + (head.includes("exit level outcome") ? 2 : 0);
  };
  const pick = (kind: "curriculum" | "qualification" | "assessment", taken: number[]) => {
    let best = -1;
    let bestScore = -1;
    files.forEach((_, i) => {
      if (taken.includes(i)) return;
      const s = score(i, kind);
      if (s > bestScore) {
        best = i;
        bestScore = s;
      }
    });
    return best;
  };
  const curriculum = pick("curriculum", []);
  const assessment = pick("assessment", [curriculum]);
  const qualification = pick("qualification", [curriculum, assessment]);
  return { curriculum, qualification, assessment };
}

const DANGLING = /\b(and|or|of|the|to|for|a|an|in|across|with|from|on|between|by|within|at|into|limited|manager)$/i;

/** Joins a title cut by a line break, using the line that follows it in the document. */
export function mendTitle(title: string, code: string, text: string): string {
  const t = title.trim();
  if (!DANGLING.test(t)) return t;
  // The same title appears more than once (a list of skills, then the
  // skill's own heading), cut at different places. Every appearance is
  // tried, joined to its next line where that line carries on the sentence,
  // and the longest that starts the same way wins.
  const lines = text.split("\n");
  const start = t.slice(0, 12).toLowerCase();
  let best = t;
  lines.forEach((line, i) => {
    if (!line.includes(code)) return;
    let candidate = line.slice(line.indexOf(code) + code.length).replace(/^[:\s]+/, "").trim();
    const next = (lines[i + 1] ?? "").trim();
    if (DANGLING.test(candidate) && next && next.length < 140 && !/^([•\-–]|\d+(\.\d+)*\s|[A-Z]{2}-?\d)/.test(next)) candidate = `${candidate} ${next}`;
    candidate = candidate.replace(/,?\s*(NQF\s*)?Level\s*\d.*$/i, "").replace(/\b(\w+) \1\b/gi, "$1").trim();
    if (candidate.toLowerCase().startsWith(start) && candidate.length > best.length && !DANGLING.test(candidate)) best = candidate;
  });
  return best;
}

/** Sentence case for titles the documents print in capitals. */
export function tidyTitle(title: string): string {
  // A stray level or credit figure left at the end ("... Payments a 5").
  const t = title.replace(/\s+/g, " ").replace(/\s+[a-z]?\s*\d+$/i, "").replace(/[.,;:]+$/, "").trim();
  // One word in capitals is an acronym (PESTLE), not a shouted title.
  if (t === t.toUpperCase() && /[A-Z]{4}/.test(t) && /\s/.test(t)) {
    const lower = t.toLowerCase();
    return lower.charAt(0).toUpperCase() + lower.slice(1).replace(/\bcrm\b/g, "CRM").replace(/\bpr\b/g, "PR");
  }
  return t;
}

/** A module's title from the qualification document's list, which prints each on one logical line. */
function titleFromQualification(fullCode: string, text: string): string | null {
  const flat = text.replace(/\s+/g, " ");
  const at = flat.indexOf(fullCode);
  if (at < 0) return null;
  const rest = flat.slice(at + fullCode.length, at + fullCode.length + 300).replace(/^[\s,:-]+/, "");
  const m = rest.match(/^(.*?)(?:,\s*(?:NQF\s*)?Level\b|\s+(?:NQF\s*)?Level\s*\d|[,;]\s*NQF\s*\d|,\s*\d+\s*Credits)/i);
  return m ? m[1].trim() : null;
}

function shortCode(code: string): string {
  const m = code.match(/([KPW]M)-?(\d{1,2})$/i);
  return m ? `${m[1].toUpperCase()}-${m[2].padStart(2, "0")}` : code;
}

/**
 * Which of the curriculum's modules the programme's own document lists.
 *
 * By title first, then by code: a skills programme's document may keep the
 * codes of the qualification its modules came from. SP-260321 lists KM-07
 * Moderation principles and practices, which its curriculum calls KM-02;
 * SP-250710 lists five knowledge modules numbered 01 and 03 to 06 that its
 * curriculum numbers 01 to 05. By code alone each lost a module.
 */
export function listedModules(moduleCodes: string[], modules: SourceModule[], text: string): { own: Set<string>; notes: string[]; missing: string[] } {
  const key = (title: string) => title.toLowerCase().replace(/[^a-z0-9]/g, "");
  const flat = text.replace(/\s+/g, " ");
  const own = new Set<string>();
  const notes: string[] = [];
  const missing: string[] = [];
  for (const full of moduleCodes) {
    const code = shortCode(full);
    const title = key(flat.match(new RegExp(`${code.replace("-", "-?\\s*")}\\b[\\s,:.-]*([A-Za-z][^,;]{8,160})`))?.[1] ?? "");
    const same = modules.filter((m) => {
      const k = key(m.title);
      return m.code.slice(0, 2) === code.slice(0, 2) && k.length >= 10 && title.length >= 10 && (title.startsWith(k.slice(0, 40)) || k.startsWith(title.slice(0, 40)));
    });
    const byCode = modules.find((m) => m.code === code);
    const found = same.length === 1 ? same[0] : byCode;
    if (!found) {
      missing.push(code);
      continue;
    }
    own.add(found.code);
    if (found.code !== code) notes.push(`The programme's own document lists "${found.title}" as ${code}; the curriculum specifies it as ${found.code}. The curriculum's code is used.`);
  }
  return { own, notes, missing };
}

/** One of the parts the documents set out, with what only a person can give: its own SAQA ID, and its title as registered. */
export type PartChoice = { number: number; saqaId: string; title?: string };

export async function readProgrammeSources(files: SourceFile[], choice?: PartChoice): Promise<ProgrammeSource> {
  if (files.length < 2) throw new StudioSourceError("Upload the qualification document, the curriculum document and the assessment specification; for a skills programme, its Skills Programme Document and its curriculum.");
  const texts = await Promise.all(files.map((f) => readOfficeText(f.filename, f.bytes)));
  const which = sortSources(files, texts);
  const curriculumText = texts[which.curriculum] ?? "";
  const wholeText = which.qualification >= 0 ? texts[which.qualification] : "";
  let qualificationText = wholeText;
  const skills = qualificationText && isSkillsProgrammeDocument(qualificationText) ? parseSkillsProgrammeDocument(qualificationText) : null;
  // A skills programme's FISA section stands where an assessment specification would.
  let assessmentText = which.assessment >= 0 ? texts[which.assessment] : skills ? fisaSection(qualificationText) : "";

  const curriculum = parseCurriculumText(curriculumText);
  if (curriculum.modules.length === 0) throw new StudioSourceError("No modules could be read from the curriculum document. Check that it is the QCTO curriculum and not a scan.");
  const parsed = parseQualificationDocument(skills ? "" : qualificationText);
  let qualification = skills
    ? {
        ...parsed,
        saqaId: skills.spId,
        title: skills.title,
        nqfLevel: skills.nqfLevel,
        totalCredits: skills.totalCredits,
        kind: "skills_programme" as const,
        moduleCodes: skills.moduleCodes,
        exitLevelOutcomes: skills.exitLevelOutcomes.map((e) => ({ number: String(e.number), description: e.description, criteria: e.criteria })),
      }
    : parsed;

  const notes: string[] = [];
  if (skills) notes.push(...skills.notes);

  /*
   * A part qualification (D164, D165). Its own SAQA document says what it is
   * where there is one; the parent's documents set it out in full where there
   * is not (118769 Quality Assurer, in 118768's).
   */
  const offered = skills ? [] : partsOffered(curriculumText, assessmentText, wholeText);
  const whole = qualification;
  let parent: ProgrammeSource["parent"];
  if (choice) {
    const part = offered.find((p) => p.number === choice.number);
    if (!part || !part.moduleCodes.length) throw new StudioSourceError("That part qualification is not set out in these documents. Upload its own SAQA document with its curriculum and assessment specification.");
    parent = { saqaId: whole.saqaId ?? "", title: whole.title ?? curriculum.qualification.title ?? "", nqfLevel: whole.nqfLevel, credits: whole.totalCredits };
    qualification = {
      ...whole,
      saqaId: choice.saqaId,
      title: choice.title?.trim() || part.title,
      nqfLevel: part.nqfLevel,
      totalCredits: part.credits,
      kind: "part",
      moduleCodes: part.moduleCodes,
      exitLevelOutcomes: part.outcomes,
    };
    // Its section stands where its own SAQA document would, so nothing written for the part follows the whole qualification's purpose or rules.
    qualificationText = [`${qualification.title}: part qualification of ${parent.title}`, part.purpose ? `Purpose: ${part.purpose}` : "", "Rationale", part.entry ? `Entry requirements: ${part.entry}` : "", "Qualification rules", part.text].filter(Boolean).join("\n");
    notes.push(
      `${qualification.title} is a part qualification of ${parent.title}${parent.saqaId ? ` (SAQA ID ${parent.saqaId})` : ""}. Its modules, credits and outcomes come from the part's own sections in the curriculum and the assessment specification. Its registered entry requirements, recognition of prior learning and articulation are in its own SAQA document only: compare them when you have it.`,
    );
    if (part.outcomes.length && part.outcomes.every((o) => !o.criteria.length)) notes.push("The documents give this part's outcomes without associated assessment criteria. The programme is written to its modules' internal assessment criteria; compare the outcomes with the part's own SAQA document.");
  }
  // The assessment specification covers the whole qualification and every part: a part keeps only its own section.
  const mine = choice?.number ?? (qualification.kind === "part" ? offered.find((p) => p.moduleCodes.length > 0 && p.moduleCodes.length === qualification.moduleCodes.length && p.moduleCodes.every((c) => qualification.moduleCodes.some((full) => shortCode(full) === c)))?.number : undefined);
  if (mine !== undefined) assessmentText = assessmentForPart(assessmentText, mine);
  if (!skills && qualification.kind !== "part" && partsOnlyNamed(curriculumText, offered)) notes.push("The curriculum names a part qualification without listing its modules. To build that part, upload its own SAQA document with this curriculum.");
  if (skills && !assessmentText) notes.push("The Skills Programme Document's FISA section could not be found; the FISA follows the defaults. Check it against the document.");
  const prefix = curriculum.qualification.curriculumCode?.replace(/-00$/, "") ?? null;

  const all: SourceModule[] = curriculum.modules.map((m) => {
    const code = shortCode(m.code);
    const fullCode = prefix ? `${prefix}-${code}` : code;
    const fromQualification = titleFromQualification(fullCode, qualificationText);
    let title = m.title;
    if (/\d{6}-\d{3}|\b\d\.\s/.test(title) || DANGLING.test(title.trim())) title = fromQualification ?? title.split(/\s\d\.\s|\s\d{6}-/)[0];
    return {
      code,
      fullCode,
      component: m.component,
      title: tidyTitle(title),
      credits: m.credits,
      nqfLevel: m.nqfLevel || qualification.nqfLevel,
      ...(m.criteriaForWholeModule ? { criteriaForWholeModule: true } : {}),
      topics: m.topics.map((t) => ({
        code: t.code,
        title: tidyTitle(mendTitle(t.title, t.code, curriculumText)),
        weightPercent: t.weightPercent,
        elements: t.elements.map((e) => ({ code: e.code, kind: e.kind, description: e.description })),
        criteria: t.criteria.map((c) => ({ code: c.code, description: c.description })),
      })),
    };
  });

  // A part qualification or skills programme is built from its own modules
  // only: its curriculum is often the whole qualification's.
  const { own: listed, notes: renamed, missing } = listedModules(qualification.moduleCodes ?? [], all, qualificationText);
  notes.push(...renamed);
  const own = listed.size ? all.filter((m) => listed.has(m.code)) : all;
  const narrow = (qualification.kind === "part" || qualification.kind === "skills_programme") && own.length > 0 && own.length < all.length;
  const modules = narrow ? own : all;
  if (narrow) {
    notes.push(`The curriculum also covers ${all.filter((m) => !listed.has(m.code)).map((m) => m.code).join(", ")}, which the ${qualification.kind === "part" ? "part qualification's" : "skills programme's"} own document does not list; they are left out of this programme.`);
  }

  // Credits: the module specifications against the qualification's total.
  // The qualification document's credits are the ones that count (Heidi, 24 December 2026).
  const total = qualification.totalCredits ?? curriculum.qualification.totalCredits;
  const settled = settleModuleCredits(qualificationText, modules, qualification.totalCredits);
  for (const m of modules) m.credits = settled.credits.get(m.code) ?? m.credits;
  const sum = modules.reduce((a, m) => a + (m.credits ?? 0), 0);
  if (settled.note) notes.push(settled.note);
  else if (total && sum !== total) notes.push(`The modules' credits add up to ${sum}; the documents give the ${qualification.kind === "skills_programme" ? "skills programme" : "qualification"} ${total} credits.`);
  for (const n of curriculum.notes ?? []) {
    const line = typeof n === "string" ? n : JSON.stringify(n);
    // A slip in a module this programme leaves out is not this programme's to check.
    const about = /^([KPW]M)-?(\d{2})\b/.exec(line);
    if (narrow && about && !modules.some((m) => m.code === `${about[1]}-${about[2]}`)) continue;
    notes.push(line);
  }
  if (listed.size && !narrow) {
    for (const m of modules) if (!listed.has(m.code)) notes.push(`${m.code} is in the curriculum but not in the ${qualification.kind === "skills_programme" ? "Skills Programme Document" : "qualification document's rules"}.`);
  }
  if (which.assessment >= 0 && !assessmentText.trim()) {
    notes.push(`The assessment specification (${files[which.assessment].filename}) has no text that can be read. The Mock EISA would be written without it. Upload a copy whose text can be selected.`);
  }
  for (const code of missing) notes.push(`${code} is listed in the ${qualification.kind === "skills_programme" ? "Skills Programme Document" : "qualification document"} but could not be read from the curriculum.`);

  const saqaId = qualification.saqaId ?? files.map((f) => f.filename.match(/\b(\d{5,6})\b/)?.[1]).find(Boolean) ?? "";
  const title = qualification.title ?? (curriculum.qualification.title && curriculum.qualification.title.length < 90 ? curriculum.qualification.title : "") ?? "";
  if (!title) notes.push("The qualification's title could not be read; enter it before building.");

  const buildable = qualification.kind === "part" || skills ? [] : offered.filter((p) => p.moduleCodes.length);
  return {
    ...(buildable.length ? { parts: buildable.map((p) => ({ number: p.number, title: p.title, nqfLevel: p.nqfLevel, credits: p.credits, modules: p.moduleCodes })) } : {}),
    ...(choice ? { partChoice: choice.number, parent } : {}),
    saqaId,
    title: title.replace(/\s+/g, " ").trim(),
    nqfLevel: qualification.nqfLevel ?? curriculum.qualification.nqfLevel ?? modules.find((m) => m.nqfLevel)?.nqfLevel ?? null,
    totalCredits: total ?? sum,
    curriculumCode: curriculum.qualification.curriculumCode,
    kind: qualification.kind ?? "full",
    exitLevelOutcomes: qualification.exitLevelOutcomes.map((e) => ({ number: e.number, description: e.description, criteria: e.criteria })),
    modules,
    notes,
    text: { curriculum: curriculumText, qualification: qualificationText, assessment: assessmentText },
  };
}
