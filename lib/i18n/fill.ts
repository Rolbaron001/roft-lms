/**
 * Filling a phrase's {placeholders}, with "1 decision" rather than "1 decisions".
 *
 * Roland, 19 November 2026: the moderation report read "1 decisions". About
 * seventy English phrases put a count straight before a plural noun, and each
 * would otherwise need a second phrase for one. So in an English phrase, when
 * the value filled in is 1, the noun right after it becomes singular, and a
 * verb right after that agrees ("1 module is in no study unit"). Only the
 * nouns listed here change; any other word is left as written.
 *
 * Applied to English only: a translation carries its own grammar. Imports
 * nothing, so the browser can use it.
 */
const SINGULAR: Record<string, string> = {
  activities: "activity",
  answers: "answer",
  assessors: "assessor",
  attempts: "attempt",
  bytes: "byte",
  certificates: "certificate",
  classes: "class",
  codes: "code",
  cohorts: "cohort",
  competencies: "competency",
  courses: "course",
  credits: "credit",
  criteria: "criterion",
  days: "day",
  decisions: "decision",
  discussions: "discussion",
  documents: "document",
  elements: "element",
  entries: "entry",
  facilitators: "facilitator",
  files: "file",
  hours: "hour",
  items: "item",
  learners: "learner",
  lessons: "lesson",
  lines: "line",
  logbooks: "logbook",
  marks: "mark",
  minutes: "minute",
  moderators: "moderator",
  modules: "module",
  options: "option",
  organisations: "organisation",
  pages: "page",
  papers: "paper",
  parts: "part",
  people: "person",
  problems: "problem",
  questions: "question",
  records: "record",
  replies: "reply",
  requirements: "requirement",
  responses: "response",
  rows: "row",
  seconds: "second",
  sessions: "session",
  sheets: "sheet",
  slides: "slide",
  spellings: "spelling",
  statements: "statement",
  steps: "step",
  submissions: "submission",
  tasks: "task",
  terms: "term",
  things: "thing",
  times: "time",
  topics: "topic",
  units: "unit",
  weeks: "week",
  words: "word",
};

/*
 * The verb after a count of one agrees as well, whether a noun stands between
 * ("1 module is") or not: "{count} have no induction date" read "1 have no
 * induction date" (Roland, 1 December 2026).
 */
const AGREE: Record<string, string> = {
  are: "is",
  were: "was",
  have: "has",
  hold: "holds",
  belong: "belongs",
  need: "needs",
  remain: "remains",
  wait: "waits",
  do: "does",
  "aren't": "isn't",
  "weren't": "wasn't",
  "haven't": "hasn't",
  "don't": "doesn't",
};
const VERBS = Object.keys(AGREE).join("|");

const isOne = (value: unknown) => value === 1 || value === "1";

export function fillPhrase(phrase: string, values: Record<string, string | number> | undefined, english: boolean): string {
  if (!values) return phrase;
  const agreed = english
    ? phrase
        .replace(
          // A few qualifiers may stand between: "1 internal assessment criterion", "1 class session".
          new RegExp(`\\{(\\w+)\\} ((?:(?:internal|assessment|class|work|study) )*)([a-z]+)(?: (${VERBS})(?![\\w']))?`, "g"),
          (all, name: string, between: string, noun: string, verb?: string) => {
            if (!isOne(values[name]) || !(noun in SINGULAR)) return all;
            return `{${name}} ${between}${SINGULAR[noun]}${verb ? ` ${AGREE[verb]}` : ""}`;
          },
        )
        // A verb straight after the count: "{count} have no induction date".
        .replace(new RegExp(`\\{(\\w+)\\} (${VERBS})(?![\\w'])`, "g"), (all, name: string, verb: string) =>
          isOne(values[name]) ? `{${name}} ${AGREE[verb]}` : all,
        )
    : phrase;
  return agreed.replace(/\{(\w+)\}/g, (all, name: string) => (name in values ? String(values[name]) : all));
}
