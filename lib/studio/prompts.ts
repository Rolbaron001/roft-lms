/* eslint-disable @next/next/no-assign-module-variable -- "module" here is a curriculum module in a local variable, never Node's module object. */
import { programmeId, programmeKind, type FisaWrittenContent, type HandbookPart, type ProgrammeSource, type SourceModule, type SourceTopic, type StudyUnitPlan } from "./model";
import { moduleByCode, topicByCode, type WorkbookPlan } from "./plan";
import type { FisaRules } from "./fisa";

/**
 * What each model is asked.
 *
 * These are the instructional designer's own prompts of December 2026 (her
 * "Learning Programme Design" note), made exact: the parts that a model reads
 * as a suggestion are stated as requirements, the details her finished Study
 * Unit 1 shows (the header table, the coverage map, the competency rubric) are
 * spelt out, and the curriculum is handed over as data rather than as an
 * attachment to "align to". Two corrections to her originals: the summative
 * prompt named another qualification (Office Supervisor) and a practical
 * module this one does not have; and word searches and crosswords are left
 * out, because the platform's workbooks are answered online.
 *
 * Every answer is JSON in a shape from ./model, so it can be checked before a
 * document is written, and the same prompt works for Claude and for Gemini.
 */

export function systemPrompt(source: ProgrammeSource, provider: string, brief?: string): string {
  return [
    ...briefBlock(brief),
    `You are an experienced South African occupational instructional designer and assessment developer. You write learning material for ${provider}, a skills development provider accredited by the QCTO, for the ${source.title}, a ${programmeKind(source)} (${programmeId(source)}, NQF Level ${source.nqfLevel ?? "as stated"}).`,
    "Write for adult learners at that NQF level: clear, practical, workplace-based and accurate.",
    "Language rules, which are absolute:",
    "- British English throughout: organise, programme, colour, behaviour, analyse, centre, enrol, enrolment, judgement, labelled, catalogue, licence (noun). Never American spellings or idioms.",
    "- Never use an em dash or an en dash as punctuation. Use a colon, a comma or a full stop.",
    "- Never begin a sentence with \"And\" or \"But\".",
    "- Never put a comma before \"and\": no serial comma in lists, and no comma before \"and\" joining two clauses. Reword or use a semicolon instead.",
    "Content rules:",
    "- South African context: South African law where law applies (for example POPIA, the Consumer Protection Act, ECTA, the Basic Conditions of Employment Act), Rand amounts written as R12 500, South African places and a diverse range of South African names.",
    "- Businesses and people in scenarios are fictional. Never name a real company, brand or person as a participant in a scenario.",
    "- Never describe or ask for pictures of people.",
    "- Use curriculum codes exactly as given to you (KM-01-KT01, KT0101, IAC0101, PA0101, AK0101). Never invent a code.",
    "- The curriculum contains typing errors (for example \"competotor\"). Spell correctly in your own text; keep codes unchanged.",
  ].join("\n");
}

/**
 * The instructional designer's brief for this programme (Roland, 19 December
 * 2026): how to approach it and the standards its handbook must draw on, as in
 * `Programme Development in Order of Priority.docx` ("Standards for
 * Handbook"). Every request of the build carries it.
 */
function briefBlock(brief?: string): string[] {
  const text = brief?.trim();
  if (!text) return [];
  return [
    "The instructional designer's brief for this programme follows. Follow it in everything you write: the study units, the handbook, the workbooks and the assessments. Where it names standards, Acts, codes of practice or books, draw on them and cite them correctly. The regulator's documents still decide codes, criteria, credits and marks.",
    "<brief>",
    text.slice(0, 6000),
    "</brief>",
    "",
  ];
}

function topicBlock(topic: SourceTopic): string {
  const lines = [`${topic.code}: ${topic.title}${topic.weightPercent ? ` (weight ${topic.weightPercent}%)` : ""}`];
  for (const e of topic.elements) lines.push(`  ${e.code} [${e.kind.replace(/_/g, " ")}]: ${e.description}`);
  for (const c of topic.criteria) lines.push(`  ${c.code} (internal assessment criterion): ${c.description}`);
  return lines.join("\n");
}

export function moduleBlock(module: SourceModule, topics?: string[]): string {
  const head = `${module.fullCode}: ${module.title} (${module.component} module, NQF Level ${module.nqfLevel ?? "?"}, ${module.credits ?? "?"} credits, about ${module.credits ? module.credits * 10 : "?"} notional hours)`;
  const chosen = topics ? module.topics.filter((t) => topics.includes(t.code)) : module.topics;
  return [head, ...chosen.map(topicBlock)].join("\n");
}

/** The curriculum's own words about a module: its purpose, scope and guidance, where the document has them. */
export function moduleExcerpt(source: ProgrammeSource, module: SourceModule, max = 14000): string {
  const text = source.text.curriculum;
  const firstTopic = module.topics[0]?.code;
  if (!firstTopic) return "";
  let start = -1;
  let from = 0;
  while (true) {
    const at = text.indexOf(firstTopic, from);
    if (at < 0) break;
    const ahead = text.slice(at, at + 5000);
    if (/IAC\s?\d|Internal assessment criteria|Applied Knowledge|Scope of Practical/i.test(ahead)) {
      start = at;
      break;
    }
    from = at + firstTopic.length;
  }
  if (start < 0) return "";
  const index = source.modules.indexOf(module);
  const nextModule = source.modules[index + 1];
  let end = text.length;
  if (nextModule?.topics[0]) {
    const at = text.indexOf(nextModule.topics[0].code, start + 200);
    if (at > 0) end = at;
  }
  return text.slice(Math.max(0, start - 1500), Math.min(end, start + max)).trim();
}

/* ------------------------------------------------------------------ */

export function studyUnitsPrompt(source: ProgrammeSource): string {
  const outcomes = source.exitLevelOutcomes
    .map((e) => `ELO ${e.number}: ${e.description}\n${e.criteria.map((c, i) => `  AC ${e.number}.${i + 1}: ${c}`).join("\n")}`)
    .join("\n");
  const modules = source.modules
    .map((m) => `${m.code}: ${m.title} (${m.component}, ${m.credits ?? "?"} credits). Topics: ${m.topics.map((t) => `${t.code} ${t.title}`).join("; ")}`)
    .join("\n");
  if (source.kind === "skills_programme") {
    /*
     * A skills programme has few outcomes (SP-220320 has one) and its document
     * requires "formal summative assessments ... at the end of each
     * module/topic". Curiosa's own SP-220320 and SP-260508 are taught in study
     * units of one or two modules each, every unit ending in its summative.
     */
    return [
      "Task: group the curriculum modules of this skills programme into study units.",
      "",
      "Exit level outcomes and associated assessment criteria (from the Skills Programme Document):",
      outcomes,
      "",
      "Curriculum modules:",
      modules,
      "",
      "The Skills Programme Document on assessment (extract):",
      source.text.assessment.slice(0, 9000),
      "",
      "Rules:",
      "- The document requires a formal summative assessment at the end of each module or topic, and each study unit ends in one summative assessment. So a study unit carries one module, or two closely related modules where their credits are small.",
      "- Knowledge modules come first. A practical module and the work experience module that applies it belong in the same study unit.",
      "- Every module (knowledge, practical and work experience) is the primary module of exactly one study unit, so all credits are counted once.",
      "- Each study unit names the exit level outcome(s) it serves; with one outcome, every unit names it.",
      "- Supporting links name a module (or one of its topics) that also serves the unit, with a short note.",
      "- \"externalAssessment\" says in two or three sentences how the document's final integrated supervised assessment (FISA) is run: its parts, duration and pass mark. \"external\" says how the FISA draws on this unit, for example \"FISA: written scenario\" or \"FISA: written and practical\".",
      "- \"qualityPartner\" is the quality partner the document names, or \"QCTO\" where it names none.",
      "- Titles are short and descriptive in sentence case.",
      "",
      'Answer with one JSON object: {"externalAssessment": string, "qualityPartner": string, "studyUnits": [{"number": 1, "title": string, "outcomes": ["1"], "primary": ["KM-01", ...], "supporting": [{"code": "KM-01-KT01", "note": string}], "external": string, "rationale": string}]}',
    ].join("\n");
  }
  return [
    "Task: align the curriculum modules to the exit level outcomes to decide the study units of this qualification.",
    "",
    "Exit level outcomes and associated assessment criteria (from the qualification document and the external assessment specification):",
    outcomes,
    "",
    "Curriculum modules:",
    modules,
    "",
    "External assessment specification (extract):",
    source.text.assessment.slice(0, 9000),
    "",
    "Rules:",
    "- One study unit per exit level outcome, in the order of the outcomes, unless the documents clearly require otherwise. Each study unit is anchored to its outcome.",
    "- Every module (knowledge, practical and work experience) is the primary module of exactly one study unit, so all credits are counted once.",
    "- A practical module and the work experience module that applies it belong in the same study unit.",
    "- Foundational knowledge modules come in the earliest study units that need them.",
    "- Supporting links name a module (or one of its topics) that also serves the unit, with a short note.",
    "- \"external\" says how the external assessment covers this unit, for example \"EISA: Written exam\" or \"EISA: Portfolio of Evidence and written exam\".",
    "- Titles are short and descriptive in sentence case, such as \"Business marketing skills, governance and campaign planning\".",
    "",
    'Answer with one JSON object: {"externalAssessment": string, "qualityPartner": string, "studyUnits": [{"number": 1, "title": string, "outcomes": ["1"], "primary": ["KM-01", ...], "supporting": [{"code": "KM-08-KT01", "note": string}], "external": string, "rationale": string}]}',
  ].join("\n");
}

/* ------------------------------------------------------------------ */

export function workbookPrompt(source: ProgrammeSource, plan: StudyUnitPlan, wb: WorkbookPlan): string {
  const module = moduleByCode(source, wb.module)!;
  const unit = plan.studyUnits.find((u) => u.number === wb.studyUnit)!;
  const practical = module.component === "practical";
  const types = practical
    ? "workplace tasks based on a realistic scenario (\"task\"), scenarios with short answers (\"short\"), scenarios with long answers (\"long\"), compare and contrast (\"compare\"), multiple choice for the applied knowledge (\"mcq\") and match the column (\"match\")"
    : "multiple choice (\"mcq\"), select two answers (\"multi_select\"), true or false with justification (\"true_false\"), match the column (\"match\"), compare and contrast (\"compare\"), scenarios with short answers (\"short\") and scenarios with long answers (\"long\")";
  return [
    `Task: write Formative Workbook ${wb.number} and its assessor guide content for Study Unit ${unit.number} (${unit.title}).`,
    `This workbook covers ${module.code}${wb.parts > 1 ? `, part ${wb.part} of ${wb.parts}` : ""}: these ${practical ? "practical skills" : "knowledge topics"} and nothing else:`,
    "",
    moduleBlock(module, wb.topics),
    "",
    "The curriculum's text for this module, for reference:",
    moduleExcerpt(source, module),
    "",
    "Requirements:",
    `- Use a varied selection of these activity types (not all of them): ${types}.`,
    "- Between 6 and 10 activities, grouped by topic in the order above. Each activity covers one topic (\"topic\" is its code) and names the element codes and criterion codes it covers.",
    "- Every element and every internal assessment criterion listed above is covered by at least one activity.",
    "- Formative: do NOT assign marks anywhere. Competence is judged Competent or Not Yet Competent against the criteria.",
    "- Multiple choice: 6 to 10 questions per activity, four options each, one correct, plausible distractors. Select two: five options, two correct; the answer names both letters.",
    "- True or false: 5 to 8 statements; the answer is \"True\" or \"False\" followed by the justification a learner should give.",
    "- Match the column: 5 to 8 items in column A (\"items\") and the same number of entries in \"columnB\", shuffled; each item's answer is the letter of its match.",
    "- Scenario activities: a realistic South African workplace scenario of 120 to 250 words in \"scenario\", then 3 to 6 questions. Long answers require analysis, evaluation and a recommendation.",
    practical
      ? "- Practical skill activities simulate the workplace: give the learner a brief, data or a template to complete, and say what they must produce. The model answer describes the acceptable product in full."
      : "- Questions move from recall to application to analysis within each topic.",
    "- Every item has a complete model answer in \"answer\" (for multiple choice, the letter only, e.g. \"B\"; for select two, e.g. \"A, D\"), and \"guidance\" saying what the assessor accepts.",
    "- Instructions speak to the learner directly (\"Read the scenario and answer the questions\").",
    "- The rubric has one row per internal assessment criterion listed above: what Competent looks like and what Not Yet Competent looks like, in observable terms.",
    "- Do not number activities or questions yourself; the document is numbered when it is written. Do not put letters in front of options.",
    "",
    'Answer with one JSON object: {"focus": string, "activities": [{"title": string, "type": "mcq"|"multi_select"|"true_false"|"match"|"compare"|"short"|"long"|"task", "topic": string, "elements": [string], "criteria": [string], "instructions": string, "scenario"?: string, "columnB"?: [string], "items": [{"prompt": string, "options"?: [string], "answer": string, "guidance"?: string}]}], "rubric": [{"criterion": "IAC0101", "description": string, "competent": string, "notYetCompetent": string}]}',
  ].join("\n");
}

const ACTIVITY_SHAPE =
  '{"title": string, "type": "mcq"|"multi_select"|"true_false"|"match"|"compare"|"short"|"long"|"task", "topic": string, "elements": [string], "criteria": [string], "instructions": string, "scenario"?: string, "columnB"?: [string], "items": [{"prompt": string, "options"?: [string], "answer": string, "guidance"?: string}]}';

/**
 * Activities for what a workbook still leaves uncovered after its retries.
 * Asking for the missing codes alone closes the gap; a third full rewrite on
 * 16 December 2026 still left Workbook 19 without three elements.
 */
export function workbookExtraPrompt(source: ProgrammeSource, plan: StudyUnitPlan, wb: WorkbookPlan, missing: string[]): string {
  const module = moduleByCode(source, wb.module)!;
  const unit = plan.studyUnits.find((u) => u.number === wb.studyUnit)!;
  return [
    `Task: add activities to Formative Workbook ${wb.number} for Study Unit ${unit.number} (${unit.title}), ${module.code}: ${module.title}. The workbook is written; it does not yet cover these:`,
    ...missing.map((m) => `- ${m}`),
    "",
    "Its topics, elements and internal assessment criteria:",
    moduleBlock(module, wb.topics),
    "",
    "Requirements:",
    "- One to three new activities that together cover every code listed above. Each names its topic code, the element codes and the criterion codes it covers.",
    "- The same rules as the rest of the workbook: no marks; a complete model answer in \"answer\" and what the assessor accepts in \"guidance\"; multiple choice has four options, one correct; scenarios are realistic South African workplaces.",
    "- A rubric row for each criterion listed above; otherwise an empty rubric.",
    "- Do not number activities or questions yourself.",
    "",
    `Answer with one JSON object: {"activities": [${ACTIVITY_SHAPE}], "rubric": [{"criterion": "IAC0101", "description": string, "competent": string, "notYetCompetent": string}]}`,
  ].join("\n");
}

/** Sections for the elements a handbook part does not yet teach. */
export function handbookExtraPrompt(source: ProgrammeSource, module: SourceModule, topicCode: string, missing: string[]): string {
  const topic = topicByCode(source, topicCode)!.topic;
  return [
    `Task: add to the part of the learner handbook for ${topic.code}: ${topic.title}, in ${module.code} ${module.title}. The part is written; it does not yet teach these elements, which the workbook practises:`,
    ...missing.map((m) => `- ${m}`),
    "",
    topicBlock(topic),
    "",
    "Requirements:",
    "- One section per missing element or per closely related group of them; each section names the element codes it covers.",
    "- Teach it so that a learner can answer a workbook activity on it from this section alone: paragraphs of three to six sentences, bullets for lists, a table or an example where it helps.",
    "- Do not number headings.",
    "",
    'Answer with one JSON object: {"sections": [{"heading": string, "elements": [string], "paragraphs": [string], "bullets": [string], "example"?: {"title": string, "text": string}, "table"?: {"header": [string], "rows": [[string]]}}]}',
  ].join("\n");
}

/* ------------------------------------------------------------------ */

export const SUMMATIVE = { minutes: 180, marks: 100, passPercent: 75 };

/**
 * A study unit's summative. A skills programme's are passed at the pass mark
 * its own document sets for the FISA (60% for SP-220320, as Curiosa's own
 * summatives for it are; 75% for SP-260508); a qualification's at the
 * provider's 75%.
 */
export function summativeRules(source: ProgrammeSource, fisa: FisaRules | null): typeof SUMMATIVE {
  return source.kind === "skills_programme" && fisa ? { ...SUMMATIVE, passPercent: fisa.written.passPercent } : SUMMATIVE;
}

export function summativePrompt(source: ProgrammeSource, plan: StudyUnitPlan, unitNumber: number, modules: string[], version: number, avoid: string[], rules: typeof SUMMATIVE = SUMMATIVE): string {
  const unit = plan.studyUnits.find((u) => u.number === unitNumber)!;
  const blocks = modules.map((c) => moduleBlock(moduleByCode(source, c)!)).join("\n\n");
  return [
    `Task: write Summative Assessment ${unitNumber}, Version ${version}, with its marking guide, for Study Unit ${unitNumber} (${unit.title}).`,
    version === 2
      ? "Version 2 is the alternative instrument used for re-assessment. It follows the same blueprint as Version 1 with entirely different scenarios, questions and correct answers."
      : "Version 1 is the instrument for the first attempt.",
    `It is a supervised written assessment of ${rules.minutes / 60} hours (${rules.minutes} minutes) for ${rules.marks} marks; the pass mark is ${rules.passPercent}%.`,
    "",
    "It assesses these modules, through their topics, elements and internal assessment criteria:",
    blocks,
    "",
    "Structure (sections in this order; marks must total exactly 100):",
    "1. Multiple choice (about 20 to 25 marks): 1-mark single-answer questions, 2-mark \"Select TWO answers\" questions (\"multi_select\") and 2 to 3 mark hybrid questions where the learner selects and justifies (\"short\" with options).",
    "2. True or false with rationale (about 10 to 15 marks): each statement 3 marks, 1 for the verdict and 2 for the rationale.",
    "3. Match the column (one item, 3 or 4 marks): realistic workplace situations in column A matched to the right responses in column B.",
    `4. Scenario-based short questions (about 25 to 30 marks): one or two realistic South African workplace scenarios from the occupation this ${programmeKind(source)} prepares for (${source.title}), with workplace policies, a brief or a table of figures; 2 to 6 mark questions that apply and analyse. Include two structured workplace templates of 5 marks each that the learner completes.`,
    "5. Scenario-based long questions (about 30 to 40 marks): an integrated case study from the same occupation with at least two evolving sub-scenarios (for example a problem that arises part-way through the work, or a dispute with a client, colleague or supplier) that test monitoring and corrective action; questions that evaluate and recommend. Questions of 5 marks or more include \"Your response must:\" followed by the points required.",
    "Within each section the questions move from lower to higher cognitive levels. Every internal assessment criterion of every module above is assessed by at least one question; each question names its Bloom's level and the criteria it assesses, written as \"KM-01 IAC0101\" (module, then criterion).",
    "Each question's answer gives the full model answer; \"markingGuide\" shows exactly how each mark is earned (one line per mark point, or a rubric with levels for open questions).",
    avoid.length ? `\nVersion 1 used these questions; do not reuse their scenarios, wording or answers:\n${avoid.map((a) => `- ${a.slice(0, 160)}`).join("\n")}` : "",
    "",
    "Do not number questions or letter options yourself. Section titles are plain, such as \"Multiple choice questions\".",
    'Answer with one JSON object: {"sections": [{"title": string, "type": "mcq"|"multi_select"|"true_false"|"match"|"short"|"long"|"task", "modules": ["KM-01"], "instructions": string, "scenario"?: string, "columnB"?: [string], "questions": [{"prompt": string, "marks": number, "options"?: [string], "answer": string, "markingGuide": string, "criteria": ["KM-01 IAC0101"], "bloom": string}]}]}',
  ].join("\n");
}

/* ------------------------------------------------------------------ */

/** Words for a handbook part: about 90 pages in all, shared by credits and topic weight. */
export function handbookWords(source: ProgrammeSource, module: SourceModule, topic: SourceTopic): number {
  const taught = source.modules.filter((m) => m.component !== "workplace");
  const credits = taught.reduce((a, m) => a + (m.credits ?? 1), 0) || 1;
  const total = 30000;
  const share = ((module.credits ?? 1) / credits) * total;
  const weight = topic.weightPercent ? topic.weightPercent / 100 : 1 / Math.max(1, module.topics.length);
  return Math.max(450, Math.min(2200, Math.round((share * weight) / 50) * 50));
}

export function handbookPartPrompt(source: ProgrammeSource, module: SourceModule, topicCode: string): string {
  const found = topicByCode(source, topicCode)!;
  const topic = found.topic;
  const practical = module.component === "practical";
  const words = handbookWords(source, module, topic);
  return [
    `Task: write the part of the learner handbook for ${topic.code}: ${topic.title}, in ${module.code} ${module.title}.`,
    "",
    topicBlock(topic),
    "",
    "The curriculum's text for this module, for reference:",
    moduleExcerpt(source, module, 9000),
    "",
    "Requirements:",
    `- About ${words} words in all.`,
    practical
      ? "- This is the application component: teach how the work is done in a South African workplace, through worked scenarios and examples, step by step, with the applied knowledge it rests on. Every practical activity and applied knowledge element above is covered."
      : "- This is the knowledge component: teach the theory clearly, with South African law as the basis wherever law applies, and examples that make it concrete. Every element above is covered.",
    "- One section per element or per closely related group of elements, in order; each section names the element codes it covers.",
    "- Paragraphs of three to six sentences. Use bullets for lists, a table where comparison helps (at most one table per section) and an example box where an example helps.",
    "- Key terms: the 4 to 10 terms a learner must know, defined in one sentence each.",
    "- A summary of three to five sentences.",
    "- Do not repeat the topic title as a heading, and do not number headings.",
    "",
    'Answer with one JSON object: {"introduction": string, "sections": [{"heading": string, "elements": [string], "paragraphs": [string], "bullets": [string], "example"?: {"title": string, "text": string}, "table"?: {"header": [string], "rows": [[string]]}}], "keyTerms": [{"term": string, "definition": string}], "summary": string}',
  ].join("\n");
}

/* ------------------------------------------------------------------ */

/** What the handbook says about some topics, briefly: so a plan or handout follows it rather than inventing its own. */
export function handbookDigest(parts: Map<string, HandbookPart>, topics: string[], max = 12000): string {
  const out: string[] = [];
  for (const code of topics) {
    const part = parts.get(code);
    if (!part) continue;
    out.push(`${code}: ${part.introduction}`);
    for (const s of part.sections) out.push(`  - ${s.heading}${s.elements.length ? ` (${s.elements.join(", ")})` : ""}: ${s.paragraphs[0] ?? ""}`);
    if (part.keyTerms.length) out.push(`  Key terms: ${part.keyTerms.map((k) => k.term).join("; ")}`);
  }
  const text = out.join("\n");
  return text.length > max ? `${text.slice(0, max)}\n(cut short)` : text;
}

export function facilitationPlanPrompt(
  source: ProgrammeSource,
  plan: StudyUnitPlan,
  lecture: { number: number; studyUnit: number; minutes: number; topics: string[]; consolidation: boolean; workbook: string | null },
  digest: string,
): string {
  const unit = plan.studyUnits.find((u) => u.number === lecture.studyUnit)!;
  const blocks = [...new Set(lecture.topics.map((t) => t.split("-").slice(0, 2).join("-")))]
    .map((code) => moduleByCode(source, code))
    .filter((m): m is SourceModule => !!m)
    .map((m) => moduleBlock(m, lecture.topics))
    .join("\n\n");
  return [
    `Task: write the lecture plan a facilitator teaches Lecture ${lecture.number} from: Study Unit ${unit.number} (${unit.title}), a live online class of ${lecture.minutes} minutes.`,
    lecture.consolidation
      ? `This lecture consolidates the whole study unit before Summative Assessment ${unit.number}: revisit the hardest ideas, apply them to one integrated workplace scenario and practise the kind of questions the summative asks. It teaches nothing new.`
      : `This lecture teaches the topics below. ${lecture.workbook ? `${lecture.workbook} is handed out at its end and practises exactly these topics.` : ""}`,
    "",
    "The curriculum's topics, elements and criteria:",
    blocks,
    "",
    "What the learner handbook says about them (the plan follows it; it does not contradict or replace it):",
    digest,
    "",
    "Requirements:",
    `- Segments whose minutes add up to exactly ${lecture.minutes}, in teaching order: a welcome and introduction (about 10 minutes), the teaching segments, then a wrap-up with questions (about 10 minutes).`,
    "- Each teaching segment names its topic code and gives the facilitator 3 to 7 points to teach, written as notes they speak from, with a South African workplace example where it helps.",
    "- Each teaching segment has one question for the class with its model answer, as a check of understanding.",
    "- An icebreaker of one or two sentences that relates to the occupation.",
    "- \"outcomes\" says in one or two sentences what learners will be able to do by the end.",
    "- \"wrapUp\" points learners to the handbook sections to read (by topic code) and the workbook to complete.",
    "- \"resources\" lists what the facilitator needs: the handbook sections, the workbook, the curriculum document; never a web link.",
    "",
    'Answer with one JSON object: {"title": "Lecture Plan: ...", "outcomes": string, "icebreaker": string, "segments": [{"heading": string, "minutes": number, "topic": string, "points": [string], "question"?: {"prompt": string, "answer": string}}], "wrapUp": string, "resources": [string]}',
  ].join("\n");
}

export function jobAidsPrompt(source: ProgrammeSource, plan: StudyUnitPlan, unitNumber: number, topics: string[], digest: string): string {
  const unit = plan.studyUnits.find((u) => u.number === unitNumber)!;
  return [
    `Task: write the job aids handed out in Study Unit ${unit.number} (${unit.title}): ${topics.length > 12 ? "four or five" : "three or four"} one- or two-page handouts a learner keeps beside them at work.`,
    "",
    "They are drawn from the learner handbook, summarised here; they repeat its content in a usable form and add nothing it does not say:",
    digest,
    "",
    "Requirements:",
    "- Each handout is one kind: a checklist, a template to fill in, a step-by-step procedure, a one-page summary of the legislation that applies, a worked example or a glossary.",
    `- Different kinds across the set, chosen for what someone in this occupation (${source.title}) actually does with these topics.`,
    "- Each names the topic codes it supports and says in one sentence what it is for.",
    "- Short: headings, bullets, checklists and at most one table each. No marks and no questions.",
    "",
    'Answer with one JSON object: {"handouts": [{"title": string, "kind": string, "topics": [string], "purpose": string, "blocks": [{"heading"?: string, "paragraphs": [string], "bullets": [string], "checklist": [string], "table"?: {"header": [string], "rows": [[string]]}}]}]}',
  ].join("\n");
}

export function readingListPrompt(source: ProgrammeSource, plan: StudyUnitPlan, unitNumber: number, topics: string[], rejected: string[]): string {
  const unit = plan.studyUnits.find((u) => u.number === unitNumber)!;
  return [
    `Task: propose the reading list for Study Unit ${unit.number} (${unit.title}) of the ${source.title}, for South African learners.`,
    `Topics: ${topics.join(", ")}.`,
    "",
    "Every entry will be checked automatically before anyone sees it. Each link is opened and the page must be about the entry. Each book is looked up in the Open Library catalogue by title and author. Anything that fails the check is removed. So:",
    "- Only sources you are certain exist, with their exact title. If you are not sure of a title, a link or an author, leave the entry out. Fewer real entries are better than more doubtful ones.",
    "- Legislation: the Act's exact short title and year, with a link to its page on www.gov.za, www.justice.gov.za, www.saflii.org or the regulator's own site (for example www.inforegulator.org.za).",
    "- Web: pages of established organisations (regulators, SETAs, the occupation's professional bodies, government departments) at their exact address. No blogs, no shortened links.",
    "- Books: widely used textbooks, South African editions where they exist (for example from Juta, Van Schaik or Oxford University Press Southern Africa), with the exact title and the first author's full name. No link needed for a book.",
    "- Between 6 and 10 entries; each names the topic codes it supports and says in one sentence why a learner should read it.",
    rejected.length ? `\nThese earlier proposals failed the check and must not be offered again:\n${rejected.map((r) => `- ${r}`).join("\n")}` : "",
    "",
    'Answer with one JSON object: {"items": [{"kind": "legislation"|"book"|"web"|"standard"|"article", "title": string, "author": string, "publisher": string, "year": string, "url": string, "topics": [string], "why": string}]}',
  ].join("\n");
}

export function mockEisaPrompt(source: ProgrammeSource, plan: StudyUnitPlan): string {
  const blocks = source.modules.filter((m) => m.component !== "workplace").map((m) => moduleBlock(m)).join("\n\n");
  return [
    `Task: write the Mock EISA for the ${source.title}, with its marking guide: a full rehearsal of the external integrated summative assessment, written under examination conditions after every study unit is complete.`,
    "",
    "What the assessment specification says about the external assessment (follow its format, duration, weighting and pass mark):",
    source.text.assessment.slice(0, 12000),
    "",
    "Exit level outcomes:",
    ...source.exitLevelOutcomes.map((o) => `- ELO ${o.number}: ${o.description}`),
    "",
    "Study units:",
    ...plan.studyUnits.map((u) => `- Study Unit ${u.number}: ${u.title} (${u.primary.join(", ")})`),
    "",
    "The modules:",
    blocks,
    "",
    "Requirements:",
    `- Integrated: it assesses across every exit level outcome, through realistic workplace scenarios, not module by module. Marks must total exactly ${SUMMATIVE.marks}.`,
    "- Sections in this order: multiple choice; true or false with rationale; scenario-based short questions; an integrated case study with long questions. Questions move from lower to higher cognitive levels.",
    "- Every question names its Bloom's level and the modules and criteria it draws on, written as \"KM-01 IAC0101\".",
    "- Each answer gives the full model answer; \"markingGuide\" shows exactly how each mark is earned.",
    "- Do not number questions or letter options yourself.",
    'Answer with one JSON object: {"sections": [{"title": string, "type": "mcq"|"multi_select"|"true_false"|"match"|"short"|"long"|"task", "modules": ["KM-01"], "instructions": string, "scenario"?: string, "columnB"?: [string], "questions": [{"prompt": string, "marks": number, "options"?: [string], "answer": string, "markingGuide": string, "criteria": ["KM-01 IAC0101"], "bloom": string}]}]}',
  ].join("\n");
}

export function handbookFrontPrompt(source: ProgrammeSource, plan: StudyUnitPlan): string {
  const skills = source.kind === "skills_programme";
  const kind = programmeKind(source);
  return [
    `Task: write the introduction, the "how to use this handbook" page and the conclusion of the learner handbook for the ${source.title}, a ${kind}.`,
    "Study units:",
    ...plan.studyUnits.map((u) => `- Study Unit ${u.number}: ${u.title} (modules ${u.primary.join(", ")})`),
    `${skills ? "Final integrated supervised assessment (FISA), from the Skills Programme Document" : "External assessment"}: ${source.text.assessment.slice(0, 2500)}`,
    "",
    `Requirements: the introduction (4 to 6 paragraphs) explains the occupation, the ${kind} and how it is structured and assessed; "how to use" (3 to 5 paragraphs) explains how the handbook relates to the workbooks, summative assessments and the workplace; the conclusion (3 to 4 paragraphs) looks ahead to ${skills ? "the final integrated supervised assessment (FISA) that the provider conducts once every summative assessment is passed" : "the external assessment"} and the learner's career.`,
    'Answer with one JSON object: {"introduction": [string], "howToUse": [string], "conclusion": [string]}',
  ].join("\n");
}

/* ------------------------------------------------------------------ */
/* The FISA                                                            */

function outcomesBlock(source: ProgrammeSource): string {
  return source.exitLevelOutcomes.map((e) => `ELO ${e.number}: ${e.description}\n${e.criteria.map((c, i) => `  AAC ${i + 1}: ${c}`).join("\n")}`).join("\n");
}

function modulesOutline(source: ProgrammeSource): string {
  return source.modules.map((m) => `${m.fullCode}: ${m.title} (${m.component}, ${m.credits ?? "?"} credits). ${m.topics.map((t) => `${t.code} ${t.title}`).join("; ")}`).join("\n");
}

/** What Version 2 must not repeat: Version 1's scenario and questions. */
export function fisaAvoid(v1: FisaWrittenContent): string[] {
  return [v1.scenario.title, ...v1.sections.flatMap((s) => s.questions.flatMap((q) => q.parts.map((p) => p.prompt)))];
}

const VERSION_TEXT = (version: number) =>
  version === 2
    ? "This is Version 2, the alternative instrument for re-assessment of candidates judged Not Yet Competent on Version 1. It follows the same blueprint with an entirely different scenario, questions and answers: the document forbids using a FISA instrument verbatim for re-assessment."
    : "This is Version 1, the instrument for the first sitting.";

/**
 * The written component, after Heidi's SDF example (Part 1, Knowledge): one
 * scenario for every section, a recommended time per section, questions with
 * parts, and under each part the criterion it tests in the document's words.
 */
export function fisaWrittenPrompt(source: ProgrammeSource, plan: StudyUnitPlan, rules: FisaRules, version: number, avoid: string[]): string {
  const w = rules.written;
  return [
    `Task: write Part 1, the written component of the Final Integrated Supervised Assessment (FISA), Version ${version}, with its assessor guide, for the ${source.title} (${programmeId(source)}).`,
    VERSION_TEXT(version),
    "",
    "What the Skills Programme Document says about the FISA. Follow it exactly: its format, the tasks it prescribes, its duration and its pass mark:",
    source.text.assessment.slice(0, 14000),
    "",
    "Exit level outcomes and associated assessment criteria:",
    outcomesBlock(source),
    "",
    "Study units (taught before the FISA):",
    ...plan.studyUnits.map((u) => `- Study Unit ${u.number}: ${u.title} (${u.primary.join(", ")})`),
    "",
    "Modules and topics:",
    modulesOutline(source),
    "",
    "Requirements:",
    `- A supervised written assessment of at most ${w.minutes / 60} hours (${w.minutes} minutes) for exactly ${w.marks} marks; ${w.passPercent}% is competent.`,
    "- Integrated: ONE realistic South African workplace scenario of 250 to 450 words, from the occupation this skills programme prepares for, used for every section. Its business and people are fictional; it states the facts, figures and problems the questions draw on.",
    "- Where the document prescribes what the candidate must produce (for example an assessment plan, an instrument, a marking guide and a developer's report), the paper is made of exactly those tasks, in the document's order, each a question with its parts.",
    "- Otherwise two to four sections, each with a recommended time in minutes (together within the time allowed), and questions numbered through the paper, each with two to five parts. Questions move from analysis to planning to evaluation; recall alone is not enough at this level.",
    "- Every exit level outcome and every associated assessment criterion is tested by at least one part. Each part names in \"criteria\" what it tests, written \"ELO 1 AAC 2\", and gives in \"basis\" the criterion in the document's own words, beginning \"Assessment Criterion: \" or \"Required Knowledge: \".",
    "- Do not reuse anything the summative assessments or workbooks would contain: the FISA may not contain any assessment used in continuous assessment.",
    "- \"compulsory\" is true only for a part where a wrong answer would affect the safety of the candidate or others, as the document defines compulsory sections; otherwise false.",
    "- Each part's \"answer\" is the full model answer. \"markPoints\" lists the points that earn its marks, one point per line with its marks; they add up to exactly the part's marks.",
    "- Do not number questions or parts yourself; the document is numbered when it is written.",
    avoid.length ? `\nVersion 1 used this scenario and these questions; do not reuse them, their wording or their answers:\n${avoid.map((a) => `- ${a.slice(0, 160)}`).join("\n")}` : "",
    "",
    'Answer with one JSON object: {"scenario": {"title": string, "paragraphs": [string]}, "sections": [{"title": string, "minutes": number, "questions": [{"title": string, "parts": [{"prompt": string, "marks": number, "basis": string, "criteria": ["ELO 1 AAC 2"], "compulsory": false, "answer": string, "markPoints": [{"point": string, "marks": number}]}]}]}]}',
  ].join("\n");
}

/**
 * The practical component, after Heidi's SDF example (Part 2) and the
 * SP-260508 document: a brief or job card, tasks with what the candidate
 * produces, given material to work on where a task needs it, the assessor's
 * probing questions by category, Competent or Not Yet Competent.
 */
export function fisaPracticalPrompt(source: ProgrammeSource, plan: StudyUnitPlan, rules: FisaRules, version: number, avoid: string[]): string {
  const minutes = rules.practical?.minutes ?? 180;
  return [
    `Task: write Part 2, the practical component of the Final Integrated Supervised Assessment (FISA), Version ${version}, with its assessor guide, for the ${source.title} (${programmeId(source)}).`,
    VERSION_TEXT(version),
    "",
    "What the Skills Programme Document says about the FISA. Follow its standards for the practical exactly:",
    source.text.assessment.slice(0, 14000),
    "",
    "Exit level outcomes and associated assessment criteria:",
    outcomesBlock(source),
    "",
    "Study units:",
    ...plan.studyUnits.map((u) => `- Study Unit ${u.number}: ${u.title} (${u.primary.join(", ")})`),
    "",
    "Modules and topics:",
    modulesOutline(source),
    "",
    "Requirements:",
    `- A supervised practical of ${minutes / 60} hours (${minutes} minutes), judged Competent or Not Yet Competent. No marks.`,
    "- A realistic South African workplace scenario from the occupation (fictional business and people) and a brief or job card telling the candidate what to show, do or produce and to what standard.",
    "- Two to five tasks. Together they cover everything the document says candidates must be able to do in the practical, and every exit level outcome; each names in \"criteria\" what it covers (\"ELO 1 AAC 2\"), lists its deliverables, and says in \"expected\" exactly what the assessor looks for (the model product, or the errors the candidate must find and the correction for each).",
    "- Where a task needs something to work on (for example a draft plan with deliberate errors to find and correct, or a sample portfolio of evidence to audit), put that material in \"appendix\", as paragraphs and at most one table, written so the planted errors are there to be found. \"expected\" names each one.",
    "- \"compulsory\" is true for a task the candidate must pass to be Competent overall: where doing it wrongly would affect the safety of the candidate or others, as the document defines compulsory sections. At least one task is compulsory only if the work genuinely involves safety; otherwise none.",
    "- \"competent\" and \"notYetCompetent\" describe in observable terms what each judgement looks like for the task.",
    "- Probing questions for the assessor to ask during or after the task: at least five, with at least one of each category: \"why\" (justification), \"what_if\" (consequence), \"when_result\" (process and outcome), \"how\" (problem-solving) and \"embedded\" (the knowledge behind the work). Each has a model answer.",
    avoid.length ? `\nVersion 1 used this scenario and these tasks; do not reuse them:\n${avoid.map((a) => `- ${a.slice(0, 160)}`).join("\n")}` : "",
    "",
    'Answer with one JSON object: {"title": string, "scenario": {"title": string, "paragraphs": [string]}, "brief": [string], "tasks": [{"title": string, "instructions": string, "deliverables": [string], "criteria": ["ELO 1 AAC 2"], "compulsory": false, "expected": string, "competent": string, "notYetCompetent": string}], "appendix"?: {"title": string, "paragraphs": [string], "table"?: {"header": [string], "rows": [[string]]}}, "questions": [{"category": "why"|"what_if"|"when_result"|"how"|"embedded", "question": string, "modelAnswer": string}]}',
  ].join("\n");
}
