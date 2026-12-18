import { box, details, grid, h1, h2, p, writeDocx, type Block } from "./ooxml";
import { PROBING_CATEGORIES, PROBING_LABELS, type FisaPracticalContent, type FisaWrittenContent } from "./model";
import type { FisaRules } from "./fisa";
import { curriculumLine, footer, titleBlock, writingSpace, type Context } from "./render";

/**
 * A skills programme's FISA, written from checked content.
 *
 * The order is Heidi's (her SDF examples, `Programme Development - Studio/FISA
 * Example/`, December 2026): the programme's facts, the candidate's details
 * ending in Competent / Not Yet Competent, a score grid per question with an
 * assessor's and a moderator's column, the general FISA rules and the
 * candidate's declaration, then the paper: one scenario for every section,
 * each part naming the criterion it tests. The assessor guide's table is
 * hers too: question, answer, mark allocation, criteria met. The look is the
 * provider's (Curious Clara for Curiosa), not the examples' own.
 */

const duration = (minutes: number) => (minutes === 60 ? "1 hour" : minutes % 60 === 0 ? `${minutes / 60} hours` : `${minutes} minutes`);
const marksText = (n: number) => `${n} Mark${n === 1 ? "" : "s"}`;

/** Heidi's general FISA rules, with the time and the document's rule on online sittings. */
function rules(minutes: number, practical: boolean): string[] {
  return [
    `You have a total of ${duration(minutes)} to complete ${practical ? "every task" : "all sections"} of the assessment. Allocate your time wisely.`,
    practical ? "Candidates may only use the material and templates supplied with the brief." : "Candidates may only use the FISA answer sheets supplied.",
    "Candidates must use a black pen, or a black font online, for their answers.",
    "Candidates must make sure that their full name and ID number appear on the cover page.",
    practical ? "This is a supervised assessment: no notes or other help may be used unless the brief provides them." : "This is a closed-book assessment.",
    "All FISA answer sheets must be handed back to the invigilator intact.",
    "FISA answer sheets may not be removed from the assessment room.",
    "Candidates may use a calculator if needed.",
    "Unless the FISA is written online on a computer provided, no communication device may be used: smart watches, cell phones, tablets, headphones and laptops are prohibited.",
    "All cell phones are switched off for the duration of the FISA.",
    "A FISA written online is recorded throughout.",
    "The invigilator will not explain the questions.",
    "Candidates may not converse in any way with other candidates.",
    "Candidates may not leave the venue within the first hour or in the last 10 minutes of the time allowed.",
    "A candidate who is disruptive or unruly will be asked by the invigilator to leave the assessment centre.",
    "Observe all safety rules during the assessment.",
    "Read every question carefully and take the relevant facts into account in each answer.",
  ];
}

function facts(ctx: Context, version: number, part: 1 | 2, guide: boolean, time: number, total: string, pass: string): Block[] {
  const s = ctx.source;
  return [
    ...titleBlock(ctx, `${guide ? "Assessor Guide: " : ""}Final Integrated Supervised Assessment (FISA)`, `Version ${version}, Part ${part}: ${part === 1 ? "Written" : "Practical"}`),
    details(
      [
        ["Skills Programme Title", s.title],
        ["Skills Programme ID", s.saqaId],
        ["NQF Level & Credits", `NQF Level ${s.nqfLevel ?? ""}  |  ${s.totalCredits ?? ""} credits`],
        ["Curriculum Code & Quality Partner", curriculumLine(ctx)],
        ["Version & Purpose", version === 1 ? "Version 1: the first sitting" : "Version 2: the alternative instrument for re-assessment of candidates judged Not Yet Competent on Version 1"],
        ["Time Allocation", duration(time)],
        ["Total Marks", total],
        ["Competency / Pass Mark", pass],
      ],
      ctx.look,
    ),
  ];
}

function candidateDetails(ctx: Context): Block[] {
  return [
    h2("Candidate Details"),
    details(
      ["Learner Name and Surname", "ID Number", "Cell Phone Number", "E-mail Address", "Assessor Details", "Date of FISA", "Competent / Not Yet Competent"].map((l) => [l, ""] as [string, string]),
      ctx.look,
      [35, 65],
    ),
  ];
}

function rulesAndDeclaration(ctx: Context, minutes: number, practical: boolean): Block[] {
  return [
    h2("General FISA Rules"),
    ...rules(minutes, practical).map((r, i) => p(`${i + 1}. ${r}`, { indent: 0.5, after: 2 })),
    box(
      [
        "I confirm that I have read the FISA rules above and that I understand and accept them.",
        "Signature of candidate: ______________________________     Date: ______________",
      ],
      ctx.look,
    ),
    p("Good luck.", { align: "center", bold: true }),
  ];
}

function outcomes(ctx: Context): Block[] {
  return ctx.source.exitLevelOutcomes.map((e) => p(`**Exit Level Outcome (ELO) ${e.number}:** ${e.description}`));
}

function scenario(ctx: Context, s: { title: string; paragraphs: string[] }, label: string): Block[] {
  return [h2(`The Scenario: ${s.title} (${label})`), box(s.paragraphs, ctx.look)];
}

/* ------------------------------------------------------------------ */
/* Part 1: written                                                     */

type NumberedPart = FisaWrittenContent["sections"][number]["questions"][number]["parts"][number] & { number: string };

/** Questions numbered through the paper, parts within them: 1.1, 1.2, 2.1. */
export function numberFisa(content: FisaWrittenContent): { section: FisaWrittenContent["sections"][number]; questions: { number: number; title: string; parts: NumberedPart[] }[] }[] {
  let q = 0;
  return content.sections.map((section) => ({
    section,
    questions: section.questions.map((question) => {
      q += 1;
      const n = q;
      return { number: n, title: question.title, parts: question.parts.map((part, k) => ({ ...part, number: `${n}.${k + 1}` })) };
    }),
  }));
}

export function fisaWrittenTotal(content: FisaWrittenContent): number {
  return content.sections.reduce((a, s) => a + s.questions.reduce((b, q) => b + q.parts.reduce((c, part) => c + part.marks, 0), 0), 0);
}

const sectionTotal = (s: FisaWrittenContent["sections"][number]) => s.questions.reduce((a, q) => a + q.parts.reduce((b, part) => b + part.marks, 0), 0);
const questionTotal = (q: { parts: { marks: number }[] }) => q.parts.reduce((a, part) => a + part.marks, 0);

/** The score grid of Heidi's cover: every part, the assessor's and the moderator's score, in two halves. */
function scoreGrid(ctx: Context, parts: NumberedPart[]): Block {
  const half = Math.ceil(parts.length / 2);
  const rows: string[][] = [];
  for (let i = 0; i < half; i += 1) {
    const a = parts[i];
    const b = parts[i + half];
    rows.push([a.number, String(a.marks), "", "", b?.number ?? "", b ? String(b.marks) : "", "", ""]);
  }
  rows.push(["Total", "", "", "", "", "", "", ""]);
  return grid([9, 9, 16, 16, 9, 9, 16, 16], ["Q", "Marks", "Assessor Score", "Moderator Score", "Q", "Marks", "Assessor Score", "Moderator Score"], rows, ctx.look);
}

export async function renderFisaWritten(ctx: Context, version: number, rulesFor: FisaRules, content: FisaWrittenContent): Promise<{ script: Uint8Array; guide: Uint8Array }> {
  const w = rulesFor.written;
  const total = fisaWrittenTotal(content);
  const pass = Math.ceil((w.passPercent / 100) * total);
  const numbered = numberFisa(content);
  const parts = numbered.flatMap((s) => s.questions.flatMap((q) => q.parts));
  const compulsory = parts.filter((x) => x.compulsory);
  const header = `${ctx.source.saqaId} | ${ctx.source.title}: FISA Version ${version}, Part 1 (Written)`;
  const cover = (guide: boolean) => facts(ctx, version, 1, guide, w.minutes, `${total} marks`, `${w.passPercent}% (${pass} / ${total})${compulsory.length ? "; every compulsory part (*) answered correctly" : ""}`);

  const script: Block[] = [
    ...cover(false),
    ...candidateDetails(ctx),
    h2("For Assessor / Moderator Use"),
    scoreGrid(ctx, parts),
    ...rulesAndDeclaration(ctx, w.minutes, false),
    h1(`Final Integrated Supervised Assessment (FISA): Part 1`, true),
    ...outcomes(ctx),
    ...scenario(ctx, content.scenario, "used for all sections"),
  ];
  for (const { section, questions } of numbered) {
    script.push(h1(`${section.title} (${marksText(sectionTotal(section))})`), p(`Recommended time: ${section.minutes} minutes`, { italic: true }));
    for (const q of questions) {
      script.push(h2(`Question ${q.number}: ${q.title} (${marksText(questionTotal(q))})`));
      for (const part of q.parts) {
        script.push(p(`${part.number} ${part.prompt} (${marksText(part.marks)})${part.compulsory ? " *" : ""}`, { keepNext: true, after: 2 }));
        script.push(p(part.basis, { style: "Small", italic: true, keepNext: true }));
        script.push(writingSpace(Math.min(10, 2 + part.marks)));
      }
    }
  }
  if (compulsory.length) script.push(box([`Parts marked * are compulsory (${compulsory.map((x) => x.number).join(", ")}): a candidate is competent only if each of them is answered correctly.`], ctx.look));
  script.push(p("End of Part 1.", { align: "center", bold: true }));

  const guide: Block[] = [
    ...cover(true),
    h2("Assessor Instructions"),
    box(
      [
        "Mark against the model answers and mark points below. Award a mark for each correct point the candidate makes, in their own words; accept other valid points of equal weight.",
        "Record the marks for every part in the score grid on the script; the internal moderator records theirs beside them.",
        `A candidate with ${pass} marks or more (${w.passPercent}%) is Competent${compulsory.length ? `, provided every compulsory part (${compulsory.map((x) => x.number).join(", ")}) is answered correctly` : ""}; otherwise Not Yet Competent. Record developmental feedback; a re-assessment uses Version ${version === 1 ? 2 : 1}.`,
        "The FISA is internally moderated before results are released. The results are submitted to the QCTO as the skills programme document requires.",
      ],
      ctx.look,
    ),
    h2("Blueprint"),
    grid([12, 64, 24], ["Question", "Criteria tested", "Marks"], [...parts.map((x) => [`${x.number}${x.compulsory ? " *" : ""}`, x.criteria.join(", ") || x.basis, String(x.marks)]), ["Total", "", String(total)]], ctx.look),
    ...scenario(ctx, content.scenario, "used for all sections"),
  ];
  for (const { section, questions } of numbered) {
    guide.push(h1(`${section.title} (${marksText(sectionTotal(section))})`, true));
    const rows: string[][] = [];
    for (const q of questions) {
      for (const part of q.parts) {
        rows.push([`**${part.number}**${part.compulsory ? " *" : ""}`, `**${part.prompt.replace(/\*/g, "")}**\n${part.answer}`, `**${marksText(part.marks)}**`, part.basis.replace(/^(Assessment Criterion|Required Knowledge):\s*/i, "")]);
        for (const point of part.markPoints) rows.push(["", point.point, String(point.marks), ""]);
      }
    }
    guide.push(grid([9, 57, 12, 22], ["Q", "Answer", "Mark Allocation", "Criteria Met"], rows, ctx.look));
  }
  guide.push(
    h1("Result", true),
    grid([60, 20, 20], ["Section", "Marks available", "Marks awarded"], [...numbered.map(({ section }) => [section.title, String(sectionTotal(section)), ""]), ["Total", String(total), ""]], ctx.look),
    box(
      [
        `FINAL RESULT:  [   ] Competent (C)     [   ] Not Yet Competent (NYC)`,
        "Assessor name and signature: ______________________________     Date: ______________",
        "Internal moderator name and signature: ______________________________     Date: ______________",
      ],
      ctx.look,
    ),
  );

  return {
    script: await writeDocx({ look: ctx.look, title: `FISA Version ${version} Part 1`, headerText: header, footerText: footer(ctx), blocks: script }),
    guide: await writeDocx({ look: ctx.look, title: `FISA Version ${version} Part 1 Assessor Guide`, headerText: `${header}: Assessor Guide`, footerText: footer(ctx), blocks: guide }),
  };
}

/* ------------------------------------------------------------------ */
/* Part 2: practical                                                   */

export async function renderFisaPractical(ctx: Context, version: number, rulesFor: FisaRules, content: FisaPracticalContent): Promise<{ script: Uint8Array; guide: Uint8Array }> {
  const minutes = rulesFor.practical?.minutes ?? 180;
  const compulsory = content.tasks.map((t, i) => ({ t, n: i + 1 })).filter((x) => x.t.compulsory);
  const header = `${ctx.source.saqaId} | ${ctx.source.title}: FISA Version ${version}, Part 2 (Practical)`;
  const standard = `Competent in every task${compulsory.length ? ` (every compulsory task * included)` : ""} and in the assessor's questions`;
  const cover = (guide: boolean) => facts(ctx, version, 2, guide, minutes, "Competent / Not Yet Competent", standard);
  const taskTitle = (t: FisaPracticalContent["tasks"][number], n: number) => `Task ${n}: ${t.title}${t.compulsory ? " *" : ""}`;

  const script: Block[] = [
    ...cover(false),
    ...candidateDetails(ctx),
    ...rulesAndDeclaration(ctx, minutes, true),
    h1(`${content.title}`, true),
    ...outcomes(ctx),
    ...scenario(ctx, content.scenario, "used for every task"),
    h2("The Brief"),
    ...content.brief.map((b) => p(b)),
  ];
  content.tasks.forEach((t, i) => {
    script.push(h2(taskTitle(t, i + 1)), p(t.instructions), p("You produce:", { bold: true, after: 2, keepNext: true }), ...t.deliverables.map((d) => p(`•  ${d}`, { indent: 0.5, after: 2 })));
    if (t.criteria.length) script.push(p(`Criteria: ${t.criteria.join(", ")}`, { style: "Small", italic: true }));
  });
  script.push(box(["The assessor will ask you questions during or after the tasks: why you did what you did, what would happen otherwise and how you would deal with a problem. Your answers are part of the assessment."], ctx.look));
  if (compulsory.length) script.push(box([`Tasks marked * are compulsory (${compulsory.map((x) => `Task ${x.n}`).join(", ")}): you are Competent overall only if each of them is Competent.`], ctx.look));
  if (content.appendix) script.push(...appendix(ctx, content.appendix));
  script.push(p("End of Part 2.", { align: "center", bold: true }));

  const guide: Block[] = [
    ...cover(true),
    h2("Assessor's Mandate"),
    box(
      [
        "Observe the candidate throughout and judge each task Competent or Not Yet Competent against the evidence expected below.",
        `Ask at least five probing questions during or after the tasks, at least one from each category (${PROBING_CATEGORIES.map((c) => PROBING_LABELS[c]).join("; ")}). Record each question in the candidate's own words and a summary of the answer.`,
        `The candidate is Competent overall only if every task is Competent${compulsory.length ? ` (the compulsory ${compulsory.length === 1 ? "task" : "tasks"} ${compulsory.map((x) => `Task ${x.n}`).join(", ")} included)` : ""}. The answers to the questions must also be of the acceptable standard.`,
        `A re-assessment uses Version ${version === 1 ? 2 : 1}. The FISA is internally moderated before results are released.`,
      ],
      ctx.look,
    ),
    h1("Tasks and Expected Evidence", true),
  ];
  content.tasks.forEach((t, i) => {
    guide.push(
      h2(taskTitle(t, i + 1)),
      details(
        [
          ["Instructions", t.instructions],
          ["Deliverables", t.deliverables.map((d) => `•  ${d}`).join("\n")],
          ["Criteria", t.criteria.join(", ") || "As the brief states"],
          ["Expected Evidence", t.expected],
          ["Competent (C)", t.competent],
          ["Not Yet Competent (NYC)", t.notYetCompetent],
        ],
        ctx.look,
        [26, 74],
      ),
    );
  });
  guide.push(
    h1("Probing Questions", true),
    grid([22, 38, 40], ["Question Type", "Question", "Model Answer"], PROBING_CATEGORIES.flatMap((c) => content.questions.filter((q) => q.category === c).map((q) => [PROBING_LABELS[c], q.question, q.modelAnswer])), ctx.look),
    h1("Marking Rubric", true),
    grid([40, 22, 38], ["Task", "Competency Demonstrated (C / NYC)", "Assessor Notes on Competency Shown"], [...content.tasks.map((t, i) => [taskTitle(t, i + 1), "", ""]), ["FINAL RESULT", "", ""]], ctx.look),
    h2("Record of Questions Asked"),
    p("Record at least five questions covering every category. Record whether each answer is of the acceptable standard.", { italic: true }),
    grid([7, 31, 32, 16, 14], ["No.", "Question Asked (exact wording)", "Candidate's Response Summary", "Acceptable Standard? (Yes / No)", "Result (C / NYC)"], [...[1, 2, 3, 4, 5, 6].map((n) => [`${n}.`, "", "", "", ""]), ["FINAL RESULT", "", "", "", ""]], ctx.look),
  );
  if (compulsory.length) {
    guide.push(
      h2("Compulsory Sections"),
      grid([40, 20, 40], ["Section", "Competency Shown (C / NYC)", "Assessor Comments"], [...compulsory.map((x) => [taskTitle(x.t, x.n), "", ""]), ["Probing questions: critical thinking and problem-solving", "", ""]], ctx.look),
    );
  }
  guide.push(
    h2("Overall Decision"),
    box(
      [
        "Recommendation for corrective action (product): the assessor comments on the clarity, practicality and compliance of the candidate's work.",
        "______________________________________________________________________________",
        "FINAL RESULT: the candidate has met the required standard in every task and compulsory section and is declared  [   ] Competent (C)     [   ] Not Yet Competent (NYC)",
        "Assessor signature: ______________________________     Date: ______________",
        "Candidate signature: ______________________________     Date: ______________",
        "Internal moderator signature: ______________________________     Date: ______________",
      ],
      ctx.look,
    ),
  );
  if (content.appendix) guide.push(...appendix(ctx, content.appendix));

  return {
    script: await writeDocx({ look: ctx.look, title: `FISA Version ${version} Part 2`, headerText: header, footerText: footer(ctx), blocks: script }),
    guide: await writeDocx({ look: ctx.look, title: `FISA Version ${version} Part 2 Assessor Guide`, headerText: `${header}: Assessor Guide`, footerText: footer(ctx), blocks: guide }),
  };
}

function appendix(ctx: Context, a: NonNullable<FisaPracticalContent["appendix"]>): Block[] {
  const out: Block[] = [h1(`Appendix A: ${a.title}`, true), ...a.paragraphs.map((t) => p(t))];
  if (a.table) out.push(grid(a.table.header.map(() => 1), a.table.header, a.table.rows.map((r) => a.table!.header.map((_, i) => r[i] ?? "")), ctx.look));
  return out;
}
