import { z } from "zod";

/**
 * The programme studio's shapes.
 *
 * Two kinds live here. The **source** is what the three regulator documents
 * say, read by rules (lib/curriculum-parse.ts and friends), never by a model.
 * The **content** shapes are what a model is asked to return for each
 * document; they are checked with zod before anything is rendered, so a
 * malformed answer fails loudly at the step that produced it.
 *
 * Imports only zod, so a form can use these types.
 */

export type SourceElement = { code: string; kind: string; description: string };
export type SourceCriterion = { code: string; description: string };
export type SourceTopic = {
  /** As the curriculum writes it: KM-01-KT01, PM-02-PS03, WM-01-WE02. */
  code: string;
  title: string;
  weightPercent: number | null;
  elements: SourceElement[];
  criteria: SourceCriterion[];
};
export type SourceModule = {
  /** Short code: KM-01, PM-03, WM-05. */
  code: string;
  /** The curriculum's full identifier: 333908-001-00-KM-01. */
  fullCode: string;
  component: "knowledge" | "practical" | "workplace";
  title: string;
  credits: number | null;
  nqfLevel: number | null;
  topics: SourceTopic[];
  /** The curriculum gives one list of criteria for all of the module's topics; the first topic holds it. */
  criteriaForWholeModule?: boolean;
};

export type ExitLevelOutcome = { number: string; description: string; criteria: string[] };

export type ProgrammeSource = {
  saqaId: string;
  title: string;
  nqfLevel: number | null;
  totalCredits: number | null;
  curriculumCode: string | null;
  kind: "full" | "part" | "skills_programme";
  exitLevelOutcomes: ExitLevelOutcome[];
  modules: SourceModule[];
  /** Disagreements between the documents, recorded rather than resolved. */
  notes: string[];
  /**
   * The part qualifications the whole qualification's documents set out, kept
   * until somebody says which programme to build (D165, 24 December 2026).
   */
  parts?: { number: number; title: string; nqfLevel: number | null; credits: number | null; modules: string[] }[];
  /** "whole", or the number of the part chosen. */
  partChoice?: "whole" | number;
  /** A part's whole qualification. */
  parent?: { saqaId: string; title: string; nqfLevel: number | null; credits: number | null };
  /** The documents' own words, handed to a model as reference. */
  text: { curriculum: string; qualification: string; assessment: string };
};

/**
 * How a programme names itself on every document: a qualification or part
 * qualification by its SAQA ID, a skills programme by its SP number, which
 * says what it is ("SP-220320").
 */
export function programmeId(source: Pick<ProgrammeSource, "kind" | "saqaId">): string {
  return source.kind === "skills_programme" ? source.saqaId : `SAQA ID ${source.saqaId}`;
}

/** The documents set out part qualifications and nobody has said yet whether to build the whole or one of them. */
export function needsPartChoice(source: Pick<ProgrammeSource, "parts" | "partChoice">): boolean {
  return !!source.parts?.length && source.partChoice === undefined;
}

/** "qualification", "part qualification" or "skills programme", for sentences. */
export function programmeKind(source: Pick<ProgrammeSource, "kind">): string {
  return source.kind === "skills_programme" ? "skills programme" : source.kind === "part" ? "part qualification" : "qualification";
}

/** The label of the line that names the programme on a document's details table. */
export function programmeLabel(source: Pick<ProgrammeSource, "kind">): string {
  return source.kind === "skills_programme" ? "Skills Programme Title & ID" : "Qualification Title & SAQA ID";
}

/* ------------------------------------------------------------------ */
/* Study units: the first thing a model is asked, and a person approves */

export const studyUnitsSchema = z.object({
  /** What the assessment specification says about the external assessment, in two or three sentences. */
  externalAssessment: z.string(),
  /** The quality partner named in the documents, e.g. "Services SETA". */
  qualityPartner: z.string(),
  studyUnits: z
    .array(
      z.object({
        number: z.number().int().min(1),
        title: z.string().min(3),
        /** The exit level outcome(s) the unit is anchored to, by number. */
        outcomes: z.array(z.string()).min(1),
        /** Modules whose credits this unit carries. Every module exactly once across all units. */
        primary: z.array(z.string()).min(1),
        supporting: z.array(z.object({ code: z.string(), note: z.string() })).default([]),
        /** How the external assessment touches this unit, e.g. "EISA: Written exam" or "EISA: PoE and written exam". */
        external: z.string(),
        rationale: z.string(),
      }),
    )
    .min(1),
});
export type StudyUnitPlan = z.infer<typeof studyUnitsSchema>;

/* ------------------------------------------------------------------ */
/* Workbooks (formative: no marks) and their assessor guides            */

const item = z.object({
  /** The question, statement, column-A entry or task. */
  prompt: z.string().min(2),
  /** Multiple choice: the options, without letters. */
  options: z.array(z.string()).optional(),
  /** The correct letter, True or False, or the model answer. */
  answer: z.string().min(1),
  /** What the assessor looks for; accepted alternatives. */
  guidance: z.string().optional(),
});

export const ACTIVITY_TYPES = ["mcq", "multi_select", "true_false", "match", "compare", "short", "long", "task"] as const;

export const activitySchema = z.object({
  title: z.string().min(3),
  type: z.enum(ACTIVITY_TYPES),
  /** The topic or practical skill code this activity covers, e.g. KM-01-KT02. */
  topic: z.string(),
  elements: z.array(z.string()).default([]),
  /** Criterion codes, IAC0101 form. */
  criteria: z.array(z.string()).min(1),
  instructions: z.string(),
  /** A workplace scenario, where the activity has one. */
  scenario: z.string().optional(),
  /** Match the column: column B, without letters. */
  columnB: z.array(z.string()).optional(),
  items: z.array(item).min(1),
});
export type Activity = z.infer<typeof activitySchema>;

export const workbookSchema = z.object({
  /** One sentence: the module's purpose, from the curriculum. */
  focus: z.string(),
  activities: z.array(activitySchema).min(3),
  rubric: z
    .array(
      z.object({
        criterion: z.string(),
        description: z.string(),
        competent: z.string(),
        notYetCompetent: z.string(),
      }),
    )
    .min(1),
});
export type WorkbookContent = z.infer<typeof workbookSchema>;

/* ------------------------------------------------------------------ */
/* Summative assessments (marked) and their assessor guides            */

export const questionSchema = z.object({
  prompt: z.string().min(2),
  marks: z.number().int().min(1),
  options: z.array(z.string()).optional(),
  /** Correct letter(s), True/False, or the model answer with the points that earn marks. */
  answer: z.string().min(1),
  /** How marks are awarded: one line per mark point, or a rubric. */
  markingGuide: z.string(),
  /** Module and criterion, e.g. "KM-01 IAC0101". */
  criteria: z.array(z.string()).min(1),
  bloom: z.string(),
});

export const summativeSchema = z.object({
  sections: z
    .array(
      z.object({
        title: z.string(),
        type: z.enum(ACTIVITY_TYPES),
        modules: z.array(z.string()).min(1),
        instructions: z.string(),
        scenario: z.string().optional(),
        columnB: z.array(z.string()).optional(),
        questions: z.array(questionSchema).min(1),
      }),
    )
    .min(3),
});
export type SummativeContent = z.infer<typeof summativeSchema>;

/* ------------------------------------------------------------------ */
/* The FISA: a skills programme's final integrated supervised assessment */

/**
 * The written component, in the shape of Heidi's SDF examples (SP-220321,
 * December 2026): one scenario for the whole paper, sections with a
 * recommended time, questions numbered through the paper with their parts
 * (1.1, 1.2), and under each part the assessment criterion or required
 * knowledge it tests, in the skills programme document's own words. Each part
 * carries its model answer and the points that earn its marks, which is the
 * assessor guide's table.
 */
export const fisaWrittenSchema = z.object({
  scenario: z.object({ title: z.string().min(3), paragraphs: z.array(z.string()).min(1) }),
  sections: z
    .array(
      z.object({
        title: z.string().min(3),
        /** Recommended time for the section, in minutes. */
        minutes: z.number().int().min(5),
        questions: z
          .array(
            z.object({
              title: z.string().min(3),
              parts: z
                .array(
                  z.object({
                    prompt: z.string().min(2),
                    marks: z.number().int().min(1),
                    /** "Assessment Criterion: ..." or "Required Knowledge: ...", from the skills programme document. */
                    basis: z.string().min(3),
                    /** "ELO 1", "ELO 1 AAC 2", "KM-01 KT0102". */
                    criteria: z.array(z.string()).default([]),
                    /** Wrong here would affect the safety of the candidate or others (the document's own test). */
                    compulsory: z.boolean().default(false),
                    answer: z.string().min(1),
                    markPoints: z.array(z.object({ point: z.string().min(1), marks: z.number().min(0) })).min(1),
                  }),
                )
                .min(1),
            }),
          )
          .min(1),
      }),
    )
    .min(1),
});
export type FisaWrittenContent = z.infer<typeof fisaWrittenSchema>;

export const PROBING_CATEGORIES = ["why", "what_if", "when_result", "how", "embedded"] as const;
export const PROBING_LABELS: Record<(typeof PROBING_CATEGORIES)[number], string> = {
  why: "Why? (Justification)",
  what_if: "What if? (Consequence)",
  when_result: "When / Result? (Process and outcome)",
  how: "How? (Problem-solving)",
  embedded: "Embedded knowledge",
};

/**
 * The practical component: a brief or job card, tasks the candidate performs
 * or products they make, given material where a task needs something to work
 * on (Heidi's WSP extract with five planted errors), and the assessor's
 * probing questions by category. Judged Competent or Not Yet Competent;
 * tasks marked compulsory must be Competent for the whole to be.
 */
export const fisaPracticalSchema = z.object({
  title: z.string().min(3),
  scenario: z.object({ title: z.string().min(3), paragraphs: z.array(z.string()).min(1) }),
  /** What the candidate is asked to do, as a brief. */
  brief: z.array(z.string()).min(1),
  tasks: z
    .array(
      z.object({
        title: z.string().min(3),
        instructions: z.string().min(3),
        deliverables: z.array(z.string()).min(1),
        criteria: z.array(z.string()).default([]),
        compulsory: z.boolean().default(false),
        /** What the assessor expects to see: the model product, or what the candidate must find. */
        expected: z.string().min(3),
        competent: z.string().min(3),
        notYetCompetent: z.string().min(3),
      }),
    )
    .min(2),
  appendix: z
    .object({
      title: z.string().min(3),
      paragraphs: z.array(z.string()).default([]),
      table: z.object({ header: z.array(z.string()).min(2), rows: z.array(z.array(z.string())).min(1) }).optional(),
    })
    .optional(),
  questions: z.array(z.object({ category: z.enum(PROBING_CATEGORIES), question: z.string().min(5), modelAnswer: z.string().min(5) })).min(5),
});
export type FisaPracticalContent = z.infer<typeof fisaPracticalSchema>;

/* ------------------------------------------------------------------ */
/* The handbook, written one topic or practical skill at a time         */

export const handbookPartSchema = z.object({
  introduction: z.string(),
  sections: z
    .array(
      z.object({
        heading: z.string(),
        /** Covers these element codes. */
        elements: z.array(z.string()).default([]),
        paragraphs: z.array(z.string()).min(1),
        bullets: z.array(z.string()).default([]),
        example: z.object({ title: z.string(), text: z.string() }).optional(),
        table: z.object({ header: z.array(z.string()).min(2), rows: z.array(z.array(z.string())).min(1) }).optional(),
      }),
    )
    .min(1),
  keyTerms: z.array(z.object({ term: z.string(), definition: z.string() })).default([]),
  summary: z.string(),
});
export type HandbookPart = z.infer<typeof handbookPartSchema>;

export const handbookFrontSchema = z.object({
  introduction: z.array(z.string()).min(2),
  howToUse: z.array(z.string()).min(1),
  conclusion: z.array(z.string()).min(2),
});
export type HandbookFront = z.infer<typeof handbookFrontSchema>;

/* ------------------------------------------------------------------ */
/* Facilitation plans: one per lecture, on the provider's template     */

/**
 * The lecture plan a facilitator teaches from, in the shape of Curiosa's own
 * (cohort 28012026): timed segments, a question with its answer in each, a
 * wrap-up that points at the handbook. The template's administrative fields
 * (date, attendance, apologies) are the cohort's, not the studio's.
 */
export const facilitationPlanSchema = z.object({
  /** "Lecture Plan: ..." */
  title: z.string().min(3),
  outcomes: z.string(),
  icebreaker: z.string(),
  segments: z
    .array(
      z.object({
        heading: z.string(),
        minutes: z.number().int().min(5).max(60),
        /** Topic code the segment teaches, e.g. KM-01-KT02. */
        topic: z.string(),
        points: z.array(z.string()).min(1),
        question: z.object({ prompt: z.string(), answer: z.string() }).optional(),
      }),
    )
    .min(2),
  wrapUp: z.string(),
  resources: z.array(z.string()).default([]),
});
export type FacilitationPlanContent = z.infer<typeof facilitationPlanSchema>;

/* ------------------------------------------------------------------ */
/* Handouts: job aids from the handbook, and a checked reading list     */

export const jobAidsSchema = z.object({
  handouts: z
    .array(
      z.object({
        title: z.string().min(3),
        /** checklist, template, procedure, summary, worked example, glossary */
        kind: z.string(),
        topics: z.array(z.string()).min(1),
        purpose: z.string(),
        blocks: z
          .array(
            z.object({
              heading: z.string().optional(),
              paragraphs: z.array(z.string()).default([]),
              bullets: z.array(z.string()).default([]),
              checklist: z.array(z.string()).default([]),
              table: z.object({ header: z.array(z.string()).min(2), rows: z.array(z.array(z.string())).min(1) }).optional(),
            }),
          )
          .min(1),
      }),
    )
    .min(3)
    .max(5),
});
export type JobAidsContent = z.infer<typeof jobAidsSchema>;

export const READING_KINDS = ["legislation", "book", "web", "standard", "article"] as const;

export const readingListSchema = z.object({
  items: z
    .array(
      z.object({
        kind: z.enum(READING_KINDS),
        title: z.string().min(3),
        author: z.string().default(""),
        publisher: z.string().default(""),
        year: z.string().default(""),
        url: z.string().default(""),
        topics: z.array(z.string()).default([]),
        why: z.string(),
      }),
    )
    .min(4),
});
export type ReadingListContent = z.infer<typeof readingListSchema>;

/* ------------------------------------------------------------------ */
/* The learning design of a study unit, thought out before it is written */

/**
 * How a study unit is best taught, with what the web says about its topics
 * (Roland, 23 December 2026: the Studio must "conduct research to populate
 * learning material and also add creativity to determine how to best convey
 * the learning to students. All this focused on the learning objectives").
 * The handbook, workbooks and summatives of the unit are written from it, so
 * they tell one story rather than three.
 */
export const learningDesignSchema = z.object({
  /** How the unit leads a learner from where they enter to its outcome. */
  approach: z.string().min(20),
  /** One fictional workplace the unit's examples and activities return to. */
  workplace: z.object({ organisation: z.string(), context: z.string(), people: z.array(z.string()).default([]) }),
  topics: z
    .array(
      z.object({
        topic: z.string(),
        /** The way in: an analogy, a problem, a worked case, a comparison. */
        approach: z.string(),
        /** What learners usually get wrong. */
        misconception: z.string().default(""),
        example: z.string(),
        /** What the learner does to show the criteria are met. */
        practice: z.string(),
        facts: z.array(z.object({ statement: z.string().min(10), title: z.string().min(3), url: z.string().default("") })).default([]),
      }),
    )
    .min(1),
});
export type LearningDesign = z.infer<typeof learningDesignSchema>;

/** A reading-list entry after the studio has checked it, with what the check found. */
export type CheckedReading = ReadingListContent["items"][number] & { checked: string };
