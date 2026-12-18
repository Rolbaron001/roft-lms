/* eslint-disable @next/next/no-assign-module-variable -- "module" here is a curriculum module in a local variable, never Node's module object. */
import type { ProgrammeSource, SourceModule, SourceTopic, StudyUnitPlan } from "./model";

/**
 * The document plan: which documents a programme needs and what each covers,
 * worked out by rules once the study units are approved.
 *
 * The rules reproduce the instructional designer's own allocation for 118706
 * (her roll-out schedule of December 2026): a knowledge module gets one
 * workbook per five topics; a practical module gets one workbook per
 * practical skill, at most three; work experience modules get no workbook,
 * because they are done and signed off in the workplace. Each study unit ends
 * in a summative assessment in two versions. For 118706 that gives the 22
 * workbooks of her schedule; the naming convention document's "30
 * workbooks" does not follow from the curriculum and was not used.
 *
 * Imports only types.
 */

export const KM_TOPICS_PER_WORKBOOK = 5;
export const PM_MAX_WORKBOOKS = 3;

export type WorkbookPlan = {
  /** Numbered through the programme: WB1 to WB22. */
  number: number;
  studyUnit: number;
  module: string;
  /** "Pt 2 of 3" when a module is split. */
  part: number;
  parts: number;
  topics: string[];
};

export type SummativePlan = { studyUnit: number; modules: string[] };

export type DocumentPlan = {
  workbooks: WorkbookPlan[];
  summatives: SummativePlan[];
};

function chunk<T>(items: T[], parts: number): T[][] {
  const out: T[][] = [];
  const size = Math.floor(items.length / parts);
  let extra = items.length % parts;
  let at = 0;
  for (let i = 0; i < parts; i += 1) {
    const n = size + (extra > 0 ? 1 : 0);
    extra -= 1;
    out.push(items.slice(at, at + n));
    at += n;
  }
  return out.filter((c) => c.length > 0);
}

export function moduleByCode(source: ProgrammeSource, code: string): SourceModule | undefined {
  const key = code.toUpperCase().replace(/^([KPW]M)-?(\d)$/, "$1-0$2").replace(/^([KPW]M)(\d\d)$/, "$1-$2");
  return source.modules.find((m) => m.code === key || m.fullCode.endsWith(key));
}

export function topicByCode(source: ProgrammeSource, code: string): { module: SourceModule; topic: SourceTopic } | undefined {
  for (const module of source.modules) {
    const topic = module.topics.find((t) => t.code === code);
    if (topic) return { module, topic };
  }
  return undefined;
}

/** Problems with a study-unit plan that must be fixed before it is used. */
export function checkStudyUnits(source: ProgrammeSource, plan: StudyUnitPlan): string[] {
  const problems: string[] = [];
  const seen = new Map<string, number>();
  for (const unit of plan.studyUnits) {
    for (const code of unit.primary) {
      const module = moduleByCode(source, code);
      if (!module) problems.push(`Study unit ${unit.number} names ${code}, which is not in the curriculum.`);
      else if (seen.has(module.code)) problems.push(`${module.code} is the primary module of study units ${seen.get(module.code)} and ${unit.number}.`);
      else seen.set(module.code, unit.number);
    }
  }
  for (const module of source.modules) if (!seen.has(module.code)) problems.push(`${module.code} is not the primary module of any study unit.`);
  return problems;
}

export function documentPlan(source: ProgrammeSource, plan: StudyUnitPlan): DocumentPlan {
  const workbooks: WorkbookPlan[] = [];
  const summatives: SummativePlan[] = [];
  let number = 0;
  const units = [...plan.studyUnits].sort((a, b) => a.number - b.number);
  for (const unit of units) {
    const modules = unit.primary.map((c) => moduleByCode(source, c)).filter((m): m is SourceModule => !!m);
    const ordered = [...modules.filter((m) => m.component === "knowledge"), ...modules.filter((m) => m.component === "practical")];
    for (const module of ordered) {
      const topics = module.topics.map((t) => t.code);
      const parts =
        module.component === "knowledge"
          ? Math.max(1, Math.ceil(topics.length / KM_TOPICS_PER_WORKBOOK))
          : Math.max(1, Math.min(PM_MAX_WORKBOOKS, topics.length));
      chunk(topics, parts).forEach((group, i, all) => {
        number += 1;
        workbooks.push({ number, studyUnit: unit.number, module: module.code, part: i + 1, parts: all.length, topics: group });
      });
    }
    const assessed = ordered.map((m) => m.code);
    if (assessed.length) summatives.push({ studyUnit: unit.number, modules: assessed });
  }
  return { workbooks, summatives };
}

/* ------------------------------------------------------------------ */
/* File names, to the provider's naming convention                      */

export type Naming = { provider: string; programme: string };

export const names = {
  handbook: (n: Naming) => `${n.provider} ${n.programme} Handbook`,
  matrix: (n: Naming) => `${n.provider} ${n.programme} Learning Programme Matrix`,
  rollout: (n: Naming) => `${n.provider} ${n.programme} Rollout Schedule`,
  alignment: (n: Naming) => `${n.provider} ${n.programme} Study Unit Alignment`,
  workbook: (n: Naming, w: { studyUnit: number; number: number }, guide = false) =>
    `${n.provider} ${n.programme} SU${w.studyUnit} WB${w.number}${guide ? " AG" : ""}`,
  summative: (n: Naming, unit: number, version: number, guide = false) =>
    `${n.provider} ${n.programme} SU${unit} SA${unit} V${version}${guide ? " AG" : ""}`,
  issues: (n: Naming) => `${n.provider} ${n.programme} Development Notes`,
  /** One per lecture, numbered as the roll-out schedule numbers lectures. */
  facilitationPlan: (n: Naming, unit: number, lecture: number) => `${n.provider} ${n.programme} SU${unit} FP${lecture}`,
  /** Handouts, numbered within the study unit: "CF 118706 SU1 HO1" (the naming convention). */
  handout: (n: Naming, unit: number, number: number) => `${n.provider} ${n.programme} SU${unit} HO${number}`,
  /**
   * The convention writes "CF Mock EISA"; the programme number is added so two
   * programmes' mock papers never share a name in the library.
   */
  mockEisa: (n: Naming, guide = false) => `${n.provider} ${n.programme} Mock EISA${guide ? " AG" : ""}`,
  /**
   * A skills programme's FISA, as Heidi names hers ("Curiosa SDF FISA V1 Part
   * 1"), with the studio's AG for the assessor guide (her answer of 18
   * December 2026). Part 1 is the written component, Part 2 the practical;
   * Version 2 is the re-assessment instrument.
   */
  fisa: (n: Naming, version: number, part: 1 | 2, guide = false) => `${n.provider} ${n.programme} FISA V${version} Part ${part}${guide ? " AG" : ""}`,
};

/* ------------------------------------------------------------------ */
/* The roll-out schedule                                               */

export type ScheduleRules = {
  /** ISO date of the induction. */
  induction: string;
  inductionStart: string;
  inductionEnd: string;
  /** ISO date of the first lecture. */
  firstLecture: string;
  /** 0 Sunday to 6 Saturday. */
  weekday: number;
  /** Lectures on the first N of that weekday each month. */
  perMonth: number;
  lectureStart: string;
  lectureEnd: string;
  summativeEnd: string;
  /** Days the assessor and internal moderator need before results go back. */
  moderationDays: number;
  /** Lectures before the external assessment for preparation. */
  eisaPreparation: number;
  holidays: string[];
};

export type ScheduleRow = {
  month: number;
  lecture: number | null;
  date: string;
  time: string;
  kind: "induction" | "lecture" | "summative" | "moderation" | "revision" | "mock_eisa" | "fisa";
  studyUnit: number | null;
  content: string;
  /**
   * The topics a lecture teaches: those of the workbook handed out that
   * evening, so the lecture, the handbook part and the workbook move together.
   * A study unit's last two lectures consolidate the whole unit before its
   * summative. The facilitation plan for the lecture is written from these.
   */
  topics?: string[];
  workplace: string;
  handout: string[];
  submission: string[];
  workbookFeedback: string[];
  assessmentFeedback: string;
};

export type Schedule = { rows: ScheduleRow[]; months: number; lectures: number; notes: string[] };

const iso = (d: Date) => d.toISOString().slice(0, 10);
const parse = (s: string) => new Date(`${s}T12:00:00Z`);

/** The lecture dates from a start, on the first N chosen weekdays of each month, skipping holidays. */
export function* lectureDates(rules: ScheduleRules): Generator<string> {
  const d = parse(rules.firstLecture);
  const holidays = new Set(rules.holidays);
  while (true) {
    if (d.getUTCDay() === rules.weekday) {
      const nth = Math.floor((d.getUTCDate() - 1) / 7) + 1;
      if (nth <= rules.perMonth && !holidays.has(iso(d))) yield iso(d);
    }
    d.setUTCDate(d.getUTCDate() + 1);
  }
}

export function buildSchedule(source: ProgrammeSource, plan: StudyUnitPlan, docs: DocumentPlan, rules: ScheduleRules, fisa?: { practical: boolean }): Schedule {
  const rows: ScheduleRow[] = [];
  const dates = lectureDates(rules);
  const notes: string[] = [];
  // A skills programme ends in the provider's own FISA, not an external EISA.
  const skills = source.kind === "skills_programme";
  const first = parse(rules.induction);
  const monthOf = (date: string) => {
    const d = parse(date);
    return (d.getUTCFullYear() - first.getUTCFullYear()) * 12 + d.getUTCMonth() - first.getUTCMonth() + 1;
  };
  const time = (a: string, b: string) => `${a} to ${b}`;
  rows.push({
    month: 1, lecture: null, date: rules.induction, time: time(rules.inductionStart, rules.inductionEnd), kind: "induction", studyUnit: null,
    content: skills
      ? `Cohort induction and programme orientation: the skills programme, study units 1 to ${plan.studyUnits.length} and the rules of the final integrated supervised assessment (FISA)`
      : `Cohort induction and programme orientation: the qualification, study units 1 to ${plan.studyUnits.length} and the rules of the external assessment`,
    workplace: "", handout: [], submission: [], workbookFeedback: [], assessmentFeedback: "",
  });

  let lecture = 0;
  /** Summative results waiting to go back: the date they may, and the label. */
  const pendingResults: { from: string; label: string }[] = [];
  const next = () => {
    const date = dates.next().value as string;
    lecture += 1;
    const row: ScheduleRow = {
      month: monthOf(date), lecture, date, time: time(rules.lectureStart, rules.lectureEnd), kind: "lecture", studyUnit: null,
      content: "", workplace: "", handout: [], submission: [], workbookFeedback: [], assessmentFeedback: "",
    };
    const due = pendingResults.filter((p) => p.from <= date);
    if (due.length) {
      row.assessmentFeedback = due.map((p) => p.label).join("; ");
      for (const d of due) pendingResults.splice(pendingResults.indexOf(d), 1);
    }
    rows.push(row);
    return row;
  };

  const units = [...plan.studyUnits].sort((a, b) => a.number - b.number);
  for (const unit of units) {
    const books = docs.workbooks.filter((w) => w.studyUnit === unit.number);
    const workplace = unit.primary
      .map((c) => moduleByCode(source, c))
      .filter((m) => m?.component === "workplace")
      .map((m) => `${m!.code} in the workplace (continuous): ${m!.title} (${m!.credits ?? "?"} credits)`)
      .join("; ");
    const credits = unit.primary.reduce((a, c) => a + (moduleByCode(source, c)?.credits ?? 0), 0);
    const content = `Study Unit ${unit.number} (ELO ${unit.outcomes.join(", ")}): ${unit.title}. Primary: ${unit.primary.join(", ")}. ${credits} credits (${credits * 10} hours). ${unit.external}`;
    const lectures = Math.max(books.length + 2, 2);
    for (let i = 0; i < lectures; i += 1) {
      const row = next();
      row.studyUnit = unit.number;
      const taught = books[i]?.topics ?? books.flatMap((b) => b.topics);
      row.topics = taught;
      const span = taught.length > 1 ? `${taught[0]} to ${taught[taught.length - 1]}` : (taught[0] ?? "");
      const focus = books[i] ? `${books[i].module}: ${span}` : `Consolidation of the study unit before Summative Assessment ${unit.number}`;
      row.content = i === 0 ? `${content} Lecture: ${focus}.` : `Study Unit ${unit.number}: ${unit.title}. ${focus}.`;
      row.workplace = workplace || (i === 0 ? "No work experience module in this study unit" : "");
      if (books[i]) row.handout.push(`SU${unit.number} WB${books[i].number}`);
      if (i >= 1 && books[i - 1]) row.submission.push(`SU${unit.number} WB${books[i - 1].number}`);
      if (i >= 2 && books[i - 2]) row.workbookFeedback.push(`SU${unit.number} WB${books[i - 2].number}`);
    }
    // Feedback on the last workbooks rides on the summative evening.
    const sitting = next();
    sitting.kind = "summative";
    sitting.studyUnit = unit.number;
    sitting.time = time(rules.lectureStart, rules.summativeEnd);
    sitting.content = `SU ${unit.number} Supervised Summative Assessment (second attempt date set per candidate)`;
    for (const b of books) if (!rows.some((r) => r.workbookFeedback.includes(`SU${unit.number} WB${b.number}`))) sitting.workbookFeedback.push(`SU${unit.number} WB${b.number}`);
    const ready = parse(sitting.date);
    ready.setUTCDate(ready.getUTCDate() + rules.moderationDays);
    rows.push({
      month: monthOf(sitting.date), lecture: null, date: sitting.date, time: "", kind: "moderation", studyUnit: unit.number,
      content: `Internal moderation of Summative Assessment ${unit.number}: the assessor finalises marking and the internal moderator moderates, before results are released (${rules.moderationDays} days)`,
      workplace: "", handout: [], submission: [], workbookFeedback: [], assessmentFeedback: "",
    });
    pendingResults.push({ from: iso(ready), label: `Summative Assessment ${unit.number} feedback; Statement of Results and learner evaluation form issued` });
  }

  if (skills) {
    // Preparation, then the FISA itself; the provider sets the date, so it is
    // on the schedule rather than left to a quality partner.
    const preparation = Math.max(0, rules.eisaPreparation - 1);
    for (let i = 0; i < preparation; i += 1) {
      const row = next();
      row.kind = "revision";
      row.content = `FISA preparation ${i + 1}: integrated revision across all exit level outcomes`;
    }
    const sitting = next();
    sitting.kind = "fisa";
    sitting.time = time(rules.lectureStart, rules.summativeEnd);
    sitting.content = `Final Integrated Supervised Assessment (FISA), Version 1: Part 1 (written)${fisa?.practical ? " and Part 2 (practical)" : ""}, supervised; Version 2 for re-assessment`;
  } else {
    for (let i = 0; i < rules.eisaPreparation; i += 1) {
      const row = next();
      row.kind = i === rules.eisaPreparation - 1 ? "mock_eisa" : "revision";
      if (row.kind === "mock_eisa") row.time = time(rules.lectureStart, rules.summativeEnd);
      row.content = row.kind === "mock_eisa" ? "Mock EISA under examination conditions" : `EISA preparation ${i + 1}: integrated revision across all exit level outcomes`;
    }
  }
  while (pendingResults.length) {
    const p = pendingResults.shift()!;
    const row = next();
    row.content = "Results session";
    row.assessmentFeedback = p.label;
  }

  notes.push(
    skills
      ? "The final integrated supervised assessment (FISA) is set, moderated and conducted by the provider under supervision; candidates sit it once every summative assessment is passed. The results go to the QCTO as the skills programme document requires."
      : "The external integrated summative assessment (EISA) is scheduled by the quality partner; candidates are registered once every internal requirement and the work experience are complete.",
  );
  notes.push(`No lectures on South African public holidays; a lecture that falls on one is not moved.`);
  const lastRow = rows[rows.length - 1];
  return { rows, months: lastRow ? monthOf(lastRow.date) : 0, lectures: lecture, notes };
}
