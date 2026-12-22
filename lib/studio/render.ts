/* eslint-disable @next/next/no-assign-module-variable -- "module" here is a curriculum module in a local variable, never Node's module object. */
import { box, declaration, details, grid, h1, h2, h3, options, p, writeDocx, hex, type Block, type Cell, type Look, type Table } from "./ooxml";
import { programmeId, programmeKind, programmeLabel, type Activity, type CheckedReading, type FacilitationPlanContent, type HandbookFront, type HandbookPart, type JobAidsContent, type ProgrammeSource, type SourceModule, type StudyUnitPlan, type SummativeContent, type WorkbookContent } from "./model";
import { moduleByCode, topicByCode, type DocumentPlan, type Schedule, type WorkbookPlan } from "./plan";
import { SUMMATIVE } from "./prompts";

/**
 * The documents, written from checked content.
 *
 * Layout follows the instructional designer's finished Study Unit 1 (the
 * header table, the administration and declaration blocks, the coverage map,
 * activities headed by topic) in the provider's own colours and typefaces.
 * Headings, numbering, options and marks follow MANUAL-NOTES section 3, so
 * the platform captures each paper and links each question to its criteria
 * when the folder is uploaded.
 */

export type Context = {
  source: ProgrammeSource;
  plan: StudyUnitPlan;
  look: Look;
  qualityPartner: string;
  year: number;
};

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const days = (credits: number | null) => (credits ? `${(credits * 1.25).toFixed(2).replace(/\.?0+$/, "")} days` : "as stated in the curriculum");

/** The footer's copyright: the material's owner ("© 2027 Curiosa Foundation NPC", Heidi's example, 22 December 2026). */
export function footer(ctx: Context) {
  return `© ${ctx.year} ${owner(ctx)}`;
}

export function owner(ctx: Context) {
  return ctx.look.ownerName || ctx.look.providerName;
}

export { declaration, options };

export function qualificationLine(ctx: Context) {
  return ctx.source.kind === "skills_programme" ? `${ctx.source.title} (${ctx.source.saqaId})` : `${ctx.source.title} (SAQA ID: ${ctx.source.saqaId})`;
}

export function curriculumLine(ctx: Context) {
  return `${ctx.source.curriculumCode ?? "As stated"}  |  ${ctx.qualityPartner}`;
}

export function titleBlock(ctx: Context, title: string, subtitle: string, small?: string): Block[] {
  const out: Block[] = [
    p(ctx.source.title.toUpperCase(), { style: "Small", bold: true, colour: hex(ctx.look.accent), after: 2 }),
    { kind: "p", style: "Title", runs: [{ text: title }] },
    { kind: "p", style: "Subtitle", runs: [{ text: subtitle }] },
  ];
  if (small) out.push(p(small, { style: "Small" }));
  return out;
}

export function blankForm(labels: string[][], look: Look): Table {
  return {
    kind: "table",
    widths: [20, 30, 20, 30],
    rows: labels.map((pair) => ({
      cantSplit: true,
      cells: pair.flatMap((label) => [{ fill: hex(look.soft), blocks: [p(label, { bold: true, after: 0 })] }, { blocks: [p("", { after: 0 })] }]),
    })),
  };
}

export function writingSpace(lines = 3): Table {
  return { kind: "table", widths: [100], rows: [{ cells: [{ blocks: Array.from({ length: lines }, () => p("", { after: 6 })) }] }] };
}


function topicLabel(module: SourceModule): string {
  return module.component === "practical" ? "PRACTICAL SKILL" : "KNOWLEDGE TOPIC";
}

/* ------------------------------------------------------------------ */
/* Workbooks                                                           */

type Numbered = { activity: Activity; label: string };

function numberActivities(content: WorkbookContent, wb: WorkbookPlan): { topic: string; activities: Numbered[] }[] {
  const groups: { topic: string; activities: Numbered[] }[] = [];
  for (const code of wb.topics) {
    const acts = content.activities.filter((a) => a.topic === code);
    if (acts.length) groups.push({ topic: code, activities: [] });
    acts.forEach((a, i) => groups[groups.length - 1].activities.push({ activity: a, label: `${groups.length}.${i + 1}` }));
  }
  const strays = content.activities.filter((a) => !wb.topics.includes(a.topic));
  if (strays.length) {
    const g = groups.length ? groups[groups.length - 1] : (groups.push({ topic: wb.topics[0], activities: [] }), groups[0]);
    const base = g.activities.length;
    strays.forEach((a, i) => g.activities.push({ activity: a, label: `${groups.indexOf(g) + 1}.${base + i + 1}` }));
  }
  return groups;
}

const TYPE_NAMES: Record<Activity["type"], string> = {
  mcq: "Multiple Choice Questions",
  multi_select: "Select Two Answers",
  true_false: "True or False with Justification",
  match: "Match the Column",
  compare: "Compare and Contrast",
  short: "Scenario with Short Answers",
  long: "Scenario with Long Answers",
  task: "Workplace Task",
};

function workbookHeader(ctx: Context, wb: WorkbookPlan, module: SourceModule, content: WorkbookContent, guide: boolean): Block[] {
  const topics = module.topics.filter((t) => wb.topics.includes(t.code));
  const part = wb.parts > 1 ? ` (part ${wb.part} of ${wb.parts})` : "";
  return [
    ...titleBlock(
      ctx,
      guide ? `Assessor Guide: Formative Workbook ${wb.number}` : `Learner Formative Workbook ${wb.number}`,
      `${module.code}: ${module.title}${part}`,
      `Study Unit ${wb.studyUnit}: ${ctx.plan.studyUnits.find((u) => u.number === wb.studyUnit)?.title ?? ""}`,
    ),
    details(
      [
        [programmeLabel(ctx.source), qualificationLine(ctx)],
        ["Curriculum Code & Quality Partner", curriculumLine(ctx)],
        [module.component === "practical" ? "Practical Skill Module" : "Knowledge Module", `${module.fullCode}: ${module.title} (NQF Level ${module.nqfLevel ?? ""}, Credits: ${module.credits ?? ""})`],
        ["Module Focus & Contact Time", `${content.focus} (minimum ${days(module.credits)})`],
        [module.component === "practical" ? "Practical Skills Covered" : "Knowledge Topics Covered", topics.map((t) => `${t.code}: ${t.title}${t.weightPercent ? ` (${t.weightPercent}%)` : ""}`).join("\n")],
        ["Read First", `Learner Handbook, Study Unit ${wb.studyUnit}, ${module.code}: ${topics.length > 1 ? `${topics[0].code} to ${topics[topics.length - 1].code}` : (topics[0]?.code ?? "")}. Every activity here is answered from those sections.`],
        guide
          ? ["Assessment Approach", "Formative, competency-based. No marks are allocated; each learner is judged Competent (C) or Not Yet Competent (NYC) against each internal assessment criterion."]
          : ["Assessment Note", "Formative workbook: complete every activity. No marks are assigned; competence is judged against the internal assessment criteria."],
      ],
      ctx.look,
    ),
  ];
}

function coverageTable(ctx: Context, wb: WorkbookPlan, module: SourceModule, groups: ReturnType<typeof numberActivities>): Table {
  const rows = groups.map((g) => {
    const topic = module.topics.find((t) => t.code === g.topic);
    return [
      `${g.topic}\n${topic?.title ?? ""}${topic?.weightPercent ? `\n(Weight: ${topic.weightPercent}%)` : ""}`,
      (topic?.elements ?? []).map((e) => `• ${e.code}: ${e.description}`).join("\n"),
      (topic?.criteria ?? []).map((c) => `• ${c.code}: ${c.description}`).join("\n"),
      g.activities.map((a) => `• Activity ${a.label}: ${TYPE_NAMES[a.activity.type]}`).join("\n"),
    ];
  });
  return grid([22, 30, 28, 20], [module.component === "practical" ? "Practical Skill" : "Knowledge Topic", "Elements Covered", "Internal Assessment Criteria", "Workbook Activities"], rows, ctx.look);
}

function activityHeading(n: Numbered): string {
  const a = n.activity;
  return `Activity ${n.label}: ${TYPE_NAMES[a.type]}: ${a.title} (${a.topic})`;
}

function alignmentLine(a: Activity): Block {
  return p(`Curriculum alignment: ${[...a.elements, ...a.criteria].join(", ")}`, { style: "Small", italic: true });
}

function learnerItems(a: Activity, look: Look): Block[] {
  const out: Block[] = [];
  if (a.type === "match" && a.columnB?.length) {
    out.push(
      grid(
        [50, 50],
        ["Column A", "Column B"],
        Array.from({ length: Math.max(a.items.length, a.columnB.length) }, (_, i) => [a.items[i] ? `${i + 1}. ${a.items[i].prompt}` : "", a.columnB![i] ? `${LETTERS[i]}. ${a.columnB![i]}` : ""]),
        look,
      ),
    );
    a.items.forEach((item, i) => out.push(p(`${i + 1}. ${item.prompt}  Answer: ______`, { after: 2 })));
    return out;
  }
  a.items.forEach((item, i) => {
    const tf = a.type === "true_false";
    out.push(p(`${i + 1}. ${item.prompt}${tf ? " [True / False]" : ""}`, { keepNext: true, after: 3 }));
    if (item.options?.length) {
      // The question and its options on one page (Heidi, 21 December 2026: "Multiple-choice questions cannot span across page breaks").
      const opts = options(item.options);
      if (a.type === "multi_select") {
        opts[opts.length - 1] = { ...opts[opts.length - 1], keepNext: true, after: 1 };
        opts.push(p("Select TWO answers.", { style: "Small", italic: true, indent: 0.6 }));
      }
      out.push(...opts);
    }
    if (tf) out.push(p("Justification:", { italic: true, after: 2 }), writingSpace(2));
    else if (!item.options?.length) out.push(writingSpace(a.type === "long" || a.type === "task" || a.type === "compare" ? 6 : 3));
  });
  return out;
}

export async function renderWorkbook(ctx: Context, wb: WorkbookPlan, content: WorkbookContent): Promise<{ learner: Uint8Array; guide: Uint8Array }> {
  const module = moduleByCode(ctx.source, wb.module)!;
  const groups = numberActivities(content, wb);
  const header = `${programmeId(ctx.source)} | ${ctx.source.title}: Workbook ${wb.number} (${module.code})`;

  // The learner's workbook.
  const learner: Block[] = [
    ...workbookHeader(ctx, wb, module, content, false),
    h2("Learner and Assessment Administration Details"),
    blankForm([["Learner full name", "Learner contact details"], ["Training provider", "Facilitator / Assessor"], ["Date issued", "Date submitted"], ["Learner signature", "Assessor verification and date"]], ctx.look),
    h2("Learner Authenticity Declaration"),
    declaration(`I declare that all responses in this formative workbook are my own original work, completed in accordance with the assessment guidelines of ${programmeId(ctx.source)} (${module.code}).`, ctx.look),
    h2("Curriculum Coverage and Workbook Activity Map"),
    coverageTable(ctx, wb, module, groups),
  ];
  groups.forEach((g, gi) => {
    const topic = module.topics.find((t) => t.code === g.topic);
    learner.push(h1(`${topicLabel(module)} ${gi + 1}: ${g.topic} ${topic?.title ?? ""}`, true));
    g.activities.forEach((n, ai) => {
      // Every activity on a new page (Heidi, 21 December 2026); the first follows its topic's heading, which already starts one.
      learner.push({ ...h2(activityHeading(n)), pageBreakBefore: ai > 0 }, alignmentLine(n.activity), p(n.activity.instructions));
      if (n.activity.scenario) learner.push(box(n.activity.scenario.split(/\n+/), ctx.look));
      learner.push(...learnerItems(n.activity, ctx.look));
    });
  });
  learner.push(h2("Assessor Formative Feedback"), writingSpace(5));

  // The assessor guide.
  const guide: Block[] = [
    ...workbookHeader(ctx, wb, module, content, true),
    details([["Document Purpose", "Assessor and moderator marking guide: model answers, benchmark criteria, assessor guidance and a competency rubric aligned to the internal assessment criteria."]], ctx.look),
    h2("Assessor and Moderation Administration Record"),
    blankForm([["Learner full name", "Learner ID"], ["Training provider", "Assessor name and registration no."], ["Date assessed", "Outcome: C / NYC"], ["Assessor signature and date", "Internal moderator and date"]], ctx.look),
    h2("Assessor Guidelines"),
    box(
      [
        "1. Competency decision: the learner must show sound understanding and workplace application across every internal assessment criterion in this workbook to be judged Competent.",
        "2. Open answers: model answers are benchmarks. Accept accurate answers in the learner's own words and valid examples of their own where the principle is correctly shown.",
        "3. Not Yet Competent: record developmental feedback in the rubric, give the learner a targeted opportunity to improve and reassess those criteria.",
      ],
      ctx.look,
    ),
    h2("Curriculum Coverage"),
    coverageTable(ctx, wb, module, groups),
  ];
  groups.forEach((g, gi) => {
    const topic = module.topics.find((t) => t.code === g.topic);
    guide.push(h1(`${topicLabel(module)} ${gi + 1}: ${g.topic} ${topic?.title ?? ""}`, true));
    for (const n of g.activities) {
      const a = n.activity;
      guide.push(h2(activityHeading(n)), alignmentLine(a));
      if (a.scenario) guide.push(box(a.scenario.split(/\n+/), ctx.look));
      if (["mcq", "multi_select", "true_false", "match"].includes(a.type)) {
        guide.push(
          grid(
            [12, 22, 66],
            ["Question", "Correct answer", "Assessor guidance"],
            a.items.map((it, i) => [String(i + 1), a.type === "true_false" ? it.answer.split(/[.:;,]/)[0] : it.answer, `${a.type === "true_false" ? it.answer : ""}${it.guidance ? `${a.type === "true_false" ? "\n" : ""}${it.guidance}` : ""}`.trim()]),
            ctx.look,
          ),
        );
      } else {
        a.items.forEach((it, i) => {
          guide.push(h3(`Question ${i + 1}: ${it.prompt.length > 110 ? `${it.prompt.slice(0, 107).trim()}...` : it.prompt}`));
          guide.push(p("Model answer:", { bold: true, after: 2 }), ...it.answer.split(/\n+/).map((line) => p(line)));
          if (it.guidance) guide.push(p(`Assessor guidance: ${it.guidance}`, { italic: true }));
        });
      }
    }
  });
  guide.push(
    h1("Competency Rubric", true),
    grid(
      [14, 26, 25, 25, 10],
      ["Criterion", "Description", "Competent (C)", "Not Yet Competent (NYC)", "C / NYC"],
      content.rubric.map((r) => [r.criterion, r.description, r.competent, r.notYetCompetent, ""]),
      ctx.look,
    ),
    h2("Overall Outcome and Feedback"),
    blankForm([["Overall outcome", "Assessor signature"], ["Feedback given to learner", "Date"]], ctx.look),
  );

  const title = `Workbook ${wb.number}`;
  return {
    learner: await writeDocx({ look: ctx.look, title, headerText: header, footerText: footer(ctx), blocks: learner }),
    guide: await writeDocx({ look: ctx.look, title: `${title} Assessor Guide`, headerText: `${header}: Assessor Guide`, footerText: footer(ctx), blocks: guide }),
  };
}

/* ------------------------------------------------------------------ */
/* Summative assessments                                               */

function sectionMarks(s: SummativeContent["sections"][number]) {
  return s.questions.reduce((a, q) => a + q.marks, 0);
}

export async function renderSummative(
  ctx: Context,
  unit: number,
  version: number,
  content: SummativeContent,
  /** The Mock EISA: the same paper and guide, across every study unit. */
  mock?: { passPercent: number; minutes: number },
  /** A study unit's own pass mark and time where they are not the provider's usual (a skills programme's). */
  own?: { passPercent: number; minutes: number },
): Promise<{ script: Uint8Array; guide: Uint8Array }> {
  const su = ctx.plan.studyUnits.find((u) => u.number === unit);
  const rules = mock ?? own ?? SUMMATIVE;
  const label = mock ? "Mock EISA" : `Summative Assessment ${unit}`;
  const modules = [...new Set(content.sections.flatMap((s) => s.modules))].map((c) => moduleByCode(ctx.source, c)).filter((m): m is SourceModule => !!m);
  const total = content.sections.reduce((a, s) => a + sectionMarks(s), 0);
  const pass = Math.round((rules.passPercent / 100) * total);
  const header = `${programmeId(ctx.source)} | ${ctx.source.title}: ${label}${mock ? "" : `, Version ${version}`}`;
  const purpose = mock
    ? "A rehearsal of the external integrated summative assessment, under examination conditions, once every study unit is complete"
    : version === 1
      ? "First attempt"
      : "Alternative instrument for re-assessment of learners judged Not Yet Competent on the first attempt";
  const facts = (guide: boolean): Block[] => [
    ...titleBlock(ctx, `${guide ? "Assessor Guide: " : ""}${label}${mock ? "" : `: Version ${version}`}`, mock ? "All study units" : `Study Unit ${unit}: ${su?.title ?? ""}`),
    details(
      [
        [programmeLabel(ctx.source), qualificationLine(ctx)],
        ["Curriculum Code & Quality Partner", curriculumLine(ctx)],
        [mock ? "Purpose" : "Version & Purpose", mock ? purpose : `Version ${version}: ${purpose}`],
        ["Modules Assessed", modules.map((m) => `• ${m.fullCode}: ${m.title} (NQF Level ${m.nqfLevel ?? ""}, Credits: ${m.credits ?? ""})`).join("\n")],
        ["Duration", `${rules.minutes / 60} hours (${rules.minutes} minutes)`],
        ["Total Marks & Pass Mark", `${total} marks  |  Pass mark: ${rules.passPercent}% (${pass} / ${total})`],
        ["Structure", content.sections.map((s, i) => `Section ${LETTERS[i]}: ${s.title} (${sectionMarks(s)} marks)`).join("\n")],
      ],
      ctx.look,
    ),
  ];

  const script: Block[] = [
    ...facts(false),
    h2("Learner and Assessment Administration Details"),
    blankForm([["Learner full name", "Learner ID"], ["Learner contact details", "Training provider"], ["Facilitator / Assessor", "Assessor registration no."], ["Date", "Start and end time"], ["Attempt", "Learner signature"]], ctx.look),
    h2("Rules and Learner Declaration"),
    box(
      [
        `You have ${rules.minutes / 60} hours (${rules.minutes} minutes) to answer every question in all ${content.sections.length} sections (${total} marks). You need ${pass} marks (${rules.passPercent}%) to ${mock ? "pass" : "be judged competent"}.`,
        "Answer in the spaces provided. Apply South African workplace practice and law to each scenario. No notes, devices or other help may be used unless the invigilator says so.",
      ],
      ctx.look,
    ),
    declaration(`Declaration: I declare that all answers in this assessment are my own unaided work, completed under assessment conditions in accordance with the assessment guidelines of ${programmeId(ctx.source)}.`, ctx.look),
    h2("Mark Allocation"),
    grid(
      [30, 30, 15, 12, 13],
      ["Section", "Modules", "Questions", "Marks", "Learner score"],
      [...content.sections.map((s, i) => [`Section ${LETTERS[i]}: ${s.title}`, s.modules.join(", "), String(s.questions.length), String(sectionMarks(s)), ""]), ["Total", "", "", String(total), ""]],
      ctx.look,
    ),
  ];
  const guide: Block[] = [
    ...facts(true),
    h2("Assessor Instructions"),
    box(
      [
        "Mark against the model answers and mark points below. Award a mark for each correct point the learner makes, in their own words.",
        "For open questions use the rubric levels; record the marks awarded per question and the total on the script.",
        `A learner with ${pass} marks or more is Competent; below that, Not Yet Competent. Record developmental feedback for re-assessment.`,
      ],
      ctx.look,
    ),
    h2("Blueprint and Alignment Matrix"),
  ];
  const blueprint: string[][] = [];
  content.sections.forEach((s, i) => s.questions.forEach((q, j) => blueprint.push([`${LETTERS[i]}${j + 1}`, q.criteria.join(", "), q.bloom, String(q.marks)])));
  blueprint.push(["Total", "", "", String(total)]);
  guide.push(grid([12, 50, 22, 16], ["Question", "Module and criteria", "Bloom's level", "Marks"], blueprint, ctx.look));

  content.sections.forEach((s, i) => {
    const heading = `SECTION ${LETTERS[i]}: ${s.title.toUpperCase()} (${s.modules.join(", ")}) [${sectionMarks(s)} Marks]`;
    script.push(h1(heading, i === 0), p(s.instructions));
    guide.push(h1(heading, true));
    if (s.scenario) {
      script.push(box(s.scenario.split(/\n+/), ctx.look));
      guide.push(box(s.scenario.split(/\n+/), ctx.look));
    }
    if (s.type === "match" && s.columnB?.length) {
      script.push(grid([50, 50], ["Column A", "Column B"], Array.from({ length: Math.max(s.questions.length, s.columnB.length) }, (_, k) => [s.questions[k] ? `${k + 1}. ${s.questions[k].prompt}` : "", s.columnB![k] ? `${LETTERS[k]}. ${s.columnB![k]}` : ""]), ctx.look));
    }
    const keyed = ["mcq", "multi_select", "true_false", "match"].includes(s.type);
    s.questions.forEach((q, j) => {
      const n = j + 1;
      const tf = s.type === "true_false";
      const marks = `[${q.marks} Mark${q.marks === 1 ? "" : "s"}]`;
      script.push(p(`${n}. ${s.type === "match" ? `${q.prompt}  Answer: ______` : q.prompt}${tf ? " [True / False]" : ""} ${marks}`, { keepNext: !!q.options?.length || !keyed, after: 3 }));
      if (s.type !== "match") {
        if (q.options?.length) script.push(...options(q.options));
        if (tf) script.push(p("Rationale:", { italic: true, after: 2 }), writingSpace(2));
        else if (!q.options?.length) script.push(writingSpace(Math.min(10, 2 + q.marks)));
        else if (s.type === "short") script.push(p("Justification:", { italic: true, after: 2 }), writingSpace(2));
      }
    });
    if (keyed) {
      guide.push(grid([12, 18, 10, 60], ["Question", "Answer", "Marks", "Marking guide"], s.questions.map((q, j) => [String(j + 1), tfVerdict(s.type, q.answer), String(q.marks), `${s.type === "true_false" ? `${q.answer}\n` : ""}${q.markingGuide}`]), ctx.look));
    } else {
      s.questions.forEach((q, j) => {
        guide.push(h3(`Question ${j + 1} (${q.criteria.join(", ")}): ${q.prompt.length > 100 ? `${q.prompt.slice(0, 97).trim()}...` : q.prompt} [${q.marks} Marks]`));
        guide.push(p("Model answer:", { bold: true, after: 2 }), ...q.answer.split(/\n+/).map((l) => p(l)));
        guide.push(p("Mark allocation:", { bold: true, after: 2 }), ...q.markingGuide.split(/\n+/).map((l) => p(l)));
      });
    }
  });
  script.push(p("End of assessment.", { align: "center", bold: true }));

  return {
    script: await writeDocx({ look: ctx.look, title: mock ? label : `${label} Version ${version}`, headerText: header, footerText: footer(ctx), blocks: script }),
    guide: await writeDocx({ look: ctx.look, title: `${mock ? label : `${label} Version ${version}`} Assessor Guide`, headerText: `${header}: Assessor Guide`, footerText: footer(ctx), blocks: guide }),
  };
}

function tfVerdict(type: string, answer: string): string {
  if (type !== "true_false") return answer;
  const m = answer.match(/^\s*(True|False)/i);
  return m ? m[1][0].toUpperCase() + m[1].slice(1).toLowerCase() : answer;
}

/* ------------------------------------------------------------------ */
/* The handbook                                                        */

export async function renderHandbook(ctx: Context, front: HandbookFront, parts: Map<string, HandbookPart>, order: SourceModule[], docs: DocumentPlan): Promise<Uint8Array> {
  const look = ctx.look;
  const providerName = owner(ctx);
  const blocks: Block[] = [
    // The handbook's cover carries the crest itself, centred (the Learning Material style, 22 December 2026).
    { kind: "logo", widthCm: 6, seal: true },
    p("", { after: 60 }),
    { kind: "p", style: "Title", align: "center", runs: [{ text: ctx.source.title }] },
    { kind: "p", style: "Subtitle", align: "center", runs: [{ text: "Learner Handbook" }] },
    p(`${programmeId(ctx.source)}  |  NQF Level ${ctx.source.nqfLevel ?? ""}  |  ${ctx.source.totalCredits ?? ""} Credits`, { align: "center" }),
    p(`Curriculum ${ctx.source.curriculumCode ?? ""}`, { align: "center", style: "Small" }),
    p("", { after: 120 }),
    p(owner(ctx), { align: "center", bold: true, colour: hex(look.primary) }),
    p(String(ctx.year), { align: "center" }),
    { kind: "pageBreak" },
    h1("Copyright"),
    p(`© ${ctx.year} ${owner(ctx)}. All rights reserved.`),
    p(`This handbook was developed by ${providerName} for learners on the ${ctx.source.title}. No part of it may be reproduced, stored or transmitted in any form without the written permission of ${providerName}.`),
    p("The curriculum codes, topics and internal assessment criteria referred to are those of the curriculum registered with the Quality Council for Trades and Occupations. Legislation is summarised for learning purposes; consult the Acts themselves for their exact wording."),
    { kind: "pageBreak" },
    { kind: "toc", title: "Contents" },
    h1("Introduction"),
    ...front.introduction.map((t) => p(t)),
    h2("How to Use This Handbook"),
    ...front.howToUse.map((t) => p(t)),
    h2("Study Units"),
    grid([14, 46, 40], ["Study Unit", "Title", "Modules"], ctx.plan.studyUnits.map((u) => [`SU${u.number}`, u.title, u.primary.filter((c) => !c.startsWith("WM")).join(", ")]), look),
  ];

  /*
   * Set out in the order the programme is taught (Roland, 16 December 2026:
   * "The various learning material must be synchronised"): a study unit at a
   * time, and at the end of the topics a workbook practises, the instruction
   * to complete that workbook before reading on. A learner reads a part, does
   * its workbook and moves on, and every workbook says where its reading is.
   */
  const units = [...ctx.plan.studyUnits].sort((a, b) => a.number - b.number);
  const workbookAfter = new Map<string, WorkbookPlan>();
  for (const wb of docs.workbooks) if (wb.topics.length) workbookAfter.set(wb.topics[wb.topics.length - 1], wb);
  for (const unit of units) {
    const modules = order.filter((m) => unit.primary.includes(m.code));
    if (!modules.length) continue;
    const unitWorkbooks = docs.workbooks.filter((w) => w.studyUnit === unit.number);
    const workplace = unit.primary.filter((c) => c.startsWith("WM"));
    blocks.push(h1(`Study Unit ${unit.number}: ${unit.title}`, true));
    blocks.push(
      details(
        [
          ["Modules", modules.map((m) => `${m.code}: ${m.title}`).join("\n")],
          ["Workbooks", unitWorkbooks.length ? unitWorkbooks.map((w) => `Workbook ${w.number}: ${w.module}${w.parts > 1 ? ` (part ${w.part} of ${w.parts})` : ""}, after ${w.topics[w.topics.length - 1]}`).join("\n") : "None"],
          ["Summative assessment", `Summative Assessment ${unit.number}, once every workbook of this study unit is Competent`],
          ...(workplace.length ? [["In the workplace", `${workplace.join(", ")}: completed and signed off in the workplace`] as [string, string]] : []),
        ],
        look,
        [22, 78],
      ),
    );
    for (const module of modules) {
      blocks.push(h2(`${module.code}: ${module.title}`));
      blocks.push(
        details(
          [
            ["Module", `${module.fullCode} (NQF Level ${module.nqfLevel ?? ""}, ${module.credits ?? ""} credits)`],
            [module.component === "practical" ? "Practical skills" : "Topics", module.topics.map((t) => `${t.code}: ${t.title}${t.weightPercent ? ` (${t.weightPercent}%)` : ""}`).join("\n")],
          ],
          look,
          [22, 78],
        ),
      );
      for (const topic of module.topics) {
        const part = parts.get(topic.code);
        blocks.push(h3(`${topic.code}: ${topic.title}`));
        if (!part) {
          blocks.push(p("This part has not been written yet.", { italic: true }));
        } else {
          blocks.push(p(part.introduction));
          for (const s of part.sections) {
            blocks.push(p(s.heading, { bold: true, colour: hex(look.primary), keepNext: true }));
            for (const t of s.paragraphs) blocks.push(p(t, { align: "both" }));
            for (const b of s.bullets) blocks.push(p(`•  ${b}`, { indent: 0.5, after: 2 }));
            if (s.table) blocks.push(grid(s.table.header.map(() => 1), s.table.header, s.table.rows.map((r) => s.table!.header.map((_, i) => r[i] ?? "")), look));
            if (s.example) blocks.push(box([`**${s.example.title}**`, ...s.example.text.split(/\n+/)], look));
          }
          if (part.keyTerms.length) blocks.push(p("Key terms", { bold: true, colour: hex(look.primary), keepNext: true }), grid([28, 72], null, part.keyTerms.map((k) => [`**${k.term}**`, k.definition]), look));
          blocks.push(box([`**Summary.** ${part.summary}`], look));
        }
        const wb = workbookAfter.get(topic.code);
        if (wb) blocks.push(box([`**Now complete Workbook ${wb.number}.** It practises ${wb.topics.length > 1 ? `${wb.topics[0]} to ${wb.topics[wb.topics.length - 1]}` : wb.topics[0]}, which you have just read. Complete it before you read on.`], look));
      }
    }
    blocks.push(box([`**End of Study Unit ${unit.number}.** Once every workbook of this study unit is judged Competent, you write Summative Assessment ${unit.number}.`], look));
  }
  blocks.push(h1("Conclusion", true), ...front.conclusion.map((t) => p(t)));

  return writeDocx({ look, title: `${ctx.source.title} Handbook`, headerText: `${programmeId(ctx.source)} | ${ctx.source.title}: Learner Handbook`, footerText: footer(ctx), blocks });
}

/* ------------------------------------------------------------------ */
/* The study unit alignment, the matrix and the schedule               */

export async function renderAlignment(ctx: Context, docs: DocumentPlan, externalAssessment: string): Promise<Uint8Array> {
  const look = ctx.look;
  const s = ctx.source;
  const credits = (codes: string[]) => codes.reduce((a, c) => a + (moduleByCode(s, c)?.credits ?? 0), 0);
  const blocks: Block[] = [
    ...titleBlock(ctx, "Study Unit Alignment", "Curriculum modules aligned to the exit level outcomes"),
    details(
      [
        [s.kind === "skills_programme" ? "Skills Programme" : "Qualification", qualificationLine(ctx)],
        ["Curriculum Code", s.curriculumCode ?? ""],
        ["NQF Level & Credits", `NQF Level ${s.nqfLevel ?? ""}  |  ${s.totalCredits ?? ""} credits (${(s.totalCredits ?? 0) * 10} notional hours)`],
        ["Quality Partner", ctx.qualityPartner],
        [s.kind === "skills_programme" ? "Final Assessment (FISA)" : "External Assessment", externalAssessment],
        ["Structure", `${ctx.plan.studyUnits.length} study units ${s.kind === "skills_programme" ? "serving" : "anchored to"} the exit level outcomes`],
      ],
      look,
    ),
    h1("1. Method"),
    p(
      s.kind === "skills_programme"
        ? "The skills programme document requires a formal summative assessment at the end of each module, so each study unit carries one module or two closely related ones and ends in its summative. Every knowledge, practical skill and work experience module is assigned to one primary study unit, so that every credit is counted once. The final integrated supervised assessment (FISA) follows the last study unit and covers every exit level outcome."
        : `Each exit level outcome of the ${programmeKind(s)} anchors one study unit. Every knowledge, practical skill and work experience module is assigned to one primary study unit, so that every credit is counted once. Where a module also serves another study unit, the link is recorded as supporting.`,
    ),
    h1("2. Study Units"),
    grid(
      [12, 22, 28, 24, 14],
      ["Study Unit", "Title", "Primary modules (credits)", "Supporting links", "Credits and time"],
      ctx.plan.studyUnits.map((u) => [
        `SU${u.number}\n(ELO ${u.outcomes.join(", ")})`,
        u.title,
        u.primary.map((c) => `${c} ${moduleByCode(s, c)?.title ?? ""} (${moduleByCode(s, c)?.credits ?? "?"})`).join("\n"),
        u.supporting.map((x) => `${x.code}: ${x.note}`).join("\n"),
        `${credits(u.primary)} credits\n(${credits(u.primary) * 10} hours)\n${u.external}`,
      ]),
      look,
    ),
    h1("3. Module Traceability"),
    grid(
      [12, 40, 10, 14, 24],
      ["Code", "Module", "Credits", "Minimum days", "Primary study unit"],
      s.modules.map((m) => {
        const unit = ctx.plan.studyUnits.find((u) => u.primary.some((c) => moduleByCode(s, c)?.code === m.code));
        return [m.code, m.title, String(m.credits ?? ""), days(m.credits), unit ? `SU${unit.number}` : "Not assigned"];
      }),
      look,
    ),
    h1("4. Exit Level Outcomes"),
    ...s.exitLevelOutcomes.flatMap((e) => [p(`**ELO ${e.number}:** ${e.description}`), ...e.criteria.map((c, i) => p(`AC ${e.number}.${i + 1}: ${c}`, { indent: 0.5, after: 2 }))]),
    h1("5. Rationale"),
    ...ctx.plan.studyUnits.map((u) => p(`**SU${u.number}.** ${u.rationale}`)),
    h1("6. Workbooks and Summative Assessments"),
    grid(
      [14, 46, 40],
      ["Study Unit", "Workbooks", "Summative assessment"],
      ctx.plan.studyUnits.map((u) => [
        `SU${u.number}`,
        docs.workbooks.filter((w) => w.studyUnit === u.number).map((w) => `WB${w.number}: ${w.module}${w.parts > 1 ? ` part ${w.part}` : ""}`).join("\n"),
        `SA${u.number}, Versions 1 and 2`,
      ]),
      look,
    ),
  ];
  if (s.notes.length) blocks.push(h1("7. Notes on the Source Documents"), ...s.notes.map((n) => p(`•  ${n}`, { indent: 0.5 })));
  return writeDocx({ look, title: "Study Unit Alignment", headerText: `${programmeId(s)} | ${s.title}: Study Unit Alignment`, footerText: footer(ctx), landscape: true, blocks });
}

export async function renderMatrix(ctx: Context, docs: DocumentPlan, n: { workbook: (w: WorkbookPlan) => string; summative: (u: number, v: number) => string; handbook: string }): Promise<Uint8Array> {
  const look = ctx.look;
  const rows: string[][] = [];
  for (const u of ctx.plan.studyUnits) {
    for (const code of u.primary) {
      const m = moduleByCode(ctx.source, code);
      if (!m) continue;
      const books = docs.workbooks.filter((w) => w.module === m.code);
      rows.push([
        `SU${u.number}`,
        `${m.code}: ${m.title} (${m.credits ?? ""} cr)`,
        m.topics.map((t) => t.code).join(", "),
        m.component === "workplace" ? "Workplace (logbook and sign-off)" : `${n.handbook}: ${m.code}`,
        books.map((w) => n.workbook(w)).join("\n") || "None",
        m.component === "workplace" ? "Statement of Work Experience" : `${n.summative(u.number, 1)}\n${n.summative(u.number, 2)}`,
      ]);
    }
  }
  const blocks: Block[] = [
    ...titleBlock(ctx, "Learning Programme Matrix", "Resources per module and study unit"),
    p("For the instructional designer and practitioners. It shows, for every module, the study unit that carries it, the handbook part that teaches it, the workbooks that practise it and the summative assessments that assess it."),
    grid([9, 25, 20, 14, 16, 16], ["Study Unit", "Module", "Topics / skills", "Handbook", "Workbooks", "Summative"], rows, look),
    h2("Further resources"),
    p(
      ctx.source.kind === "skills_programme"
        ? "•  The Skills Programme Document and the curriculum document for this skills programme."
        : `•  The QCTO curriculum document, qualification document and external assessment specification for this ${programmeKind(ctx.source)}.`,
      { indent: 0.5 },
    ),
    p("•  The Acts and regulations named in the handbook, in their current published form.", { indent: 0.5 }),
  ];
  return writeDocx({ look, title: "Learning Programme Matrix", headerText: `${programmeId(ctx.source)} | ${ctx.source.title}: Learning Programme Matrix`, footerText: footer(ctx), landscape: true, blocks });
}

const fmt = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });

export async function renderSchedule(ctx: Context, schedule: Schedule): Promise<Uint8Array> {
  const look = ctx.look;
  const first = schedule.rows[0]?.date;
  const last = schedule.rows[schedule.rows.length - 1]?.date;
  const blocks: Block[] = [
    // A template for the programme, not a cohort's schedule (Roland, 19 December
    // 2026): it helps make cohorts later; their own schedules are made in the LMS.
    ...titleBlock(ctx, "Training Roll-Out Schedule: Template", `${ctx.source.title}, NQF Level ${ctx.source.nqfLevel ?? ""}, ${ctx.source.totalCredits ?? ""} credits`),
    box(
      [
        `**A template, not a cohort's schedule.** It sets out the order and spacing of the programme: induction, lectures, workbooks, summatives, moderation and the ${ctx.source.kind === "skills_programme" ? "FISA" : "external assessment"}. The dates (${first ? fmt(first) : ""} to ${last ? fmt(last) : ""}) are an example from a planned first lecture. Each cohort's own schedule, with its dates and people, is made in the LMS when the cohort is created.`,
      ],
      look,
    ),
    details(
      [
        [ctx.source.kind === "skills_programme" ? "Skills Programme" : "Qualification", `${qualificationLine(ctx)}, curriculum ${ctx.source.curriculumCode ?? ""}`],
        ["Lectures", `${schedule.lectures} lectures over ${schedule.months} months, with the induction`],
        ["Quality Council & Partner", `QCTO  |  ${ctx.qualityPartner}`],
        ["Notes", schedule.notes.join("\n")],
      ],
      look,
    ),
    {
      kind: "table",
      widths: [5, 5, 9, 9, 30, 13, 7, 7, 15],
      rows: [
        // One feedback column, for workbooks and summatives alike (meeting of 15 December 2026).
        { header: true, cells: ["Mth", "No.", "Date", "Time", "Lecture and curriculum alignment", "Workplace experience", "WB handout", "WB submission", "Assessment feedback"].map((h) => ({ fill: hex(look.primary), header: true, blocks: [p(h, { bold: true, colour: "FFFFFF", after: 0, size: 16 })] })) },
        ...schedule.rows.map((r) => {
          const fill = r.kind === "summative" || r.kind === "mock_eisa" || r.kind === "fisa" ? hex(look.soft) : r.kind === "moderation" ? "F3F4F6" : undefined;
          const cell = (t: string) => ({ fill, blocks: [p(t, { after: 0, size: 16 })] });
          return {
            cantSplit: true,
            cells: [
              cell(`Mth ${r.month}`),
              cell(r.lecture ? String(r.lecture) : ""),
              cell(fmt(r.date)),
              cell(r.time),
              cell(r.content),
              cell(r.workplace),
              cell(r.handout.join(", ")),
              cell(r.submission.join(", ")),
              cell(feedbackOf(r)),
            ],
          };
        }),
      ],
    },
  ];
  return writeDocx({ look, title: "Roll-Out Schedule", headerText: `${programmeId(ctx.source)} | ${ctx.source.title}: Roll-Out Schedule`, footerText: footer(ctx), landscape: true, blocks });
}

/** Workbook and summative feedback in one column, as the meeting of 15 December 2026 asked. */
function feedbackOf(r: Schedule["rows"][number]): string {
  return [r.workbookFeedback.length ? `Feedback on ${r.workbookFeedback.join(", ")}` : "", r.assessmentFeedback].filter(Boolean).join("; ");
}

/** The same schedule as the spreadsheet the platform reads into a cohort (MANUAL-NOTES 6a). */
export function scheduleSheet(schedule: Schedule): { name: string; rows: string[][]; widths: number[] } {
  const rows: string[][] = [["Mth", "Lecture #", "Dates", "Lectures", "Alignment With Curriculum Modules", "Workplace Experience", "WB Handout", "WB Submission", "Assessment Feedback", "Moderation"]];
  for (const r of schedule.rows) {
    if (r.kind === "moderation") continue;
    const content = r.kind === "induction" ? `Induction: ${r.content}` : r.content;
    rows.push([
      `Mth ${r.month}`,
      r.lecture ? String(r.lecture) : "",
      fmt(r.date),
      r.time,
      content,
      r.workplace,
      r.handout.join(", "),
      r.submission.join(", "),
      feedbackOf(r),
      r.kind === "summative" && r.studyUnit ? `SA${r.studyUnit} assessment ${fmt(r.date).slice(0, 6)} - ${fmt(r.date).slice(0, 6)}` : "",
    ]);
  }
  return { name: "Roll-Out Schedule", rows, widths: [7, 9, 13, 16, 60, 30, 14, 14, 44, 26] };
}

export async function renderNotes(ctx: Context, sections: { title: string; lines: string[] }[]): Promise<Uint8Array> {
  const blocks: Block[] = [...titleBlock(ctx, "Development Notes", "What was built, what was checked and what needs a person's eye")];
  for (const s of sections) {
    blocks.push(h1(s.title));
    if (!s.lines.length) blocks.push(p("Nothing to report."));
    for (const l of s.lines) blocks.push(p(`•  ${l}`, { indent: 0.5, after: 2 }));
  }
  return writeDocx({ look: ctx.look, title: "Development Notes", headerText: `${programmeId(ctx.source)} | Development Notes`, footerText: footer(ctx), blocks });
}

/* ------------------------------------------------------------------ */
/* Facilitation plans                                                  */

export type LectureInfo = {
  number: number;
  studyUnit: number;
  date: string;
  time: string;
  nextDate: string | null;
  modules: string[];
  topics: string[];
  workbook: string | null;
};

/**
 * On the provider's facilitation plan template (Heidi's "CF 118706 FP
 * Template"): its nine rows, then the lecture plan as the annexure, the way
 * Curiosa's own plans for cohort 28012026 are set out. Facilitator, delivery
 * mode, apologies and attendance are left for the session: they are the
 * cohort's, and QCTO monitoring asks to see them filled in.
 */
export async function renderFacilitationPlan(ctx: Context, lecture: LectureInfo, content: FacilitationPlanContent): Promise<Uint8Array> {
  const look = ctx.look;
  const unit = ctx.plan.studyUnits.find((u) => u.number === lecture.studyUnit);
  const label = (t: string): Cell => ({ fill: hex(look.soft), blocks: [p(t, { bold: true, after: 0 })] });
  const value = (t: string, span = 1): Cell => ({ span, blocks: (t || " ").split("\n").map((line) => p(line, { after: 0 })) });
  const span = lecture.topics.length > 1 ? `${lecture.topics[0]} to ${lecture.topics[lecture.topics.length - 1]}` : (lecture.topics[0] ?? "");
  const template: Table = {
    kind: "table",
    widths: [20, 34, 18, 28],
    rows: [
      { cantSplit: true, cells: [label("Programme"), value(ctx.source.title), label("Facilitator"), value("")] },
      { cantSplit: true, cells: [label("Training Date"), value(`${fmt(lecture.date)} (as scheduled)`), label("Delivery Mode"), value("")] },
      { cantSplit: true, cells: [label("KM / PM / WM"), value(lecture.modules.join(", ")), label("Invitation Time"), value(lecture.time)] },
      { cantSplit: true, cells: [label("Agenda"), value(`Study Unit ${lecture.studyUnit}: ${unit?.title ?? ""}\nLecture ${lecture.number}: ${span}`, 3)] },
      { cantSplit: true, cells: [label("Apologies"), value("", 3)] },
      { cantSplit: true, cells: [label("Learners in Attendance"), value("", 3)] },
      { cantSplit: true, cells: [label("Facilitator Resources"), value(content.resources.join("\n"), 3)] },
      { cantSplit: true, cells: [label("Next Lecture"), value(lecture.nextDate ? fmt(lecture.nextDate) : "To be confirmed", 3)] },
      {
        cantSplit: true,
        cells: [
          label("Proceedings"),
          value(["Recording, note taker and attendance tracker", ...content.segments.map((s, i) => `${i + 1}. ${s.heading} (${s.minutes} minutes)`), lecture.workbook ? `${lecture.workbook} handed out` : ""].filter(Boolean).join("\n"), 3),
        ],
      },
    ],
  };
  const blocks: Block[] = [
    { kind: "p", style: "Title", runs: [{ text: "Facilitation Plan" }] },
    template,
    { kind: "pageBreak" },
    h1("Annexure"),
    h2(content.title),
    p(`Course: ${ctx.source.title} (NQF Level ${ctx.source.nqfLevel ?? ""})`, { bold: true }),
    p(`Learning outcomes: ${content.outcomes}`),
    p(`Icebreaker: ${content.icebreaker}`),
  ];
  content.segments.forEach((s, i) => {
    blocks.push(h3(`${i + 1}. ${s.heading} (${s.minutes} minutes)`));
    if (s.topic) blocks.push(p(s.topic, { italic: true, style: "Small" }));
    for (const point of s.points) blocks.push(p(`•  ${point}`, { indent: 0.5, after: 2 }));
    if (s.question) blocks.push(box([`**Question:** ${s.question.prompt}`, `**Answer:** ${s.question.answer}`], look));
  });
  blocks.push(h3("Wrap-up"), p(content.wrapUp));
  return writeDocx({ look, title: `Facilitation Plan: Lecture ${lecture.number}`, headerText: `${programmeId(ctx.source)} | ${ctx.source.title}: Facilitation Plan, Lecture ${lecture.number}`, footerText: footer(ctx), blocks });
}

/* ------------------------------------------------------------------ */
/* Handouts                                                            */

export async function renderJobAid(ctx: Context, unit: number, number: number, aid: JobAidsContent["handouts"][number]): Promise<Uint8Array> {
  const look = ctx.look;
  const su = ctx.plan.studyUnits.find((u) => u.number === unit);
  const blocks: Block[] = [
    ...titleBlock(ctx, `Handout ${number}: ${aid.title}`, `Study Unit ${unit}: ${su?.title ?? ""}`),
    details([["Purpose", aid.purpose], ["Supports", aid.topics.join(", ")]], look, [22, 78]),
  ];
  for (const b of aid.blocks) {
    if (b.heading) blocks.push(h2(b.heading));
    for (const t of b.paragraphs) blocks.push(p(t));
    for (const t of b.bullets) blocks.push(p(`•  ${t}`, { indent: 0.5, after: 2 }));
    for (const t of b.checklist) blocks.push(p(`☐  ${t}`, { indent: 0.5, after: 4 }));
    if (b.table) blocks.push(grid(b.table.header.map(() => 1), b.table.header, b.table.rows.map((r) => b.table!.header.map((_, i) => r[i] ?? "")), look));
  }
  return writeDocx({ look, title: `Handout ${number}: ${aid.title}`, headerText: `${programmeId(ctx.source)} | ${ctx.source.title}: Study Unit ${unit}, Handout ${number}`, footerText: footer(ctx), blocks });
}

const READING_KIND_LABELS: Record<string, string> = { legislation: "Legislation", book: "Book", web: "Web page", standard: "Standard", article: "Article" };

export async function renderReadingList(ctx: Context, unit: number, number: number, items: CheckedReading[]): Promise<Uint8Array> {
  const look = ctx.look;
  const su = ctx.plan.studyUnits.find((u) => u.number === unit);
  const order = ["legislation", "standard", "book", "article", "web"];
  const sorted = [...items].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
  const blocks: Block[] = [
    ...titleBlock(ctx, `Handout ${number}: Reading List`, `Study Unit ${unit}: ${su?.title ?? ""}`),
    p("Further reading for this study unit. It adds to the handbook; nothing in the summative assessment depends on it."),
    grid(
      [40, 12, 34, 14],
      ["Source", "Type", "Why read it", "Topics"],
      sorted.map((r) => [
        [`**${r.title}**`, [r.author, r.publisher, r.year].filter(Boolean).join(", "), r.url].filter(Boolean).join("\n"),
        READING_KIND_LABELS[r.kind] ?? r.kind,
        r.why,
        r.topics.join(", "),
      ]),
      look,
    ),
    p(`Every entry was checked when this list was written. Each link was opened and matched to its title; each book was found in the Open Library catalogue. Links move; if one no longer opens, tell your facilitator.`, { italic: true, style: "Small" }),
  ];
  return writeDocx({ look, title: `Reading List: Study Unit ${unit}`, headerText: `${programmeId(ctx.source)} | ${ctx.source.title}: Study Unit ${unit}, Reading List`, footerText: footer(ctx), blocks });
}

export { topicByCode };
