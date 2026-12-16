/**
 * House style, applied to every sentence a model writes before it reaches a
 * document.
 *
 * The instructional designer's rules (21 September and 8 December 2026,
 * 8 October 2026 for British English) are in every prompt as well, and a model
 * still slips. What can be corrected mechanically is corrected here; what
 * cannot (a sentence beginning "And") is reported by `styleFindings` so the
 * development notes say where it is.
 */

const SPELLINGS: [RegExp, string][] = [
  [/\borganiz(e|es|ed|ing|ation|ations|ational)\b/g, "organis$1"],
  [/\bOrganiz(e|es|ed|ing|ation|ations|ational)\b/g, "Organis$1"],
  [/\brecogniz(e|es|ed|ing)\b/g, "recognis$1"],
  [/\bprioritiz(e|es|ed|ing|ation)\b/g, "prioritis$1"],
  [/\bminimiz(e|es|ed|ing)\b/g, "minimis$1"],
  [/\bmaximiz(e|es|ed|ing)\b/g, "maximis$1"],
  [/\bspecializ(e|es|ed|ing|ation)\b/g, "specialis$1"],
  [/\bcustomiz(e|es|ed|ing|ation)\b/g, "customis$1"],
  [/\boptimiz(e|es|ed|ing|ation)\b/g, "optimis$1"],
  [/\bsummariz(e|es|ed|ing)\b/g, "summaris$1"],
  [/\bemphasiz(e|es|ed|ing)\b/g, "emphasis$1"],
  [/\bcategoriz(e|es|ed|ing)\b/g, "categoris$1"],
  [/\bfinaliz(e|es|ed|ing)\b/g, "finalis$1"],
  [/\banalyz(e|es|ed|ing)\b/g, "analys$1"],
  [/\bAnalyz(e|es|ed|ing)\b/g, "Analys$1"],
  [/\bcolor(s|ed|ful)?\b/g, "colour$1"],
  [/\bbehavior(s|al)?\b/g, "behaviour$1"],
  [/\bBehavior(s|al)?\b/g, "Behaviour$1"],
  [/\bfavor(s|ed|able|ite|ites)?\b/g, "favour$1"],
  [/\blabor\b/g, "labour"],
  [/\bLabor\b/g, "Labour"],
  [/\bcenter(s|ed)?\b/g, "centre$1"],
  [/\bCenter(s)?\b/g, "Centre$1"],
  [/\blabeled\b/g, "labelled"],
  [/\blabeling\b/g, "labelling"],
  [/\bcanceled\b/g, "cancelled"],
  [/\btraveled\b/g, "travelled"],
  [/\bcatalog(s)?\b/g, "catalogue$1"],
  [/\bjudgment(s)?\b/g, "judgement$1"],
  [/\benrollment(s)?\b/g, "enrolment$1"],
  [/\bfulfill\b/g, "fulfil"],
  [/\bdefense\b/g, "defence"],
  [/\boffense\b/g, "offence"],
  [/\blicense\b(?= (holder|fee|is|was|to|for|of)\b)/g, "licence"],
  [/\bprogram(s)?\b(?! (code|file|language))/g, "programme$1"],
  [/\bProgram(s)?\b/g, "Programme$1"],
  [/\bgotten\b/g, "got"],
  [/\bfill out\b/g, "fill in"],
  [/\breach out to\b/g, "contact"],
  [/\blearnings\b/g, "lessons"],
];

/** One string, corrected. */
export function tidy(text: string): string {
  let t = text;
  // Dashes used as punctuation become commas or colons. A dash between two
  // numbers is a range and becomes "to".
  t = t.replace(/(\d)\s*[–—]\s*(\d)/g, "$1 to $2");
  t = t.replace(/\s*—\s*/g, ", ").replace(/\s+–\s+/g, ", ");
  // No comma before "and" (Heidi, 8 December 2026).
  t = t.replace(/,(\s+)and\b/g, "$1and");
  // No sentence starts with "And" or "But" (Heidi, 21 September 2026).
  t = t.replace(/(^|[.!?]\s+)And\s+(\w)/g, (_m, lead: string, c: string) => `${lead}${c.toUpperCase()}`);
  t = t.replace(/(^|[.!?]\s+)But\s+/g, "$1However, ");
  for (const [from, to] of SPELLINGS) t = t.replace(from, to);
  return t.replace(/ {2,}/g, " ").replace(/,\s*,/g, ",");
}

/** Every string in a value, corrected; the shape is unchanged. */
export function tidyDeep<T>(value: T): T {
  if (typeof value === "string") return tidy(value) as T;
  if (Array.isArray(value)) return value.map((v) => tidyDeep(v)) as T;
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = tidyDeep(v);
    return out as T;
  }
  return value;
}

/** Sentences a rule cannot fix, for the development notes. */
export function styleFindings(value: unknown, where: string): string[] {
  const found: string[] = [];
  const visit = (v: unknown) => {
    if (typeof v === "string") {
      const m = v.match(/(^|[.!?]\s+)(And|But)\s[^.!?]{0,60}/);
      if (m) found.push(`${where}: a sentence begins "${m[2]}": "${m[0].trim().slice(0, 70)}"`);
    } else if (Array.isArray(v)) v.forEach(visit);
    else if (v && typeof v === "object") Object.values(v).forEach(visit);
  };
  visit(value);
  return found;
}
