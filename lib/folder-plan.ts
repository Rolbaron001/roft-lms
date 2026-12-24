import { extname } from "node:path";
import { fileAt, textOf, type UploadedFile } from "./folder-upload";

/**
 * What a folder is proposing to put into the platform.
 *
 * Built before anything is written, and built from the folder's own structured
 * files wherever they exist rather than from a model reading prose. A
 * programme folder produced by the client's own development system carries
 * `_control/blueprint.json` - the qualification, its exit level outcomes and
 * all fifteen modules with their topics - and `_control/register.csv`, a
 * manifest naming every document, its study unit and its version.
 *
 * Where those are present the structure is not a judgement at all. It is a
 * file, read directly, free, in milliseconds, and incapable of inventing an
 * assessment criterion. The model is then used only for what the manifest does
 * not say, and for folders that have no manifest.
 *
 * That ordering matters more than it looks. The expensive, slow and fallible
 * path should be the fallback, not the default, and a platform that sends a
 * perfectly good JSON file to a language model to be described back to it has
 * misunderstood what it has.
 *
 * This module reads files and imports nothing from the database.
 */

export type PlannedModule = {
  component: "knowledge" | "practical" | "workplace";
  code: string;
  title: string;
  credits: number | null;
  topics: {
    code: string | null;
    title: string;
    elements: string[];
    criteria: string[];
  }[];
};

export type PlannedDocument = {
  /** Relative to the folder that was pointed at. */
  path: string;
  filename: string;
  bytes: number;
  /** Where it belongs. */
  target: "qualification" | "study_unit" | "library";
  /** A `programmeDocumentKind` when the target is a qualification or unit. */
  kind: string | null;
  /** A `libraryCategory` when the target is the library. */
  category: string | null;
  /** The study unit's code, where the manifest names one. */
  studyUnitCode: string | null;
  title: string;
  version: string | null;
  /** Why it was filed the way it was, so a person can check the reasoning. */
  because: string;
  /*
   * The programme map (job sheet D60, 24 November 2026): what a person
   * confirms on "Check the map" before anything is built. All optional, so a
   * plan saved before the map existed still reads.
   */
  /** Earlier study units it also covers; it is filed in `studyUnitCode`, the last. */
  also?: string[];
  /** Where its study unit came from: name, folder, alignment, content, fallback, or a person. */
  source?: "name" | "folder" | "alignment" | "content" | "fallback" | "person";
  /**
   * On an alignment matrix or schedule: the other programme's curriculum code
   * it maps, where it is not this one's (D60 stage 2).
   */
  foreign?: string | null;
  /** Kept on purpose although it maps another programme. */
  keepForeign?: boolean;
  /** Where its folder and the alignment document disagree, in plain words. */
  conflict?: string | null;
  /** On a workbook or summative: the path of its guide. */
  guidePath?: string | null;
  /** How the guide was found: by its name and number, by content, or by a person. */
  guideSource?: "name" | "content" | "person";
  /** Chosen on purpose: this paper has no guide. */
  noGuide?: boolean;
  /** Left out of the commit altogether. */
  ignored?: boolean;
  /** Ticked as right by a person on "Check the map". */
  confirmed?: boolean;
};

export type IngestionPlan = {
  /**
   * How this plan was arrived at, which is not decoration.
   *
   * "blueprint" - the folder described itself and the structure is copied from
   * that file. "documents" - a model worked it out and every line of it needs
   * checking. "filing" - no structure was read at all, because none was
   * wanted: a folder of material is sorted by its filenames against rules, and
   * no blueprint and no model are involved at any point.
   *
   * The third was missing, so a material import borrowed "blueprint" from the
   * empty plan it starts out as - and the review screen told Roland his 81
   * files had been "read from the folder's own blueprint file", of a folder
   * that has no blueprint. Getting this wrong misstates where a provider's
   * documents went and what looked at them.
   */
  source: "blueprint" | "documents" | "filing" | "readers";
  /**
   * "readers": the folder's own base documents, read by the platform's
   * curriculum, SAQA and Skills Programme readers rather than by a model
   * (17 November 2026). Their paths, so the commit creates the qualification
   * from exactly these files, as adding it from its documents does.
   */
  baseDocuments?: {
    curriculum: string;
    qualification: string | null;
    assessmentSpecification: string | null;
    /** The part qualification these documents are for, where they are its whole qualification's (D165). */
    part?: { number: number; saqaId: string; title: string };
  };
  qualification: {
    title: string;
    saqaId: string | null;
    curriculumCode: string | null;
    nqfLevel: number | null;
    credits: number | null;
    purpose: string | null;
  };
  modules: PlannedModule[];
  studyUnits: { code: string; title: string }[];
  documents: PlannedDocument[];
  /** Everything a person should read before committing any of it. */
  warnings: string[];
};

// ---------------------------------------------------------------------------
// Classifying a document
// ---------------------------------------------------------------------------

/**
 * Which kind of programme document a file is, from its name and folder.
 *
 * Rules rather than a model, because the client's filenames are systematic and
 * a rule that is wrong is wrong visibly and in one place. Everything the rules
 * do not recognise is filed as "other" and listed, rather than guessed at.
 */
const DOCUMENT_RULES: { match: RegExp; kind: string }[] = [
  // A skills programme's two founding documents, as the QCTO names them:
  // "SP Cur Doc Assessment Practitioner 5 20.pdf" and "SP Doc ..." (D39).
  // The curriculum first, since "SP Cur Doc" also contains "Doc".
  { match: /\bSP Cur(riculum)? Doc\b/i, kind: "curriculum_document" },
  // "SP Curr - Recognition of Prior Learning Advisor.pdf" (SP-260508).
  { match: /\bSP Curr?(iculum)?\b(?! Doc)/i, kind: "curriculum_document" },
  { match: /\bSP Doc\b|skills program+e document/i, kind: "qualification_document" },
  { match: /qualification\s*document/i, kind: "qualification_document" },
  // "SAQA 118709.pdf": the SAQA registration, named by its ID (17 November 2026).
  { match: /\bSAQA\s*(?:ID\s*)?\d{5,6}\b/i, kind: "qualification_document" },
  // Spaces optional and "Specifications" plural, as the QCTO's own files have
  // them: "CommercialCleaner-ExternalAssessmentSpecificationsDocument.pdf".
  { match: /assessment\s*specifications?/i, kind: "assessment_specification" },
  // "118706 EISA Document.pdf", as the QCTO's download is named: the
  // specification of the external assessment, not a summative paper
  // (16 December 2026, the programme studio's first folder).
  { match: /\bEISA\s*doc(ument)?\b/i, kind: "assessment_specification" },
  { match: /curriculum\s*document/i, kind: "curriculum_document" },
  /*
   * "Alignment" alone, because that is what a provider calls it. Curiosa
   * name theirs "CA - 121151 - KM PM ELO Alignment.docx", and requiring the
   * word "matrix" left the one document that drives coverage filed as
   * "other" - so every topic element would have shown nothing covering it
   * while the answer sat in the same folder.
   */
  { match: /\balignment\b/i, kind: "alignment_matrix" },
  { match: /theory guide/i, kind: "theory_guide" },
  { match: /learner handbook/i, kind: "learner_handbook" },
  // The instructional designer's naming convention (D133): "CF 118706
  // Handbook" is the learner handbook; "CF 118706 Learning Programme Matrix"
  // maps resources to modules for staff, so it is a programme guide, which
  // learners do not see.
  { match: /\bhandbook\b/i, kind: "learner_handbook" },
  { match: /learning\s*programme\s*matrix/i, kind: "learning_programme_guide" },
  /*
   * Abbreviated names, which is how a provider actually files these.
   *
   * Curiosa's own 121151 folder names them "CA 121151 SU1 WB1.docx" and
   * "CA 121151 SU1 SA1 V1 AG.docx" - workbook one, summative assessment one
   * version one, answer guide. None of the spelled-out rules matched, so 66 of
   * their 81 files landed as "other".
   *
   * That was not a tidiness problem. A workbook memorandum, a summative
   * memorandum and a summative assessment are withheld from anybody without
   * the permission to assess; "other" is not. Filing an answer guide as
   * "other" publishes it to the learners it is the answer key for.
   *
   * The memo rules come first deliberately: "WB1 AG" contains "WB1", so the
   * plain rule would claim it and the answer guide would be filed as the
   * workbook. [^/] keeps a match inside one filename rather than letting it
   * run across a folder path.
   */
  { match: /\bWB\s?\d[^/]*\b(AG|memo)\b/i, kind: "workbook_memorandum" },
  { match: /\bSA\s?\d[^/]*\b(AG|memo)\b/i, kind: "summative_memorandum" },
  /*
   * The rest of the naming convention (16 December 2026, the programme
   * studio): "CF 118706 Mock EISA AG" and "CF 118706 Mock EISA", the rehearsal
   * paper and its guide, withheld as summative material; "CF 118706 SU1 FP3",
   * the facilitation plan for lecture 3; "CF 118706 SU1 HO2", a handout
   * learners keep (job aids and reading lists), taught from as a guide is.
   */
  { match: /\bmock\s*EISA\b[^/]*\b(AG|memo)\b/i, kind: "summative_memorandum" },
  // A skills programme's FISA from the studio (D144, 18 December 2026):
  // "CF SP-220320 FISA V1 Part 1 AG" is the assessor guide, withheld; without
  // this the later FISA rule filed it as the candidate's paper.
  { match: /\bFISA\b[^/]*\b(AG|memo)\b/i, kind: "summative_memorandum" },
  { match: /\bmock\s*EISA\b/i, kind: "summative_assessment" },
  { match: /\bFP\s?\d+\b|\bFP template\b/i, kind: "facilitation_plan" },
  { match: /\bHO\s?\d+\b/i, kind: "theory_guide" },
  /*
   * The SP-260508 folder (17 November 2026): "Summative_Assessor_Guide_1_
   * Governance_Research_Policy.docx" and "FISA_3_Assessor_Guide_Memo_Rubric
   * .docx". Both hold the answers, so both are memoranda and withheld from
   * learners; the first was read as a summative assessment and the second as
   * "other", which learners can open. An assessor guide of any kind is
   * treated as a memorandum: withholding one wrongly costs a click to
   * release, publishing one wrongly cannot be undone.
   */
  // "Assessor_Guide_Memo_Formative_Workbook_1.docx" (18 November 2026): a
  // workbook's guide, whichever way round the name has it.
  { match: /\b(assessor'?s? guide|memo|memorandum|marking guide)\b[^/]*\bworkbook\b|\bworkbook\b[^/]*\b(assessor'?s? guide|memo|memorandum|marking guide)\b/i, kind: "workbook_memorandum" },
  // "Formative_Assessor_Guide_Part_A.docx" (SP-220320, 23 November 2026): a
  // formative guide is a workbook's, though it never says "workbook". It was
  // filed as a summative guide, so no workbook found it.
  { match: /\bformative\b[^/]*\b(assessor'?s? guide|memo|memorandum|marking guide)\b|\b(assessor'?s? guide|memo|memorandum|marking guide)\b[^/]*\bformative\b/i, kind: "workbook_memorandum" },
  { match: /\b(summative|FISA)\b[^/]*\b(assessor guide|memo|memorandum|marking guide)\b/i, kind: "summative_memorandum" },
  { match: /\bassessor'?s? guide\b|\bmarking guide\b/i, kind: "summative_memorandum" },
  // A skills programme's Final Integrated Supervised Assessment: its
  // instrument, task brief and sample portfolio are summative material.
  { match: /\bFISA\b/i, kind: "summative_assessment" },
  { match: /workbook memo|memorandum.*workbook/i, kind: "workbook_memorandum" },
  { match: /workbook/i, kind: "workbook" },
  { match: /\bWB\s?\d/i, kind: "workbook" },
  { match: /summative memo/i, kind: "summative_memorandum" },
  { match: /summative/i, kind: "summative_assessment" },
  { match: /\bSA\s?\d/i, kind: "summative_assessment" },
  { match: /coach guide/i, kind: "workplace_coach_guide" },
  { match: /workplace agreement/i, kind: "workplace_agreement" },
  { match: /sign.?off/i, kind: "workplace_signoff" },
  { match: /learning programme guide|programme guide/i, kind: "learning_programme_guide" },
  { match: /facilitation plan/i, kind: "facilitation_plan" },
  { match: /rollout|roll.?out schedule/i, kind: "rollout_schedule" },
  { match: /induction/i, kind: "induction" },
  { match: /roadmap/i, kind: "learning_roadmap" },
  { match: /moderat(ion|or'?s?) report|fit.for.purpose/i, kind: "moderation_report" },
  // Slides for a topic ("RPL KM1 KT1.pptx") are taught from, as a theory
  // guide is.
  { match: /\.pptx?$/i, kind: "theory_guide" },
  /*
   * A topic's tools and templates: "RPL KM1 KT1 Practical Tools, Templates &
   * Assessment Rubrics.docx" (SP-260508, 17 November 2026). Learners work
   * from them, so they are taught from as a theory guide is. Answer guides
   * named "Rubric" are caught above as memoranda.
   */
  { match: /\b(practical tools|templates?|toolkit|tool kit)\b/i, kind: "theory_guide" },
  // "Learning Material Matrix": which material and equipment each topic uses.
  { match: /\b(material matrix|resource specification|learning material matrix)\b/i, kind: "learning_programme_guide" },
];

/**
 * Business documents, which go to the library rather than to a qualification.
 *
 * A QMS policy is not a programme document. It governs the provider, applies
 * across every qualification they offer, and belongs where an auditor looks
 * for policies - which is the library, not buried under one qualification.
 */
const LIBRARY_RULES: { match: RegExp; category: string }[] = [
  { match: /qms policy|quality management system|policy \d/i, category: "policy" },
  { match: /accreditation|sdp\d|qcto\//i, category: "accreditation" },
  { match: /learner agreement|contract/i, category: "contract" },
  { match: /paia|popia|b-bbee|tax clearance/i, category: "statutory" },
];

/**
 * The version a filename carries, as V1 or v2.
 *
 * Curiosa keep two versions of each summative assessment side by side - SA1 V1
 * and SA1 V2 - which is how a provider avoids handing the same paper to a
 * cohort twice. Without this they arrive as two documents of the same kind
 * with the same title and no way to tell them apart, which reads as a
 * duplicate upload.
 */
export function versionFromName(name: string): string | null {
  const match = name.match(/\bv\s?(\d{1,2})\b/i);
  return match ? `V${match[1]}` : null;
}

/** The study unit a filename names, as SU1, SU 1 or Study Unit 1. */
export function studyUnitFromName(name: string): string | null {
  const match = name.match(/\bSU\s?(\d{1,2})\b/i) ??
    name.match(/\bstudy unit\s+(\d{1,2})\b/i);
  return match ? `SU${match[1]}` : null;
}

/**
 * The study unit a sub-folder is named for: "SU2", "SU 2 Research", "Study
 * Unit 2", "Unit 2", "Part B" (job sheet D60 stage 2, 24 November 2026). A
 * provider who puts each unit's files in a folder of its own is giving the
 * clearest signal there is, and until now only the file's own name was read.
 * Only the folder's name at its start counts, so "Learning Material" or
 * "Unit Standards" names no unit. The nearest folder to the file wins.
 */
export function studyUnitFromFolder(relativePath: string): string | null {
  const folders = relativePath.replace(/\\/g, "/").split("/").slice(0, -1).reverse();
  for (const folder of folders) {
    const name = folder.replace(/_/g, " ").trim();
    const number = /^(?:SU\s?|study\s+unit\s+|unit\s+)0?(\d{1,2})\b/i.exec(name);
    if (number) return `SU${Number(number[1])}`;
    const part = /^part\s+([A-Z])$/i.exec(name) ?? /^part\s+([A-Z])\s*[-–:]/i.exec(name);
    if (part) return `SU${part[1].toUpperCase().charCodeAt(0) - 64}`;
  }
  return null;
}

export function classifyDocument(
  relativePath: string,
  filename: string,
  bytes: number,
): PlannedDocument {
  // Underscores read as spaces: "Summative_Assessor_Guide_1" is "Summative
  // Assessor Guide 1" to whoever named it, and an underscore is a word
  // character, so no rule with \b or a space in it could match it.
  const haystack = `${relativePath} ${filename}`.replace(/_/g, " ");

  for (const rule of LIBRARY_RULES) {
    if (rule.match.test(haystack)) {
      return {
        path: relativePath,
        filename,
        bytes,
        target: "library",
        kind: null,
        category: rule.category,
        studyUnitCode: null,
        title: cleanTitle(filename),
        version: null,
        because: `Matched "${rule.match.source}": a provider-wide document, filed in the document library.`,
      };
    }
  }

  for (const rule of DOCUMENT_RULES) {
    if (rule.match.test(haystack)) {
      const named = studyUnitFromName(filename);
      // The programme's own documents belong to the whole programme, whatever
      // folder they sit in.
      const fromFolder = named || PROGRAMME_KINDS.has(rule.kind) ? null : studyUnitFromFolder(relativePath);
      const unit = named ?? fromFolder;
      const recognised = `Recognised as ${/^[aeiou]/.test(rule.kind) ? "an" : "a"} ${rule.kind.replace(/_/g, " ")}`;
      return {
        path: relativePath,
        filename,
        bytes,
        target: unit ? "study_unit" : "qualification",
        kind: rule.kind,
        category: null,
        studyUnitCode: unit,
        title: cleanTitle(filename),
        version: versionFromName(filename),
        because: named
          ? `${recognised} and the filename names ${named}.`
          : fromFolder
            ? `${recognised}, in a folder named for ${fromFolder}.`
            : `${recognised}.`,
        ...(named ? { source: "name" as const } : fromFolder ? { source: "folder" as const } : {}),
      };
    }
  }

  return {
    path: relativePath,
    filename,
    bytes,
    target: "qualification",
    kind: "other",
    category: null,
    studyUnitCode: studyUnitFromName(filename) ?? studyUnitFromFolder(relativePath),
    title: cleanTitle(filename),
    version: null,
    because:
      "Not recognised by name. Filed against the qualification as 'other'. Change it after import.",
  };
}

/** A programme's own documents: never placed in a study unit by their folder. */
const PROGRAMME_KINDS = new Set([
  "qualification_document",
  "curriculum_document",
  "assessment_specification",
  "alignment_matrix",
  "rollout_schedule",
  "learning_programme_guide",
]);

/** A filename without its extension, its SAQA prefix, or its underscores. */
function cleanTitle(filename: string): string {
  return filename
    .replace(new RegExp(`${extname(filename)}$`), "")
    .replace(/^\d{5,6}\s*[-\s]*/, "")
    .replace(/[_]+/g, " ")
    .trim();
}

// ---------------------------------------------------------------------------
// The structured path
// ---------------------------------------------------------------------------

type Blueprint = {
  meta?: Record<string, unknown>;
  purpose?: string;
  knowledge_modules?: RawModule[];
  practical_modules?: RawModule[];
  workplace_modules?: RawModule[];
  anomalies?: unknown[];
  corrections?: unknown[];
};

type RawModule = {
  code?: string;
  short?: string;
  title?: string;
  credits?: number;
  topics?: RawTopic[];
  skills?: RawTopic[];
  experiences?: RawTopic[];
};

type RawTopic = {
  code?: string;
  title?: string;
  elements?: unknown;
  criteria?: unknown;
  activities?: unknown;
  knowledge?: unknown;
  [key: string]: unknown;
};

/** Anything the blueprint offers as a list of strings, however it names it. */
function strings(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) =>
      typeof item === "string"
        ? item
        : item && typeof item === "object" && "description" in item
          ? String((item as { description: unknown }).description)
          : item && typeof item === "object" && "text" in item
            ? String((item as { text: unknown }).text)
            : "",
    )
    .map((item) => item.trim())
    .filter(Boolean);
}

function plannedModules(
  raw: RawModule[] | undefined,
  component: PlannedModule["component"],
): PlannedModule[] {
  return (raw ?? []).map((module) => {
    // Knowledge modules carry topics, practical ones skills, workplace ones
    // experiences. The same shape under three names, because the framework
    // names them three ways and the blueprint follows the framework.
    const groups = module.topics ?? module.skills ?? module.experiences ?? [];

    return {
      component,
      code: module.code ?? module.short ?? "",
      title: module.title ?? "",
      credits: typeof module.credits === "number" ? module.credits : null,
      topics: groups.map((group) => ({
        code: group.code ?? null,
        title: group.title ?? "",
        elements: [
          ...strings(group.elements),
          ...strings(group.activities),
          ...strings(group.knowledge),
        ],
        criteria: strings(group.criteria),
      })),
    };
  });
}

/**
 * Reads `_control/blueprint.json`, if the folder has one.
 *
 * Returns null rather than throwing on anything unexpected: a folder without a
 * blueprint is the ordinary case, not an error, and a malformed one should
 * fall through to the model rather than stop the import.
 */
export function readBlueprint(files: UploadedFile[]): IngestionPlan | null {
  const text = textOf(fileAt(files, "_control/blueprint.json"));
  if (!text) return null;

  let parsed: Blueprint;
  try {
    parsed = JSON.parse(text) as Blueprint;
  } catch {
    return null;
  }

  const meta = parsed.meta ?? {};
  const modules = [
    ...plannedModules(parsed.knowledge_modules, "knowledge"),
    ...plannedModules(parsed.practical_modules, "practical"),
    ...plannedModules(parsed.workplace_modules, "workplace"),
  ].filter((module) => module.code && module.title);

  if (modules.length === 0) return null;

  const warnings: string[] = [
    "Read from the folder's blueprint.json. The structure below is exactly what that file says.",
  ];

  // The client's own build records what it could not reconcile. Surfacing it
  // is the whole reason it exists, and it would otherwise sit in a file nobody
  // opens.
  for (const entry of [
    ...(parsed.anomalies ?? []),
    ...(parsed.corrections ?? []),
  ]) {
    const text =
      typeof entry === "string"
        ? entry
        : entry && typeof entry === "object"
          ? Object.values(entry).filter(Boolean).join(" - ")
          : "";
    if (text) warnings.push(`From the programme build: ${text}`);
  }

  return {
    source: "blueprint",
    qualification: {
      title: String(meta.title ?? ""),
      saqaId: meta.saqa_id ? String(meta.saqa_id) : null,
      curriculumCode: meta.curriculum_code ? String(meta.curriculum_code) : null,
      nqfLevel: typeof meta.nqf_level === "number" ? meta.nqf_level : null,
      credits:
        typeof meta.credits_total === "number" ? meta.credits_total : null,
      purpose: parsed.purpose ?? null,
    },
    modules,
    studyUnits: [],
    documents: [],
    warnings,
  };
}

/**
 * Reads `_control/register.csv`, the manifest of every artefact.
 *
 * Where it exists, which study unit a document belongs to is a fact rather
 * than something guessed from a filename, and so is its version. Both are
 * things the client's own build recorded and that no amount of reading the
 * document would recover.
 */
export function readRegister(
  files: UploadedFile[],
): Map<string, { studyUnit: string | null; title: string; version: string | null }> {
  const found = new Map<
    string,
    { studyUnit: string | null; title: string; version: string | null }
  >();

  const text = textOf(fileAt(files, "_control/register.csv"));
  if (!text) return found;

  const lines = text.split(/\r?\n/).filter((line) => line.trim().length > 0);
  if (lines.length < 2) return found;

  const header = splitCsv(lines[0]).map((cell) => cell.trim().toLowerCase());
  const at = (name: string) => header.indexOf(name);
  const pathAt = at("path");
  const unitAt = at("study_unit");
  const titleAt = at("title");
  const versionAt = at("version");

  if (pathAt === -1) return found;

  for (const line of lines.slice(1)) {
    const cells = splitCsv(line);
    const path = (cells[pathAt] ?? "").trim().replace(/\\/g, "/");
    if (!path) continue;

    const unit = (cells[unitAt] ?? "").trim();
    found.set(path, {
      // "ALL" means it applies across the qualification rather than to a unit.
      studyUnit: unit && unit.toUpperCase() !== "ALL" ? unit : null,
      title: (cells[titleAt] ?? "").trim(),
      version: (cells[versionAt] ?? "").trim() || null,
    });
  }

  return found;
}

/** Enough CSV for a manifest: quoted cells with escaped quotes inside. */
function splitCsv(line: string): string[] {
  const cells: string[] = [];
  let current = "";
  let quoted = false;

  for (let index = 0; index < line.length; index += 1) {
    const character = line[index];

    if (quoted) {
      if (character === '"') {
        if (line[index + 1] === '"') {
          current += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        current += character;
      }
      continue;
    }

    if (character === '"') quoted = true;
    else if (character === ",") {
      cells.push(current);
      current = "";
    } else current += character;
  }

  cells.push(current);
  return cells;
}
