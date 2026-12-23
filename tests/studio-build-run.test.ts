/**
 * How the Studio works through a programme (the overhaul of 23 December
 * 2026): the learning design first, then what teaches, what practises and
 * what assesses; patience with a service that fails, a stop at a limit with
 * the time it ends, and gaps closed by small requests that never cost a
 * document already written. The AI is a stand-in; the build is the real one.
 */
import { describe, expect, it } from "vitest";
import { applyPaperFix, buildProgramme, expectedAnswers, measureGaps, mockGaps, readMissing, saidIn, StudioPausedError, type Ask, type BuildInput } from "@/lib/studio/build";
import type { ProgrammeSource, StudyUnitPlan, SummativeContent, WorkbookContent } from "@/lib/studio/model";
import { topicExcerpts } from "@/lib/studio/prompts";
import { holidayDates } from "@/lib/public-holidays";

const topic = (code: string, n: string) => ({
  code,
  title: `Topic ${n}`,
  weightPercent: 50,
  elements: [{ code: `KT${n}01`, kind: "topic_element", description: "Element" }],
  criteria: [{ code: `IAC${n}01`, description: "Explain it" }],
});
const SOURCE = {
  saqaId: "99999",
  title: "Example Officer",
  kind: "full",
  nqfLevel: 4,
  totalCredits: 4,
  curriculumCode: "999999000",
  notes: [],
  modules: [{ code: "KM-01", fullCode: "999999000-KM-01", component: "knowledge", title: "Basics", credits: 4, nqfLevel: 4, purpose: "", topics: [topic("KM-01-KT01", "01"), topic("KM-01-KT02", "02")] }],
  exitLevelOutcomes: [{ number: "1", description: "Do the work", criteria: ["The work is done"] }],
  text: { curriculum: "", qualification: "", assessment: "" },
} as unknown as ProgrammeSource;
const PLAN: StudyUnitPlan = { externalAssessment: "A written paper.", qualityPartner: "Example SETA", studyUnits: [{ number: 1, title: "The work", outcomes: ["1"], primary: ["KM-01"], supporting: [], external: "EISA: Written exam", rationale: "All of it" }] };
const RULES = {
  induction: "2027-01-13", inductionStart: "18:30", inductionEnd: "19:30", firstLecture: "2027-01-20", weekday: 3, perMonth: 3,
  lectureStart: "18:30", lectureEnd: "20:30", summativeEnd: "21:30", moderationDays: 21, eisaPreparation: 3, holidays: holidayDates("ZA", 2027, 2029),
};

const activity = (t: string, criteria: string[]) => ({
  title: `Activity on ${t}`, type: "short", topic: t, elements: [t.endsWith("1") ? "KT0101" : "KT0201"], criteria, instructions: "Answer.", items: [{ prompt: "Explain it.", answer: "So." }],
});
const workbook = (second: string[]): WorkbookContent =>
  ({ focus: "Basics", activities: [activity("KM-01-KT01", ["IAC0101"]), activity("KM-01-KT01", ["IAC0101"]), activity("KM-01-KT02", second)], rubric: [{ criterion: "c", description: "d", competent: "yes", notYetCompetent: "no" }] }) as WorkbookContent;
const q = (marks: number, criteria: string) => ({ prompt: "Discuss it.", marks, answer: "So.", markingGuide: "One each.", criteria: [criteria], bloom: "Understand" });
const paper = (criteria: string[], marks: number[]): SummativeContent =>
  ({ sections: criteria.map((c, i) => ({ title: `Section ${i + 1}`, type: "long", modules: ["KM-01"], instructions: "Answer.", questions: [q(marks[i], c)] })) }) as SummativeContent;

function run(answers: (key: string, count: number) => unknown, start: Record<string, unknown> = {}, more: Partial<BuildInput> = {}) {
  const kept = new Map<string, unknown>([["study-units", PLAN], ...Object.entries(start)]);
  const asked: string[] = [];
  const waits: number[] = [];
  const ask: Ask = async ({ task }) => {
    const key = task.replace("studio:", "");
    asked.push(key);
    const answer = answers(key, asked.filter((k) => k === key).length);
    if (answer instanceof Error) throw answer;
    return typeof answer === "string" ? answer : JSON.stringify(answer);
  };
  const input: BuildInput = {
    source: SOURCE,
    ask,
    store: { read: async (k) => kept.get(k) ?? null, write: async (k, v) => void kept.set(k, v), keys: async () => new Set(kept.keys()) },
    look: { providerName: "Example Provider", primary: "#0A2B65", accent: "#CB876E", soft: "#FBF3F2", headingFont: "Montserrat", bodyFont: "Open Sans" },
    naming: { provider: "EX", programme: "99999" },
    rules: RULES,
    year: 2027,
    concurrency: 1,
    wait: async (ms) => void waits.push(ms),
    fetch: async () => new Response("", { status: 404 }),
    ...more,
  } as BuildInput;
  return { kept, asked, waits, input, done: buildProgramme(input) };
}

describe("the order of work", () => {
  it("designs, teaches, practises, then assesses", async () => {
    const r = run(() => "not an answer");
    await r.done.catch(() => {});
    const first = [...new Set(r.asked.map((k) => k.replace(/-.*/, "")))];
    expect(first.slice(0, 4)).toEqual(["ld", "hb", "wb", "sa"]);
  });

  it("does not ask for a design where the unit is already written, and counts one where it is not", () => {
    const all = expectedAnswers(SOURCE, PLAN, RULES);
    expect(all).toContain("ld-1");
    expect(expectedAnswers(SOURCE, PLAN, RULES, new Set(all.filter((k) => k !== "ld-1")))).not.toContain("ld-1");
    // Only an assessment left: it is written from the handbook, not from a design.
    expect(expectedAnswers(SOURCE, PLAN, RULES, new Set(all.filter((k) => !/^(ld|sa)-/.test(k))))).not.toContain("ld-1");
    expect(expectedAnswers(SOURCE, PLAN, RULES, new Set(["ld-1"]))).toContain("ld-1");
  });
});

describe("when the AI does not answer", () => {
  it("pauses at a limit, at once, with the time it carries on", async () => {
    const r = run(() => new Error("You've hit your 5-hour limit · resets 3:40pm (UTC)"));
    const err = await r.done.catch((e: unknown) => e);
    expect(err).toBeInstanceOf(StudioPausedError);
    expect((err as StudioPausedError).resumeAt).toBeInstanceOf(Date);
    expect(r.asked).toHaveLength(1);
  });

  it("waits out a passing fault and asks the same again", async () => {
    const r = run((key, count) => (key === "ld-1" && count === 1 ? new Error("API Error: 529 overloaded") : "not an answer"));
    await r.done.catch(() => {});
    expect(r.waits).toEqual([15_000]);
    expect(r.asked.filter((k) => k === "ld-1")).toHaveLength(4);
  });

  it("stops after three pieces the service would not answer, and tries later", async () => {
    const r = run(() => new Error("API Error: 529 overloaded"));
    const err = await r.done.catch((e: unknown) => e);
    expect(err).toBeInstanceOf(StudioPausedError);
    expect((err as StudioPausedError).resumeAt).toBeInstanceOf(Date);
    expect(new Set(r.asked).size).toBe(3);
  });

  it("stops for the person when their token no longer works, with no clock set", async () => {
    const r = run(() => new Error("Your Claude token is no longer valid. Paste a new one in Settings."));
    const err = await r.done.catch((e: unknown) => e);
    expect(err).toBeInstanceOf(StudioPausedError);
    expect((err as StudioPausedError).resumeAt).toBeNull();
    expect(r.asked).toHaveLength(1);
  });
});

describe("gaps in what is written", () => {
  const only = (key: string, value: (count: number) => unknown) => (k: string, count: number) => (k === key ? value(count) : "not an answer");

  it("closes a workbook's missing criterion with one more activity", async () => {
    const r = run(only("wb-1-extra", () => ({ activities: [activity("KM-01-KT02", ["IAC0201"])] })), { "wb-1": workbook(["IAC0101"]) });
    await r.done.catch(() => {});
    expect(r.asked).not.toContain("wb-1");
    expect(r.asked.filter((k) => k === "wb-1-extra")).toHaveLength(1);
    expect(r.kept.get("wb-1.gaps")).toEqual([]);
    expect(measureGaps(SOURCE, PLAN, r.kept).get("wb-1")).toEqual([]);
  });

  it("tries twice, keeps the workbook and does not ask again", async () => {
    const start = { "wb-1": workbook(["IAC0101"]) };
    const first = run(() => "not an answer", start);
    await first.done.catch(() => {});
    const second = run(() => "not an answer", Object.fromEntries(first.kept));
    await second.done.catch(() => {});
    const third = run(() => "not an answer", Object.fromEntries(second.kept));
    await third.done.catch(() => {});
    expect(third.kept.get("wb-1.tried")).toEqual({ times: 2 });
    expect(third.asked).not.toContain("wb-1-extra");
    expect(third.kept.get("wb-1")).toEqual(start["wb-1"]);
  });

  it("corrects a paper question by question instead of writing it again", async () => {
    const start = { "sa-1-v1": paper(["KM-01 IAC0101", "KM-01 IAC0101", "KM-01 IAC0101"], [40, 30, 30]) };
    const r = run(only("sa-1-v1-fix", () => ({ replace: [{ section: 2, question: 1, with: q(30, "KM-01 IAC0201") }] })), start);
    await r.done.catch(() => {});
    expect(r.asked).not.toContain("sa-1-v1");
    expect(measureGaps(SOURCE, PLAN, r.kept).get("sa-1-v1")).toEqual([]);
    expect((r.kept.get("sa-1-v1") as SummativeContent).sections[0]).toEqual(start["sa-1-v1"].sections[0]);
  });

  it("applies corrections by the numbers the paper had", () => {
    const base = paper(["a", "b", "c"], [1, 2, 3]);
    const fixed = applyPaperFix(base, { replace: [], add: [{ section: 1, with: q(9, "z") as never }], remove: [{ section: 2, question: 1 }] });
    expect(fixed.sections.map((s) => s.questions.map((x) => x.marks))).toEqual([[1, 9], [3]]);
  });

  it("finds a study unit the Mock EISA leaves out", () => {
    expect(mockGaps(SOURCE, PLAN, paper(["PM-07 IAC0101", "ELO 2", "ELO 2"], [40, 30, 30])).join(" ")).toContain("Study Unit 1");
    expect(mockGaps(SOURCE, PLAN, paper(["KM-01 IAC0101", "ELO 1", "ELO 1"], [40, 30, 30]))).toEqual([]);
  });
});

describe("reading what the rules could not", () => {
  const curriculum = `KM-01-KT01: Topic 01\n${"Text of the first topic. ".repeat(15)}\nKM-01-KT02: Topic 02\nThe learner can compare two\nmethods of work. ${"More of the second topic. ".repeat(15)}`;
  const bare = { ...SOURCE, text: { ...SOURCE.text, curriculum }, modules: [{ ...SOURCE.modules[0], topics: [SOURCE.modules[0].topics[0], { ...SOURCE.modules[0].topics[1], criteria: [] }] }] } as ProgrammeSource;

  it("takes only what the document says, word for word", async () => {
    const r = run(() => ({ topics: [{ topic: "KM-01-KT02", elements: [], criteria: [{ code: "", description: "The learner can compare two methods of work" }, { code: "", description: "The learner invents something new entirely" }] }] }));
    await r.done.catch(() => {});
    const read = await readMissing({ ...r.input, source: bare });
    expect(read.source.modules[0].topics[1].criteria).toEqual([{ code: "IAC0201", description: "The learner can compare two methods of work" }]);
    expect(read.found).toHaveLength(1);
    expect(saidIn(curriculum, "compare two methods")).toBe(true);
  });

  it("gives each topic its own part of the curriculum, also the last", () => {
    const text = topicExcerpts(bare, bare.modules[0], ["KM-01-KT02"]);
    expect(text).toContain("compare two");
    expect(text).not.toContain("first topic");
  });
});
