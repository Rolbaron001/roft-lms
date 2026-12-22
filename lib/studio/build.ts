import type { ZodType } from "zod";
import {
  handbookFrontSchema,
  handbookPartSchema,
  studyUnitsSchema,
  summativeSchema,
  workbookSchema,
  type HandbookFront,
  type HandbookPart,
  type ProgrammeSource,
  type SourceModule,
  type StudyUnitPlan,
  type SummativeContent,
  type WorkbookContent,
} from "./model";
import { buildSchedule, checkStudyUnits, documentPlan, moduleByCode, names, type DocumentPlan, type Naming, type ScheduleRules, type WorkbookPlan } from "./plan";
import {
  facilitationPlanPrompt,
  fisaAvoid,
  fisaPracticalPrompt,
  fisaWrittenPrompt,
  handbookDigest,
  handbookExtraPrompt,
  handbookFrontPrompt,
  handbookPartPrompt,
  jobAidsPrompt,
  mockEisaPrompt,
  readingListPrompt,
  studyUnitsPrompt,
  summativePrompt,
  summativeRules,
  systemPrompt,
  workbookExtraPrompt,
  workbookPrompt,
  SUMMATIVE,
} from "./prompts";
import { fisaRules, type FisaRules } from "./fisa";
import { fisaPracticalSchema, fisaWrittenSchema, PROBING_CATEGORIES, PROBING_LABELS, type FisaPracticalContent, type FisaWrittenContent } from "./model";
import { fisaWrittenTotal, renderFisaPractical, renderFisaWritten } from "./render-fisa";
import { z } from "zod";
import { activitySchema, facilitationPlanSchema, jobAidsSchema, readingListSchema, type CheckedReading } from "./model";
import { checkReadingList } from "./reading-check";
import {
  renderAlignment,
  renderFacilitationPlan,
  renderHandbook,
  renderJobAid,
  renderMatrix,
  renderNotes,
  renderReadingList,
  renderSchedule,
  renderSummative,
  renderWorkbook,
  scheduleSheet,
  type Context,
  type LectureInfo,
} from "./render";
import { styleFindings, tidyDeep } from "./tidy";
import type { Look } from "./ooxml";

/**
 * Builds a whole programme from its three regulator documents.
 *
 * Every model answer is kept (`store`), so a run that stops part-way, or a
 * person who rejects one document, costs only that document again. The
 * provider is behind `ask`, which is all this module knows of it: the server
 * passes the person's own AI extension (Gemini or Claude), a local build
 * passes Claude Code on the developer's machine.
 */

export type Ask = (input: { task: string; system: string; prompt: string; lighter?: boolean }) => Promise<string>;

/**
 * The pieces a lighter model writes (Roland, 20 December 2026: "I need proper
 * content and for that I trust Opus ... if the two can be used together with
 * the same quality outcome then I would like you to make the adjustment").
 *
 * Facilitation plans, handouts and reading lists decide nothing about the
 * programme. The code links each lecture to its topics and each handout to its
 * study unit; the model only rearranges handbook text the person's own model
 * has already written, and the build checks the result (minutes that add up,
 * every reference looked up). Study units, the handbook, workbooks,
 * assessments, FISA and the Mock EISA decide coverage of the outcomes and stay
 * with the person's own model.
 */
export function writtenLighter(key: string): boolean {
  return /^(fp|ho|rl)-/.test(key);
}

export type Store = {
  read(key: string): Promise<unknown | null>;
  write(key: string, value: unknown): Promise<void>;
};

export type BuildInput = {
  source: ProgrammeSource;
  ask: Ask;
  store: Store;
  look: Look;
  naming: Naming;
  rules: ScheduleRules;
  /** The instructional designer's brief for the whole programme; every request carries it. */
  brief?: string;
  year: number;
  concurrency?: number;
  /** Generate only these keys' content (for a single document again); all when omitted. */
  only?: (key: string) => boolean;
  /** The instructional designer's own instruction for a document, by key, when it is written again. */
  guidance?: Record<string, string>;
  /** Stop after the study units, for a person to approve them. */
  studyUnitsOnly?: boolean;
  log?: (line: string) => void;
  /** Told each time an answer is in hand, whether just written or kept from before, for an honest progress count. */
  kept?: (key: string) => void;
  /** How reading-list links are opened; the platform's own fetch unless a test gives another. */
  fetch?: (url: string, init?: RequestInit) => Promise<Response>;
};

export type BuildOutput = {
  plan: StudyUnitPlan;
  docs: DocumentPlan;
  files: Map<string, Uint8Array>;
  notes: { title: string; lines: string[] }[];
};

export class StudioBuildError extends Error {}

/**
 * The subscription's usage limit was reached. Not a failed document: the
 * whole build stops, keeps what it has, and carries on when run again after
 * the limit resets. On 15 December 2026 a limit reached mid-build was
 * counted as a failure against every remaining document, three attempts
 * each, in under a minute.
 */
export class StudioPausedError extends Error {}

const LIMIT = /usage limit|session limit|rate limit|limit reached|quota|resets? (at )?\d|RESOURCE_EXHAUSTED|\b429\b/i;

function parseJson(text: string): unknown {
  const trimmed = (text ?? "").trim();
  const candidates = [trimmed];
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) candidates.push(fenced[1].trim());
  const a = trimmed.indexOf("{");
  const b = trimmed.lastIndexOf("}");
  if (a !== -1 && b > a) candidates.push(trimmed.slice(a, b + 1));
  for (const c of candidates) {
    for (const attempt of [c, escapeControlsInStrings(c)]) {
      try {
        return JSON.parse(attempt);
      } catch {
        continue;
      }
    }
  }
  return null;
}

/**
 * A line break typed inside a string, which JSON forbids and models write.
 * On 16 December 2026 a complete 79,000-character summative was refused for
 * one "\nMaximum 6 marks." Escapes control characters inside strings only.
 */
function escapeControlsInStrings(text: string): string {
  let out = "";
  let inString = false;
  let escaped = false;
  for (const ch of text) {
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      else if (ch === "\n") { out += "\\n"; continue; }
      else if (ch === "\r") continue;
      else if (ch === "\t") { out += "\\t"; continue; }
    } else if (ch === '"') inString = true;
    out += ch;
  }
  return out;
}

/** Asks, checks the answer against its shape, and asks once more with the problems if it does not fit. */
async function askFor<T>(input: BuildInput, key: string, schema: ZodType<T>, prompt: string, extra?: (value: T) => string[]): Promise<T> {
  const cached = await input.store.read(key);
  if (cached && !(input.only && input.only(key))) {
    const ok = schema.safeParse(cached);
    // Tidied again, so a house-style rule added later reaches answers already written.
    if (ok.success) {
      input.kept?.(key);
      return tidyDeep(ok.data);
    }
  }
  const system = systemPrompt(input.source, input.look.providerName, input.brief);
  const note = input.guidance?.[key];
  if (note) prompt = `${prompt}\n\nThe instructional designer has asked for this to be written again, with this instruction, which takes precedence over anything above it:\n${note}`;
  let lastProblems: string[] = [];
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const ask = lastProblems.length
      ? `${prompt}\n\nYour previous answer could not be used, for these reasons:\n${lastProblems.map((x) => `- ${x}`).join("\n")}\nAnswer again in full, correcting them.`
      : prompt;
    input.log?.(`  asking: ${key}${attempt > 1 ? ` (attempt ${attempt})` : ""}`);
    let text: string;
    try {
      text = await input.ask({ task: `studio:${key}`, system, prompt: ask, lighter: writtenLighter(key) });
    } catch (err) {
      const message = (err as Error).message;
      if (LIMIT.test(message)) throw new StudioPausedError(`Paused: the AI subscription's usage limit was reached (${message}). Everything written so far is kept; continue once it resets.`);
      lastProblems = [`The request failed: ${message}`];
      continue;
    }
    const json = parseJson(text);
    if (json === null) {
      // Kept, so that a failure can be read rather than guessed at.
      await input.store.write(`${key}.unreadable`, { attempt, length: text.length, text });
      lastProblems = ["The answer was not a JSON object."];
      continue;
    }
    const parsed = schema.safeParse(json);
    if (!parsed.success) {
      lastProblems = parsed.error.issues.slice(0, 12).map((i) => `${i.path.join(".")}: ${i.message}`);
      continue;
    }
    const value = tidyDeep(parsed.data);
    const problems = extra ? extra(value) : [];
    if (problems.length && attempt < 3) {
      lastProblems = problems;
      continue;
    }
    if (extra) await input.store.write(`${key}.gaps`, problems);
    await input.store.write(key, value);
    input.kept?.(key);
    return value;
  }
  throw new StudioBuildError(`${key}: ${lastProblems.join("; ")}`);
}

async function pool<T>(items: T[], size: number, work: (item: T) => Promise<void>): Promise<string[]> {
  const failures: string[] = [];
  let next = 0;
  let paused: StudioPausedError | null = null;
  await Promise.all(
    Array.from({ length: Math.max(1, size) }, async () => {
      while (next < items.length && !paused) {
        const item = items[next];
        next += 1;
        try {
          await work(item);
        } catch (err) {
          if (err instanceof StudioPausedError) paused = err;
          else failures.push((err as Error).message);
        }
      }
    }),
  );
  if (paused) throw paused;
  return failures;
}

/** Codes a workbook must cover that it does not. */
function workbookGaps(source: ProgrammeSource, topics: string[], content: WorkbookContent): string[] {
  const gaps: string[] = [];
  for (const code of topics) {
    const topic = source.modules.flatMap((m) => m.topics).find((t) => t.code === code);
    if (!topic) continue;
    const acts = content.activities.filter((a) => a.topic === code);
    if (!acts.length) gaps.push(`No activity covers ${code}.`);
    const covered = new Set(acts.flatMap((a) => [...a.elements, ...a.criteria]).map((c) => c.toUpperCase()));
    for (const e of topic.elements) if (!covered.has(e.code)) gaps.push(`${code}: element ${e.code} is not covered by any activity.`);
    for (const c of topic.criteria) if (!covered.has(c.code)) gaps.push(`${code}: criterion ${c.code} is not covered by any activity.`);
  }
  for (const a of content.activities) {
    if ((a.type === "mcq" || a.type === "multi_select") && a.items.some((i) => !i.options || i.options.length < 4)) gaps.push(`Activity "${a.title}": every multiple-choice question needs four or more options.`);
    if (a.type === "match" && (!a.columnB || a.columnB.length < a.items.length)) gaps.push(`Activity "${a.title}": column B needs an entry for every item.`);
  }
  return gaps;
}

function summativeGaps(source: ProgrammeSource, modules: string[], content: SummativeContent): string[] {
  const gaps: string[] = [];
  const total = content.sections.reduce((a, s) => a + s.questions.reduce((b, q) => b + q.marks, 0), 0);
  if (total !== SUMMATIVE.marks) gaps.push(`The marks total ${total}; they must total exactly ${SUMMATIVE.marks}.`);
  const assessed = new Set(content.sections.flatMap((s) => s.questions.flatMap((q) => q.criteria)).map((c) => c.toUpperCase().replace(/\s+/g, " ")));
  for (const code of modules) {
    const m = moduleByCode(source, code);
    if (!m) continue;
    for (const t of m.topics) for (const c of t.criteria) {
      const key = `${m.code} ${c.code}`.toUpperCase();
      if (![...assessed].some((a) => a.includes(key) || a.includes(`${m.code.replace("-", "")} ${c.code}`))) gaps.push(`${m.code} ${c.code} (${t.code}) is not assessed by any question.`);
    }
  }
  for (const s of content.sections) if ((s.type === "mcq" || s.type === "multi_select") && s.questions.some((q) => !q.options || q.options.length < 4)) gaps.push(`Section "${s.title}": every multiple-choice question needs four or more options.`);
  return gaps;
}

/**
 * What was written before the programme's criteria were read, and what to do
 * with it now that they are (22 December 2026).
 *
 * Nothing is thrown away unread. A workbook is written with the curriculum's
 * own text beside it, so it may cover the criteria already: 97154's eighteen
 * covered all 122, one of them by bare number ("1" for IAC0201), which is put
 * right here. Only a piece that does not answer to the criteria is set aside
 * to be written again; a workbook with a few gaps is kept, and the build adds
 * the activities it lacks. The handbook teaches by element and is kept.
 */
export function afterCriteria(source: ProgrammeSource, plan: StudyUnitPlan, answers: Map<string, unknown>): { aside: string[]; rewritten: Map<string, unknown> } {
  const docs = documentPlan(source, plan);
  const aside: string[] = [];
  const rewritten = new Map<string, unknown>();
  const topicOf = new Map(source.modules.flatMap((m) => m.topics).map((t) => [t.code, t]));
  for (const wb of docs.workbooks) {
    const key = `wb-${wb.number}`;
    const held = workbookSchema.safeParse(answers.get(key));
    if (!held.success) continue;
    const coded = (topic: string | undefined, code: string) => {
      const place = /^\d{1,2}$/.exec(code.trim());
      return (place && topic && topicOf.get(topic)?.criteria[Number(place[0]) - 1]?.code) || code;
    };
    const only = wb.topics.length === 1 ? wb.topics[0] : undefined;
    const content: WorkbookContent = {
      ...held.data,
      activities: held.data.activities.map((a) => ({ ...a, criteria: a.criteria.map((c) => coded(a.topic, c)) })),
      rubric: held.data.rubric.map((r) => ({ ...r, criterion: coded(only, r.criterion) })),
    };
    const wanted = wb.topics.reduce((n, code) => n + (topicOf.get(code)?.criteria.length ?? 0), 0);
    const uncovered = workbookGaps(source, wb.topics, content).filter((g) => /: criterion \S+ is not covered/.test(g)).length;
    if (uncovered * 2 > wanted) aside.push(key, `${key}-extra`);
    else {
      if (uncovered) aside.push(`${key}-extra`);
      if (JSON.stringify(content) !== JSON.stringify(held.data)) rewritten.set(key, content);
    }
  }
  for (const sa of docs.summatives) {
    for (const key of [`sa-${sa.studyUnit}-v1`, `sa-${sa.studyUnit}-v2`]) {
      const held = summativeSchema.safeParse(answers.get(key));
      if (held.success && summativeGaps(source, sa.modules, held.data).some((g) => /is not assessed by any question/.test(g))) aside.push(key);
    }
  }
  const mock = summativeSchema.safeParse(answers.get("mock-eisa"));
  if (mock.success && !mock.data.sections.some((s) => s.questions.some((q) => q.criteria.some((c) => /\bIAC/i.test(c))))) aside.push("mock-eisa");
  return { aside: aside.filter((key) => answers.has(key)), rewritten };
}

/** What a written FISA must have that this one does not. */
export function fisaWrittenGaps(source: ProgrammeSource, rules: FisaRules, content: FisaWrittenContent): string[] {
  const gaps: string[] = [];
  const total = fisaWrittenTotal(content);
  if (total !== rules.written.marks) gaps.push(`The marks total ${total}; they must total exactly ${rules.written.marks}.`);
  const minutes = content.sections.reduce((a, s) => a + s.minutes, 0);
  if (minutes > rules.written.minutes) gaps.push(`The sections' recommended times add up to ${minutes} minutes; the document allows ${rules.written.minutes}.`);
  const parts = content.sections.flatMap((s) => s.questions.flatMap((q) => q.parts));
  for (const part of parts) {
    const points = part.markPoints.reduce((a, m) => a + m.marks, 0);
    if (points !== part.marks) gaps.push(`"${part.prompt.slice(0, 60)}": its mark points add up to ${points}, not its ${part.marks} marks.`);
  }
  const named = parts.flatMap((part) => part.criteria).join(" | ").toUpperCase().replace(/\s+/g, " ");
  for (const e of source.exitLevelOutcomes) {
    if (!new RegExp(`ELO ${e.number}\\b`).test(named)) gaps.push(`ELO ${e.number} is not tested by any part.`);
    else e.criteria.forEach((_, i) => {
      if (!new RegExp(`ELO ${e.number} AAC ${i + 1}\\b`).test(named)) gaps.push(`ELO ${e.number} AAC ${i + 1} is not tested by any part.`);
    });
  }
  return gaps;
}

/** What a practical FISA must have that this one does not. */
export function fisaPracticalGaps(source: ProgrammeSource, content: FisaPracticalContent): string[] {
  const gaps: string[] = [];
  for (const c of PROBING_CATEGORIES) if (!content.questions.some((q) => q.category === c)) gaps.push(`No probing question of the kind "${PROBING_LABELS[c]}".`);
  const named = content.tasks.flatMap((t) => t.criteria).join(" | ").toUpperCase();
  for (const e of source.exitLevelOutcomes) if (!new RegExp(`ELO ${e.number}\\b`).test(named)) gaps.push(`ELO ${e.number} is not covered by any task.`);
  return gaps;
}

const COVERAGE = /is not covered by any activity|^No activity covers/;

const workbookExtraSchema = z.object({
  activities: z.array(activitySchema).min(1),
  rubric: z.array(workbookSchema.shape.rubric.element).default([]),
});

/** The workbook with activities added for anything it still leaves uncovered; never left with a gap it could close. */
async function completeWorkbook(input: BuildInput, plan: StudyUnitPlan, wb: WorkbookPlan, content: WorkbookContent): Promise<WorkbookContent> {
  const missing = workbookGaps(input.source, wb.topics, content).filter((g) => COVERAGE.test(g));
  if (!missing.length) return content;
  const merge = (extra: z.infer<typeof workbookExtraSchema>): WorkbookContent => {
    const order = (a: { topic: string }) => {
      const i = wb.topics.indexOf(a.topic);
      return i === -1 ? wb.topics.length : i;
    };
    const known = new Set(content.rubric.map((r) => r.criterion.toUpperCase()));
    return {
      ...content,
      // Sorted by topic, which is stable, so the added activities follow their topic's own.
      activities: [...content.activities, ...extra.activities].sort((a, b) => order(a) - order(b)),
      rubric: [...content.rubric, ...extra.rubric.filter((r) => !known.has(r.criterion.toUpperCase()))],
    };
  };
  const extra = await askFor(input, `wb-${wb.number}-extra`, workbookExtraSchema, workbookExtraPrompt(input.source, plan, wb, missing), (e) => [
    ...workbookGaps(input.source, wb.topics, merge(e)).filter((g) => COVERAGE.test(g)),
    ...workbookGaps(input.source, wb.topics, { ...content, activities: e.activities }).filter((g) => !COVERAGE.test(g)),
  ]);
  const merged = merge(extra);
  await input.store.write(`wb-${wb.number}.gaps`, workbookGaps(input.source, wb.topics, merged));
  return merged;
}

/** Elements of a topic that no section of its handbook part teaches. */
export function handbookGaps(topic: { code: string; elements: { code: string }[] }, part: HandbookPart): string[] {
  const taught = new Set(part.sections.flatMap((s) => s.elements).map((e) => e.toUpperCase().trim()));
  return topic.elements.filter((e) => !taught.has(e.code.toUpperCase())).map((e) => `${topic.code}: element ${e.code} is not taught in any section.`);
}

const handbookExtraSchema = z.object({ sections: handbookPartSchema.shape.sections });

/** The handbook part with sections added for any element it does not teach, so every workbook activity has its reading. */
async function completeHandbookPart(input: BuildInput, module: SourceModule, code: string, part: HandbookPart): Promise<HandbookPart> {
  const topic = module.topics.find((t) => t.code === code);
  if (!topic) return part;
  const missing = handbookGaps(topic, part);
  if (!missing.length) return part;
  const extra = await askFor(input, `hb-${code}-extra`, handbookExtraSchema, handbookExtraPrompt(input.source, module, code, missing), (e) =>
    handbookGaps(topic, { ...part, sections: [...part.sections, ...e.sections] }),
  );
  const merged = { ...part, sections: [...part.sections, ...extra.sections] };
  await input.store.write(`hb-${code}.gaps`, handbookGaps(topic, merged));
  return merged;
}

/** "18:30 to 20:30" is 120 minutes. */
function minutesOf(time: string): number {
  const m = /(\d{1,2}):(\d{2})\D+(\d{1,2}):(\d{2})/.exec(time);
  if (!m) return 120;
  return Number(m[3]) * 60 + Number(m[4]) - (Number(m[1]) * 60 + Number(m[2]));
}

/** The external assessment's pass mark and duration, where the specification states them. */
export function eisaRules(source: ProgrammeSource): { passPercent: number; minutes: number } {
  const text = source.text.assessment ?? "";
  const pass = /pass\s*mark[^.%]{0,60}?(\d{2})\s*%/i.exec(text) ?? /(\d{2})\s*%[^.]{0,40}pass/i.exec(text);
  const hours = /written[^.]{0,120}?(\d(?:[.,]\d)?)\s*hours?/i.exec(text);
  return {
    passPercent: pass ? Number(pass[1]) : 60,
    minutes: hours ? Math.round(Number(hours[1].replace(",", ".")) * 60) : SUMMATIVE.minutes,
  };
}

/**
 * A study unit's reading list, checked. Asked once; if too few entries
 * survive the check, asked again with the failures named so they are not
 * offered twice. The checked result is kept, so a rebuild does not open
 * every link again.
 */
async function readingListFor(input: BuildInput, plan: StudyUnitPlan, unit: number, topics: string[]): Promise<{ kept: CheckedReading[]; dropped: string[] }> {
  const key = `rl-${unit}`;
  const saved = (await input.store.read(`${key}.checked`)) as { kept: CheckedReading[]; dropped: string[] } | null;
  if (saved && !(input.only && input.only(key))) {
    input.kept?.(key);
    return saved;
  }
  const kept: CheckedReading[] = [];
  const dropped: string[] = [];
  for (const attempt of [1, 2]) {
    const list = await askFor(input, attempt === 1 ? key : `${key}-again`, readingListSchema, readingListPrompt(input.source, plan, unit, topics, dropped));
    const result = await checkReadingList(list, input.fetch);
    for (const k of result.kept) if (!kept.some((x) => x.title.toLowerCase() === k.title.toLowerCase())) kept.push(k);
    dropped.push(...result.dropped);
    if (kept.length >= 5) break;
  }
  await input.store.write(`${key}.checked`, { kept, dropped });
  return { kept, dropped };
}

/** The order the handbook teaches the modules: by study unit, knowledge before practice. */
function handbookOrder(source: ProgrammeSource, plan: StudyUnitPlan): SourceModule[] {
  const out: SourceModule[] = [];
  for (const u of [...plan.studyUnits].sort((a, b) => a.number - b.number)) {
    const ms = u.primary.map((c) => moduleByCode(source, c)).filter((m): m is SourceModule => !!m && m.component !== "workplace");
    out.push(...ms.filter((m) => m.component === "knowledge"), ...ms.filter((m) => m.component === "practical"));
  }
  return out;
}

export async function studyUnitsFor(input: BuildInput): Promise<StudyUnitPlan> {
  return askFor(input, "study-units", studyUnitsSchema, studyUnitsPrompt(input.source), (plan) => checkStudyUnits(input.source, plan));
}

/**
 * Every answer a whole build needs, by key, worked out the way the build
 * itself works them out. 19 December 2026: the page counted only workbooks,
 * summatives and handbook parts, so 97154 showed 59 of 59 while the handbook
 * front, the facilitation plans, the handouts and reading lists and the final
 * assessment were still to come.
 */
export function expectedAnswers(source: ProgrammeSource, plan: StudyUnitPlan, rules: BuildInput["rules"]): string[] {
  const docs = documentPlan(source, plan);
  const fisa = source.kind === "skills_programme" ? fisaRules(source) : null;
  const order = handbookOrder(source, plan);
  const keys: string[] = [
    ...docs.workbooks.map((wb) => `wb-${wb.number}`),
    ...docs.summatives.flatMap((sa) => [`sa-${sa.studyUnit}-v1`, `sa-${sa.studyUnit}-v2`]),
    ...order.flatMap((m) => m.topics.map((t) => `hb-${t.code}`)),
    "hb-front",
  ];
  const schedule = buildSchedule(source, plan, docs, rules, fisa ? { practical: !!fisa.practical } : undefined);
  for (const r of schedule.rows) if (r.kind === "lecture" && r.studyUnit && r.lecture && r.topics?.length) keys.push(`fp-${r.lecture}`);
  for (const unit of plan.studyUnits) {
    if (order.some((m) => unit.primary.includes(m.code) && m.topics.length)) keys.push(`ho-${unit.number}`, `rl-${unit.number}`);
  }
  if (fisa) keys.push("fisa-v1-written", "fisa-v2-written", ...(fisa.practical ? ["fisa-v1-practical", "fisa-v2-practical"] : []));
  else keys.push("mock-eisa");
  return [...new Set(keys)];
}

export async function buildProgramme(input: BuildInput): Promise<BuildOutput> {
  const log = input.log ?? (() => {});
  const { source } = input;
  log(`Study units for ${source.saqaId} ${source.title}`);
  const plan = await studyUnitsFor(input);
  const docs = documentPlan(source, plan);
  const files = new Map<string, Uint8Array>();
  const notes: { title: string; lines: string[] }[] = [];
  if (input.studyUnitsOnly) return { plan, docs, files, notes };

  const ctx: Context = { source, plan, look: input.look, qualityPartner: (await input.store.read("study-units") as { qualityPartner?: string } | null)?.qualityPartner ?? "", year: input.year };
  const n = input.naming;
  const style: string[] = [];
  const failures: string[] = [];
  const concurrency = input.concurrency ?? 2;
  // A skills programme ends in its own FISA, and its summatives pass at the mark its document sets.
  const skills = source.kind === "skills_programme";
  const fisa = skills ? fisaRules(source) : null;
  const saRules = summativeRules(source, fisa);

  // Workbooks.
  log(`${docs.workbooks.length} workbooks`);
  failures.push(
    ...(await pool(docs.workbooks, concurrency, async (wb) => {
      const first = await askFor(input, `wb-${wb.number}`, workbookSchema, workbookPrompt(source, plan, wb), (c) => workbookGaps(source, wb.topics, c));
      const content = await completeWorkbook(input, plan, wb, first);
      style.push(...styleFindings(content, names.workbook(n, wb)));
      const out = await renderWorkbook(ctx, wb, content);
      files.set(`Study Unit ${wb.studyUnit}/${names.workbook(n, wb)}.docx`, out.learner);
      files.set(`Study Unit ${wb.studyUnit}/${names.workbook(n, wb, true)}.docx`, out.guide);
      log(`  done: ${names.workbook(n, wb)}`);
    })),
  );

  // Summatives: Version 2 is written knowing Version 1, so it does not repeat it.
  log(`${docs.summatives.length} summative assessments, two versions each`);
  failures.push(
    ...(await pool(docs.summatives, concurrency, async (sa) => {
      const v1 = await askFor(input, `sa-${sa.studyUnit}-v1`, summativeSchema, summativePrompt(source, plan, sa.studyUnit, sa.modules, 1, [], saRules), (c) => summativeGaps(source, sa.modules, c));
      const avoid = v1.sections.flatMap((s) => [s.scenario ?? "", ...s.questions.map((q) => q.prompt)]).filter(Boolean);
      const v2 = await askFor(input, `sa-${sa.studyUnit}-v2`, summativeSchema, summativePrompt(source, plan, sa.studyUnit, sa.modules, 2, avoid, saRules), (c) => summativeGaps(source, sa.modules, c));
      for (const [version, content] of [[1, v1], [2, v2]] as const) {
        style.push(...styleFindings(content, names.summative(n, sa.studyUnit, version)));
        const out = await renderSummative(ctx, sa.studyUnit, version, content, undefined, skills ? saRules : undefined);
        files.set(`Study Unit ${sa.studyUnit}/${names.summative(n, sa.studyUnit, version)}.docx`, out.script);
        files.set(`Study Unit ${sa.studyUnit}/${names.summative(n, sa.studyUnit, version, true)}.docx`, out.guide);
      }
      log(`  done: SA${sa.studyUnit} V1 and V2`);
    })),
  );

  // The handbook, a topic at a time.
  const order = handbookOrder(source, plan);
  const topics = order.flatMap((m) => m.topics.map((t) => ({ module: m, code: t.code })));
  log(`Handbook: ${topics.length} parts`);
  const parts = new Map<string, HandbookPart>();
  failures.push(
    ...(await pool(topics, concurrency, async ({ module, code }) => {
      const written = await askFor(input, `hb-${code}`, handbookPartSchema, handbookPartPrompt(source, module, code));
      const part = await completeHandbookPart(input, module, code, written);
      parts.set(code, part);
      style.push(...styleFindings(part, `Handbook ${code}`));
    })),
  );
  // The introduction and conclusion: a failure here costs the handbook, not the build.
  failures.push(
    ...(await pool(["hb-front"], 1, async () => {
      const front: HandbookFront = await askFor(input, "hb-front", handbookFrontSchema, handbookFrontPrompt(source, plan));
      files.set(`${names.handbook(n)}.docx`, await renderHandbook(ctx, front, parts, order, docs));
    })),
  );

  // What rules build without a model.
  const schedule = buildSchedule(source, plan, docs, input.rules, fisa ? { practical: !!fisa.practical } : undefined);
  files.set(`${names.rollout(n)}.docx`, await renderSchedule(ctx, schedule));
  const { writeXlsx } = await import("../xlsx-write");
  files.set(`${names.rollout(n)}.xlsx`, await writeXlsx([scheduleSheet(schedule)]));
  const external = ((await input.store.read("study-units")) as { externalAssessment?: string } | null)?.externalAssessment ?? "";
  files.set(`${names.alignment(n)}.docx`, await renderAlignment(ctx, docs, external));
  files.set(`${names.matrix(n)}.docx`, await renderMatrix(ctx, docs, { workbook: (w) => names.workbook(n, w), summative: (u, v) => names.summative(n, u, v), handbook: names.handbook(n) }));

  // Facilitation plans: one per lecture, written from the topics the schedule gives it.
  const lectures = schedule.rows.filter((r) => r.kind === "lecture" && r.studyUnit && r.lecture && r.topics?.length);
  log(`Facilitation plans: ${lectures.length}`);
  failures.push(
    ...(await pool(lectures, concurrency, async (row) => {
      const topicsOf = row.topics ?? [];
      const minutes = minutesOf(row.time);
      const workbook = row.handout[0] ?? null;
      const content = await askFor(
        input,
        `fp-${row.lecture}`,
        facilitationPlanSchema,
        facilitationPlanPrompt(source, plan, { number: row.lecture!, studyUnit: row.studyUnit!, minutes, topics: topicsOf, consolidation: !workbook, workbook: workbook ? `Workbook ${workbook.replace(/^SU\d+\s*WB/, "")}` : null }, handbookDigest(parts, topicsOf)),
        (c) => {
          const total = c.segments.reduce((a, s) => a + s.minutes, 0);
          return total === minutes ? [] : [`The segments add up to ${total} minutes; they must add up to exactly ${minutes}.`];
        },
      );
      style.push(...styleFindings(content, `Facilitation plan ${row.lecture}`));
      const next = schedule.rows.find((r) => r.date > row.date && (r.kind === "lecture" || r.kind === "summative" || r.kind === "revision" || r.kind === "mock_eisa" || r.kind === "fisa"));
      const info: LectureInfo = {
        number: row.lecture!,
        studyUnit: row.studyUnit!,
        date: row.date,
        time: row.time,
        nextDate: next?.date ?? null,
        modules: [...new Set(topicsOf.map((t) => t.split("-").slice(0, 2).join("-")))],
        topics: topicsOf,
        workbook: workbook ? `Workbook ${workbook.replace(/^SU\d+\s*WB/, "")}` : null,
      };
      files.set(`Study Unit ${row.studyUnit}/${names.facilitationPlan(n, row.studyUnit!, row.lecture!)}.docx`, await renderFacilitationPlan(ctx, info, content));
    })),
  );

  // Handouts: job aids drawn from the handbook, then a reading list nobody has to take on trust.
  const readingNotes: string[] = [];
  log(`Handouts for ${plan.studyUnits.length} study units`);
  failures.push(
    ...(await pool([...plan.studyUnits].sort((a, b) => a.number - b.number), concurrency, async (unit) => {
      const unitTopics = order.filter((m) => unit.primary.includes(m.code)).flatMap((m) => m.topics.map((t) => t.code));
      if (!unitTopics.length) return;
      const aids = await askFor(input, `ho-${unit.number}`, jobAidsSchema, jobAidsPrompt(source, plan, unit.number, unitTopics, handbookDigest(parts, unitTopics, 20000)));
      style.push(...styleFindings(aids, `Study Unit ${unit.number} handouts`));
      let number = 0;
      for (const aid of aids.handouts) {
        number += 1;
        files.set(`Study Unit ${unit.number}/${names.handout(n, unit.number, number)}.docx`, await renderJobAid(ctx, unit.number, number, aid));
      }
      const reading = await readingListFor(input, plan, unit.number, unitTopics);
      for (const d of reading.dropped) readingNotes.push(`Study Unit ${unit.number}: removed ${d}`);
      if (reading.kept.length) {
        number += 1;
        files.set(`Study Unit ${unit.number}/${names.handout(n, unit.number, number)}.docx`, await renderReadingList(ctx, unit.number, number, reading.kept));
      } else readingNotes.push(`Study Unit ${unit.number}: no source passed the check, so it has no reading list. Write it again with an instruction, or add one by hand.`);
    })),
  );

  // A skills programme's FISA: Part 1 written, Part 2 practical where its
  // document asks for one; Version 2 written knowing Version 1, for re-assessment.
  if (fisa) {
    log(`FISA: two versions, ${fisa.practical ? "written and practical" : "written"}`);
    failures.push(
      ...(await pool(["fisa-written", ...(fisa.practical ? ["fisa-practical"] : [])], 1, async (component) => {
        if (component === "fisa-written") {
          const v1 = await askFor(input, "fisa-v1-written", fisaWrittenSchema, fisaWrittenPrompt(source, plan, fisa, 1, []), (c) => fisaWrittenGaps(source, fisa, c));
          const v2 = await askFor(input, "fisa-v2-written", fisaWrittenSchema, fisaWrittenPrompt(source, plan, fisa, 2, fisaAvoid(v1)), (c) => fisaWrittenGaps(source, fisa, c));
          for (const [version, content] of [[1, v1], [2, v2]] as const) {
            style.push(...styleFindings(content, names.fisa(n, version, 1)));
            const out = await renderFisaWritten(ctx, version, fisa, content);
            files.set(`${names.fisa(n, version, 1)}.docx`, out.script);
            files.set(`${names.fisa(n, version, 1, true)}.docx`, out.guide);
          }
        } else {
          const v1 = await askFor(input, "fisa-v1-practical", fisaPracticalSchema, fisaPracticalPrompt(source, plan, fisa, 1, []), (c) => fisaPracticalGaps(source, c));
          const avoid = [v1.scenario.title, ...v1.tasks.map((t) => t.title)];
          const v2 = await askFor(input, "fisa-v2-practical", fisaPracticalSchema, fisaPracticalPrompt(source, plan, fisa, 2, avoid), (c) => fisaPracticalGaps(source, c));
          for (const [version, content] of [[1, v1], [2, v2]] as const) {
            style.push(...styleFindings(content, names.fisa(n, version, 2)));
            const out = await renderFisaPractical(ctx, version, fisa, content);
            files.set(`${names.fisa(n, version, 2)}.docx`, out.script);
            files.set(`${names.fisa(n, version, 2, true)}.docx`, out.guide);
          }
        }
        log(`  done: ${component}`);
      })),
    );
  }

  // The Mock EISA: one integrated paper across every study unit. Not for a
  // skills programme, which has no EISA.
  if (!skills) failures.push(
    ...(await pool(["mock-eisa"], 1, async () => {
      const mock = await askFor(input, "mock-eisa", summativeSchema, mockEisaPrompt(source, plan), (c) => {
        const total = c.sections.reduce((a, s) => a + s.questions.reduce((b, q) => b + q.marks, 0), 0);
        const problems = total === SUMMATIVE.marks ? [] : [`The marks total ${total}; they must total exactly ${SUMMATIVE.marks}.`];
        for (const s of c.sections) if ((s.type === "mcq" || s.type === "multi_select") && s.questions.some((q) => !q.options || q.options.length < 4)) problems.push(`Section "${s.title}": every multiple-choice question needs four or more options.`);
        return problems;
      });
      style.push(...styleFindings(mock, "Mock EISA"));
      const out = await renderSummative(ctx, 0, 1, mock, eisaRules(source));
      files.set(`${names.mockEisa(n)}.docx`, out.script);
      files.set(`${names.mockEisa(n, true)}.docx`, out.guide);
    })),
  );

  const gaps: string[] = [];
  const keys = [
    ...docs.workbooks.map((w) => `wb-${w.number}`),
    ...docs.summatives.flatMap((s) => [`sa-${s.studyUnit}-v1`, `sa-${s.studyUnit}-v2`]),
    ...topics.map((t) => `hb-${t.code}`),
    ...(fisa ? ["fisa-v1-written", "fisa-v2-written", ...(fisa.practical ? ["fisa-v1-practical", "fisa-v2-practical"] : [])] : []),
  ];
  for (const key of keys) {
    const found = (await input.store.read(`${key}.gaps`)) as string[] | null;
    if (found?.length) gaps.push(...found.map((g) => `${key}: ${g}`));
  }
  notes.push({ title: "Source documents", lines: [...source.notes, ...(fisa?.notes ?? [])] });
  notes.push({ title: "Coverage still to check", lines: gaps });
  notes.push({ title: "Documents not built", lines: failures });
  notes.push({ title: "Reading lists: sources removed by the check", lines: readingNotes });
  notes.push({ title: "House style to check by eye", lines: style });
  notes.push({
    title: "What was built",
    lines: [
      `${plan.studyUnits.length} study units; ${docs.workbooks.length} workbooks with assessor guides; ${docs.summatives.length} summative assessments in two versions with assessor guides; the handbook (${parts.size} of ${topics.length} parts); the roll-out schedule (Word and Excel); the study unit alignment; the learning programme matrix; ${fisa ? `the FISA in two versions (${fisa.practical ? "Part 1 written and Part 2 practical" : "written"}, ${fisa.written.passPercent}% to pass, ${fisa.written.minutes / 60} hours), with assessor guides` : "the Mock EISA with its assessor guide"}.`,
      "Work experience modules have no workbook: they are completed and signed off in the workplace.",
      "Word searches and crosswords are not used: workbooks are answered online.",
    ],
  });
  files.set(`${names.issues(n)}.docx`, await renderNotes(ctx, notes));
  return { plan, docs, files, notes };
}
