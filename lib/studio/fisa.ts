import type { ProgrammeSource } from "./model";

/**
 * What a skills programme document says about its FISA, read by rule.
 *
 * A skills programme has no external assessment specification: its own
 * document says how the Final Integrated Supervised Assessment is run, and
 * the provider sets, moderates and conducts it. Heidi, 18 December 2026: the
 * pass mark is "what is stated by the SP document", and whether there is a
 * practical part "depends on the programme". The two documents the rules were
 * written against say different things, which is the point:
 *
 *   - SP-220320 Assessment Practitioner: "A final written assessment", at most
 *     4 hours, pass mark 60%, assessed by a rubric on a brief or job card;
 *   - SP-260508 RPL Advisor: "A final written assessment and practical
 *     assessment"; written at most 3 hours, 100 marks, 75% to be competent;
 *     practical 3 hours, declared competent, with probing questions and
 *     compulsory sections marked with an asterisk.
 *
 * Anything a document does not state takes a default and says so, for the
 * development notes. Pure: text in, rules out.
 */

export type FisaRules = {
  written: { minutes: number; marks: number; passPercent: number };
  /** Null when the document asks for a written FISA only. */
  practical: { minutes: number } | null;
  /** What was assumed because the document did not say. */
  notes: string[];
};

const hours = (value: string) => Math.round(Number(value.replace(",", ".")) * 60);

/** The FISA section of a skills programme document: from its continuous assessment to the submission of results. */
export function fisaSection(text: string): string {
  const format = text.search(/Format\s+of\s+FISA/i);
  const anchor = format >= 0 ? format : text.search(/Final\s+Integrated\s+Supervised\s+Assessment\s*\(FISA\)\s*\n?\s*All learners/i);
  if (anchor < 0) return "";
  const before = text.slice(0, anchor);
  const continuous = before.lastIndexOf("Continuous Assessment");
  const start = continuous >= 0 && anchor - continuous < 3000 ? continuous : Math.max(0, anchor - 1500);
  const rest = text.slice(anchor);
  const end = rest.search(/\n\s*\d{1,2}\.\s*\n?\s*(Recognition of Prior Learning|INTERNATIONAL COMPARABILITY)\b|\n\s*INTERNATIONAL COMPARABILITY/i);
  return text.slice(start, end > 0 ? anchor + end : anchor + 12000).trim();
}

export function fisaRules(source: Pick<ProgrammeSource, "text">): FisaRules {
  const text = source.text.assessment ?? "";
  const notes: string[] = [];
  const practicalAt = text.search(/Standards\s+for\s+Practical\s+Final/i);
  const writtenText = practicalAt > 0 ? text.slice(0, practicalAt) : text;
  const practicalText = practicalAt > 0 ? text.slice(practicalAt) : "";
  const format = /Format\s+of\s+FISA\s*:?\s*([^\n]*(?:\n[^\n]*)?)/i.exec(text)?.[1] ?? "";
  const practical = practicalAt > 0 || /practical/i.test(format);

  const writtenTime =
    /maximum\s+of\s+(\d(?:[.,]\d)?)\s*hours?/i.exec(writtenText) ??
    /maximum\s+time\s+allocated[^.\d]{0,20}(\d(?:[.,]\d)?)\s*hours?/i.exec(writtenText) ??
    /duration\s+is\s+(\d(?:[.,]\d)?)\s*hours?/i.exec(writtenText);
  const pass =
    /require\s+(\d{2})\s*%/i.exec(text) ?? /pass\s*mark\s*(?:is|of|:)?\s*(\d{2})\s*%/i.exec(text) ?? /(\d{2})\s*%\s*(?:for the FISA|to be declared competent|pass)/i.exec(text);
  const marks = /total\s+mark[^.]{0,60}?(\d{2,3})\s*marks/i.exec(writtenText);
  const practicalTime = /duration\s+is\s+(\d(?:[.,]\d)?)\s*hours?/i.exec(practicalText) ?? /maximum\s+of\s+(\d(?:[.,]\d)?)\s*hours?/i.exec(practicalText);

  if (!text.trim()) notes.push("The skills programme document's FISA section could not be read; the FISA was written to a 3-hour paper of 100 marks with a 60% pass mark. Check it against the document.");
  else {
    if (!writtenTime) notes.push("The skills programme document gives no time for the written FISA; 3 hours was used.");
    if (!pass) notes.push("The skills programme document gives no FISA pass mark; 60% was used.");
  }
  if (practical && !practicalTime) notes.push("The skills programme document gives no time for the practical FISA; 3 hours was used.");

  return {
    written: { minutes: writtenTime ? hours(writtenTime[1]) : 180, marks: marks ? Number(marks[1]) : 100, passPercent: pass ? Number(pass[1]) : 60 },
    practical: practical ? { minutes: practicalTime ? hours(practicalTime[1]) : 180 } : null,
    notes,
  };
}
