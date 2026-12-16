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
import { buildSchedule, checkStudyUnits, documentPlan, moduleByCode, names, type DocumentPlan, type Naming, type ScheduleRules } from "./plan";
import { handbookFrontPrompt, handbookPartPrompt, studyUnitsPrompt, summativePrompt, systemPrompt, workbookPrompt, SUMMATIVE } from "./prompts";
import { renderAlignment, renderHandbook, renderMatrix, renderNotes, renderSchedule, renderSummative, renderWorkbook, scheduleSheet, type Context } from "./render";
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

export type Ask = (input: { task: string; system: string; prompt: string }) => Promise<string>;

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
  cohortName: string;
  year: number;
  concurrency?: number;
  /** Generate only these keys' content (for a single document again); all when omitted. */
  only?: (key: string) => boolean;
  /** The instructional designer's own instruction for a document, by key, when it is written again. */
  guidance?: Record<string, string>;
  /** Stop after the study units, for a person to approve them. */
  studyUnitsOnly?: boolean;
  log?: (line: string) => void;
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
    if (ok.success) return tidyDeep(ok.data);
  }
  const system = systemPrompt(input.source, input.look.providerName);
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
      text = await input.ask({ task: `studio:${key}`, system, prompt: ask });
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

  // Workbooks.
  log(`${docs.workbooks.length} workbooks`);
  failures.push(
    ...(await pool(docs.workbooks, concurrency, async (wb) => {
      const content = await askFor(input, `wb-${wb.number}`, workbookSchema, workbookPrompt(source, plan, wb), (c) => workbookGaps(source, wb.topics, c));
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
      const v1 = await askFor(input, `sa-${sa.studyUnit}-v1`, summativeSchema, summativePrompt(source, plan, sa.studyUnit, sa.modules, 1, []), (c) => summativeGaps(source, sa.modules, c));
      const avoid = v1.sections.flatMap((s) => [s.scenario ?? "", ...s.questions.map((q) => q.prompt)]).filter(Boolean);
      const v2 = await askFor(input, `sa-${sa.studyUnit}-v2`, summativeSchema, summativePrompt(source, plan, sa.studyUnit, sa.modules, 2, avoid), (c) => summativeGaps(source, sa.modules, c));
      for (const [version, content] of [[1, v1], [2, v2]] as const) {
        style.push(...styleFindings(content, names.summative(n, sa.studyUnit, version)));
        const out = await renderSummative(ctx, sa.studyUnit, version, content);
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
      const part = await askFor(input, `hb-${code}`, handbookPartSchema, handbookPartPrompt(source, module, code));
      parts.set(code, part);
      style.push(...styleFindings(part, `Handbook ${code}`));
    })),
  );
  // The introduction and conclusion: a failure here costs the handbook, not the build.
  failures.push(
    ...(await pool(["hb-front"], 1, async () => {
      const front: HandbookFront = await askFor(input, "hb-front", handbookFrontSchema, handbookFrontPrompt(source, plan));
      files.set(`${names.handbook(n)}.docx`, await renderHandbook(ctx, front, parts, order));
    })),
  );

  // What rules build without a model.
  const schedule = buildSchedule(source, plan, docs, input.rules);
  files.set(`${names.rollout(n)}.docx`, await renderSchedule(ctx, schedule, input.cohortName));
  const { writeXlsx } = await import("../xlsx-write");
  files.set(`${names.rollout(n)}.xlsx`, await writeXlsx([scheduleSheet(schedule)]));
  const external = ((await input.store.read("study-units")) as { externalAssessment?: string } | null)?.externalAssessment ?? "";
  files.set(`${names.alignment(n)}.docx`, await renderAlignment(ctx, docs, external));
  files.set(`${names.matrix(n)}.docx`, await renderMatrix(ctx, docs, { workbook: (w) => names.workbook(n, w), summative: (u, v) => names.summative(n, u, v), handbook: names.handbook(n) }));

  const gaps: string[] = [];
  const keys = [...docs.workbooks.map((w) => `wb-${w.number}`), ...docs.summatives.flatMap((s) => [`sa-${s.studyUnit}-v1`, `sa-${s.studyUnit}-v2`])];
  for (const key of keys) {
    const found = (await input.store.read(`${key}.gaps`)) as string[] | null;
    if (found?.length) gaps.push(...found.map((g) => `${key}: ${g}`));
  }
  notes.push({ title: "Source documents", lines: source.notes });
  notes.push({ title: "Coverage still to check", lines: gaps });
  notes.push({ title: "Documents not built", lines: failures });
  notes.push({ title: "House style to check by eye", lines: style });
  notes.push({
    title: "What was built",
    lines: [
      `${plan.studyUnits.length} study units; ${docs.workbooks.length} workbooks with assessor guides; ${docs.summatives.length} summative assessments in two versions with assessor guides; the handbook (${parts.size} of ${topics.length} parts); the roll-out schedule (Word and Excel); the study unit alignment; the learning programme matrix.`,
      "Work experience modules have no workbook: they are completed and signed off in the workplace.",
      "Word searches and crosswords are not used: workbooks are answered online.",
    ],
  });
  files.set(`${names.issues(n)}.docx`, await renderNotes(ctx, notes));
  return { plan, docs, files, notes };
}
