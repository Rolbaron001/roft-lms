import {
  ELEMENT_KINDS_BY_COMPONENT,
  type ElementKind,
} from "./curriculum-shape";

/**
 * Reading a curriculum document into a proposal.
 *
 * A curriculum document is written to a house style, and that style is regular
 * enough to read — but only within a component. The three read differently:
 *
 *   Knowledge  GUIDELINES FOR TOPICS, then topics carrying a percentage of the
 *              module, each with Topic Elements and Internal Assessment
 *              Criteria.
 *   Practical  GUIDELINES FOR PRACTICAL SKILLS, then a skill per PS code, each
 *              with Required Performance and Applied Knowledge, then criteria.
 *   Workplace  GUIDELINES FOR WORK EXPERIENCE, then an experience per WE code,
 *              each with Work Activities, Contextual Workplace Knowledge and
 *              Supporting Evidence — and no criteria at all, because a work
 *              experience module is evidenced by a signed logbook.
 *
 * Documents also differ between qualifications: 121150 numbers a module KM01
 * and 121151 numbers the same thing KM-01, and codes repeat between modules,
 * so KT0101 in KM01 is a different line from KT0101 in KM05. Everything here
 * is therefore scoped to the module it was found in.
 *
 * What comes out is a *proposal*, never a curriculum. Nothing is written from
 * it until somebody has read it against the document and said so. That is not
 * caution for its own sake: every question, lesson and assessor decision
 * downstream references these codes, so a mis-parse propagates silently into
 * all of it, and a person reading two columns side by side catches in a minute
 * what no heuristic here will.
 *
 * So this under-claims deliberately. A line that does not fit is reported as
 * unread rather than guessed at, because a visible gap gets fixed and a
 * confident wrong answer does not.
 */

export type ParsedElement = {
  code: string;
  kind: ElementKind;
  description: string;
};

export type ParsedTopic = {
  code: string;
  title: string;
  weightPercent: number | null;
  elements: ParsedElement[];
  criteria: { code: string; description: string }[];
  /** The document has a criteria heading under this topic, so finding none is a fault of the reading. */
  criteriaAnnounced?: boolean;
};

export type ParsedModule = {
  code: string;
  component: "knowledge" | "practical" | "workplace";
  title: string;
  credits: number | null;
  nqfLevel: number | null;
  topics: ParsedTopic[];
  /**
   * The document gives this module one list of criteria for all its topics
   * together, not one under each. They are held by the topic the list's own
   * codes name; the module's other topics are not missing theirs.
   */
  criteriaForWholeModule?: boolean;
  /** Other codes the document's lists give this same module. */
  alsoListedAs?: string[];
};

/**
 * What the front matter of a curriculum document says about the qualification
 * itself, as opposed to about its modules.
 *
 * Every field is optional. A document that states none of them is still worth
 * reading for its modules, and a blank field on the confirmation screen is a
 * box somebody types into — which is exactly what they would have done anyway.
 */
export type ParsedQualification = {
  title: string | null;
  /** The curriculum code the document prints, e.g. 441601-001-00-00. */
  curriculumCode: string | null;
  nqfLevel: number | null;
  totalCredits: number | null;
};

export type ParsedCurriculum = {
  /**
   * Never guessed at from the modules. A qualification created with a title
   * inferred from its first module would be wrong in a way nobody would think
   * to check.
   */
  qualification: ParsedQualification;
  modules: ParsedModule[];
  /**
   * Things worth a person's eye. Never fatal: a document that parses partly is
   * a better starting point than an empty form, so long as what was missed is
   * said out loud.
   */
  notes: string[];
};

type Component = ParsedModule["component"];

const COMPONENT_BY_PREFIX: Record<string, Component> = {
  KM: "knowledge",
  PM: "practical",
  WM: "workplace",
};

/**
 * A module header, in either convention:
 *   441601-001-00- KM01, Introduction to Organisations..., NQF Level 5, Credits 12.
 *   242303-001-00-KM-01, Creating and Implementing..., NQF Level 6, Credits 8.
 *
 * The qualification code in front varies and is skipped rather than matched:
 * documents put a bullet, a repeated code, or nothing at all there.
 */
const MODULE_HEADER =
  /^(?:[\d\-.:()\s]{0,40})?(KM|PM|WM)[\s\-]?(\d{2})(?!\d)[,.:]?\s+(.+)$/i;

/**
 * Level and credits are read separately from the header line rather than being
 * required by it.
 *
 * They used to be part of the pattern above, which meant a document that wrote
 * "Credit Value 12" instead of "Credits 12", or carried the credits in a table
 * column that extracts onto its own line, matched nothing at all — not a
 * module with a missing field, but no modules whatsoever, and therefore no
 * topics and no assessment criteria either. One word of house style decided
 * whether the whole curriculum could be read.
 *
 * They are optional here. What a module is missing is reported for the
 * reviewer to fill in; it is not grounds for pretending the module is absent.
 */
/**
 * "Cr" is included because Commercial Cleaner uses it throughout: every one of
 * its twenty-two module headers reads "NQF level 1, Cr 6". Without it the
 * document imported with credits on exactly one module out of twenty-two - the
 * one that happened to spell the word out - and a qualification worth 120
 * credits recorded five.
 */
// "NQF 4, Credits 3" without the word is SP-250805's.
const LEVEL_ANYWHERE = /\bNQF\s*(?:Level)?[:\s\-]*(\d{1,2})\b/i;
/*
 * The second form, "NQF Level 7, 10 Credits", is how the QCTO's 2021 skills
 * programme template writes its module list (SP-260508, 17 November 2026).
 * Only after a comma or bracket, so that "NQF Level 6 Credits 8" is not read
 * as six credits.
 */
const CREDITS_ANYWHERE =
  /\b(?:Credits?(?:\s*Value)?|Cr)[:\s\-]*(\d{1,3})\b|[,;(]\s*(\d{1,3})\s*Credits?\b/i;

/** Where a title stops and the header's other fields begin. */
const TITLE_ENDS_AT =
  /[,.;]?\s*(?:NQF\s*(?:Level|\d)|Credits?(?:\s*Value)?|Cr\b)/i;

/**
 * The front-matter table every curriculum document opens with:
 *
 *   Curriculum Code | Qualification Title | NQF Level
 *   441601-001-00-00  Higher Occupational Certificate:
 *                     Human Resource Management
 *                     Administrator
 *   5
 *
 * The cells arrive as separate lines because that is how a table extracts, so
 * the code line starts the title and the bare digit ends it.
 */
const FRONT_MATTER_HEADER = /Curriculum (?:Code|Title)/i;

/** The cover's contact columns, which start where the title ends. */
const COVER_CONTACTS = /(?:^|\s+)(?:Name\s+E-?mail\b|Development\s+Quality\s+Partner\b|Quality\s+Partner\b|Development$).*$/i;
// Older curricula print it as nine digits with no dashes: "242402000" (97154).
const QUALIFICATION_CODE = /^([0-9]{5,6}-[0-9]{3}-[0-9]{2}(?:\s?-\s?[0-9]{2})?|[0-9]{9}(?!\s*-))[:.]?\s*(.*)$/;
const BARE_LEVEL = /^([1-9]|10)$/;
const QUALIFICATION_CREDITS =
  /Total number of credits for the qualification[:\s]+([0-9]{1,4})/i;
const COMPONENT_CREDITS =
  /Total number of credits for [^:]*Modules[:\s]+([0-9]{1,4})/gi;
/** Strips the boilerplate off a match so only the component name is left. */
const COMPONENT_CREDITS_LABEL =
  /Total number of credits for|Modules[:\s]+[0-9]{1,4}|\bthe\b/gi;

/** The running header repeated on every page, e.g. `441601-001-00-00-00 HRM Administrator 12`. */
const PAGE_HEADER = /^[\d-]{10,}:?\s+.*\s+\d{1,4}$/;

/** A table-of-contents line: a heading followed by dot leaders and a page number. */
const CONTENTS_LINE = /\.{4,}\s*\d{1,4}\s*$/;

/**
 * A coded line inside a topic. Two digits as well as four, because contextual
 * knowledge and supporting evidence are numbered WK01 and SE01.
 */
const CODED_LINE = /^([A-Z]{2,3}\d{2,4})[:.]?\s+(.*)$/;

/**
 * A four-digit code standing alone, its wording on the lines that follow.
 *
 * 121151 prints KM0401's fifth criterion as "IAC0105" on one line and
 * "Discuss the basic principles of the burden of proof..." on the next. The
 * coded-line pattern wanted text after the code, so the bare code was taken as
 * the end of IAC0104's description and the criterion disappeared into it.
 * Found on 26 September by comparing the platform against Curiosa's own
 * alignment matrix, which counted 112 published knowledge criteria to the
 * platform's 106.
 *
 * Four digits only: a two-digit code standing alone, such as a module's own
 * "KM04", is a reference, not an entry.
 */
const BARE_CODE = /^([A-Z]{2,3}\d{4})[:.]?$/;

/** The QCTO's own abbreviation for an internal assessment criterion. */
const CRITERION_CODE = /^IAC/i;

/**
 * The heading above the assessment criteria, whatever the document calls it.
 *
 * This one is worth naming on its own because getting it wrong is silent. The
 * pattern used to demand the word "Internal", and a document heading the same
 * column "Assessment Criteria" still yielded every module and every topic —
 * and not one criterion. A reader that finds nothing announces itself; a
 * reader that finds everything except the thing competence is judged against
 * looks like it worked.
 */
const CRITERIA_HEADING =
  /^(?:associated\s+)?(?:internal\s+|formative\s+)?assessment\s+criteri(?:a|on)\b/i;

/**
 * A criterion the document numbers instead of coding: "1 Explain the intent
 * of the NQF". 97154 numbers every one of its criteria this way, afresh under
 * each topic, and until 22 December 2026 none of them was read.
 */
const NUMBERED_ITEM = /^(\d{1,2})[.)]?\s+(\S.*)$/;

/** A criterion listed by its bullet alone, as `criteriaBullets` leaves it. */
const BULLETED = /^\u2022 \S/;

/** A topic's weight on a line of its own, under its criteria. */
const WEIGHT_LINE = /^\(?\s*weight(?:ing)?[:\s]*\d{1,3}\s*%\s*\)?$/i;

/**
 * The code for a criterion the document gives none: IAC, the topic's number
 * and its place in the list, which is how the QCTO codes the criteria it does
 * code. The topic's number keeps it unique in the module, as a summative's
 * "KM-01 IAC0201" needs.
 */
function criterionCode(topicCode: string, place: number): string {
  const topic = /(\d{2})$/.exec(topicCode)?.[1] ?? "01";
  return `IAC${topic}${String(place).padStart(2, "0")}`;
}

/**
 * A list bullet at the start of a line, and the space after it.
 *
 * Stripped before anything is matched. Every pattern here is anchored at the
 * start of a line, and a document that bullets its lists would otherwise match
 * none of them - which is exactly what SAQA 118709 did, importing ninety-two
 * topics and not one assessment criterion.
 *
 * Whitespace is taken with it. A bullet and an indent mean the same thing to a
 * reader looking for a code, and a document is free to use either.
 */
const LEADING_BULLET = /^[\u2022\u25AA\u27A2\u2713\u00B7\u2023\u25E6\u2043\u2219*-]?[ \u00A0\u2007\u202F]*/;

/** A line as the patterns below need to see it: no bullet, no indent. */
function bare(line: string): string {
  return line.replace(LEADING_BULLET, "");
}

/**
 * Numbering a document puts in front of its headings — "3.2 Applied
 * knowledge". Stripped before a heading is matched, so a house style that
 * numbers its sections reads the same as one that does not.
 */
const HEADING_NUMBER = /^(?:\d+(?:\.\d+)*[.)]?|\(?[a-z]\))\s+/;

/**
 * How each component is laid out. Keeping this as data rather than as branches
 * is what makes the three readable side by side — and what makes it obvious
 * that the workplace plan has no criteria entry, which is the domain rule
 * rather than an omission.
 */
const PLANS: Record<
  Component,
  {
    guidelines: RegExp;
    /**
     * Identifies a topic line, capturing code, title and optional percentage.
     * Absent when the topic prefix has to be read from the module itself.
     */
    topic?: RegExp;
    topicFromFirstCode?: boolean;
    sections: { heading: RegExp; collect: ElementKind | "criteria" }[];
  }
> = {
  knowledge: {
    guidelines: /^guidelines?\s+for\s+(?:the\s+)?topics?/i,
    // A knowledge topic is distinguished by the percentage of the module it
    // carries. Its prefix is not reliable: KM01 numbers its topics KM0101 and
    // KM05 numbers its topics KT0501, which is also an element prefix.
    //
    // The percentage is no longer required, only preferred: a document that
    // omits it used to lose two thirds of its topics and two thirds of its
    // criteria without saying so. When this pattern finds nothing, the module
    // is read again the way the other two components are read, by taking the
    // topic prefix from the module itself.
    topic: /^([A-Z]{2}\d{4})[:.]?\s+(.+?)\s*\((\d{1,3})\s*%\)\s*$/,
    sections: [
      { heading: /^topic\s+elements?\b/i, collect: "knowledge_topic" },
      { heading: CRITERIA_HEADING, collect: "criteria" },
    ],
  },
  practical: {
    guidelines: /^guidelines?\s+for\s+practical\s+skills?/i,
    // The two documents disagree about what PS means: in 121150 a PS code is
    // the skill itself, in 121151 it is an activity inside one. So the prefix
    // that means "topic" is read from each module rather than fixed here.
    topicFromFirstCode: true,
    sections: [
      {
        heading: /^(?:required\s+performance|(?:skills?\s+)?activities\s+that\s+must\s+be\s+mastered|practical\s+skills?\s+required)\b/i,
        collect: "practical_activity",
      },
      { heading: /^applied\s+knowledge\b/i, collect: "applied_knowledge" },
      { heading: CRITERIA_HEADING, collect: "criteria" },
    ],
  },
  workplace: {
    guidelines: /^guidelines?\s+for\s+work(?:place)?\s+experience/i,
    topicFromFirstCode: true,
    sections: [
      { heading: /^work\s+activities\b/i, collect: "work_activity" },
      {
        heading: /^contextual\s+workplace\s+knowledge\b/i,
        collect: "contextual_knowledge",
      },
      {
        heading: /^supporting\s+evidence\b/i,
        collect: "supporting_evidence",
      },
    ],
  },
};

/**
 * Lines that end a section without starting one. What follows belongs to the
 * module, not to the topic before it.
 */
const SECTION_END = new RegExp(
  "^(?:" +
    [
      "Provider Programme Approval Requirements",
      // 121151's own wording for the same section. Unseen until 26 September,
      // because the topic it follows, KM0403, was being read as empty; once
      // its criteria were recovered the last of them ran on into this heading.
      "Provider Accreditation Requirements",
      // The 2021 skills programme template's section after each module's
      // topics ("3.1.2 Criteria for accreditation", then "3.1.3 Exemptions").
      // Without it the last criterion of every module ran on into it.
      "Criteria for accreditation",
      // 118774's: "Provider Programme Accreditation Criteria".
      "(?:Provider )?Programme Accreditation Criteria",
      String.raw`Exemptions\s*$`,
      "Physical Requirements",
      "Human Resource Requirements",
      "Legal Requirements",
      "Purpose of the",
      "Knowledge Topics",
      "Skills included in the Module",
      "List of Experiences",
      "Total number of credits",
      /*
       * A numbered section of the curriculum itself - "4.4 SECTION 4D:
       * STATEMENT OF WORK EXPERIENCE". Matched on the heading, which has had
       * its number stripped, so what is recognised is the word.
       *
       * Without it, the last supporting-evidence line of the last work
       * experience module swallowed everything after it. On 121151 that
       * produced an element 571 characters long reading "Signed Off Logbook.
       * The following is a broad description of the work exposure that the
       * learner must have... 4.4 SECTION 4D: STATEMENT OF WORK EXPERIENCE
       * Curriculum Number 242303-001-00-00..." - document plumbing presented
       * on screen as something a learner must be taught.
       *
       * The running footer sitting between the two was already skipped as
       * furniture, which is right on its own and not enough: skipping keeps
       * collecting, so the heading after it still joined on.
       */
      String.raw`SECTION\s+\d`,
      // The QCTO's standard preamble to the work experience section. Prose
      // addressed to the provider, introducing what follows rather than
      // belonging to the list before it.
      "The following is a broad description of the work exposure",
      "List of Work Experience Module Specifications",
      // The statement-of-work-experience block, and its two label lines.
      "WORK EXPERIENCE MODULES INCLUDED IN THIS STATEMENT",
      String.raw`Curriculum (?:Number|Title)\b`,
      /*
       * Any pattern here that needs a backslash is written with String.raw,
       * and that is not a style choice. In an ordinary double-quoted string
       * "\s" is the letter s and "\b" is a backspace character, so a pattern
       * typed the obvious way silently becomes one that matches something
       * else - here, "SECTIONs+d" and a literal U+0008. It compiles, it runs,
       * and it quietly stops catching what it was added for.
       *
       * The plain strings above need no escapes and are left as they are.
       */
    ].join("|") +
    ")",
  "i",
);

/**
 * A line that carries no content: what a page does, rather than what it says.
 *
 * Every one of these was found appended to the end of a real description, not
 * reasoned about. A curriculum runs its elements across a page break, so the
 * running footer and the page number land in the middle of a list - and the
 * line after a coded one is taken as its continuation, because descriptions
 * genuinely do wrap. "Work flow 811201-000-00-000 COMMERCIAL CLEANER
 * -CURRICULUM 21" is what that produced, and nobody reading the imported
 * curriculum would know whether the document said it.
 *
 * Skipped rather than ended on. A page break interrupts a list without
 * finishing it, so what follows still belongs to the topic that was being
 * read.
 */
const FURNITURE = new RegExp(
  [
    // A page number alone on its line.
    "^[0-9]{1,4}$",
    // 118774's running header: "Curriculum_24240002 Occupational Certificate: ... 14".
    "^Curriculum_[0-9]{6,}",
    // The running header or footer: the qualification's own code, then its
    // name, with or without a page number after it.
    "^[0-9]{5,6}-[0-9]{3}-[0-9]{2}(?:-[0-9]{2,3})*\\b",
    // The weight restated under a topic, which belongs to the heading above.
    "^\\(\\s*weight[^)]*\\)\\s*$",
    /*
     * A footer ending in "Page 9 of 16".
     *
     * The rule above catches a footer that opens with the curriculum code,
     * which is how the full qualification documents print theirs. The skills
     * programme documents print a different one - "SP Cur Assessment
     * Practitioner 5 20 Page 9 of 16" - which begins with words, fell through,
     * and landed on the end of whatever element was being read when the page
     * broke. In SP220320 that gave AK0202 the description "Evidence collection
     * and reporting practices SP Cur Assessment Practitioner 5 20 Page 9 of
     * 16".
     *
     * Anchored at the end rather than the start, because what identifies this
     * kind of footer is the page count; what comes before it is whatever the
     * document happens to be called.
     */
    String.raw`\bPage\s+\d{1,4}\s+of\s+\d{1,4}\s*$`,
  ].join("|"),
  "i",
);

/**
 * Reads the qualification's own details out of the front matter.
 *
 * Deliberately conservative. The curriculum document does not carry a SAQA ID
 * at all — only the qualification document does — so that field is never
 * offered here rather than being filled with something that looks like one.
 */
export function parseQualificationDetails(lines: string[]): ParsedQualification {
  const result: ParsedQualification = {
    title: null,
    curriculumCode: null,
    nqfLevel: null,
    totalCredits: null,
  };

  // The table sits at the very top; looking further risks picking up a module
  // code from the summary list and calling it the qualification.
  const headerAt = lines
    .slice(0, 20)
    .findIndex((line) => FRONT_MATTER_HEADER.test(line));

  if (headerAt !== -1) {
    for (let index = headerAt; index < Math.min(headerAt + 12, lines.length); index++) {
      const match = QUALIFICATION_CODE.exec(lines[index]);
      if (!match) continue;

      result.curriculumCode = match[1].replace(/\s+/g, "");

      // The title runs from the rest of that line until a line that is just
      // the NQF level. Anything else on the way is a wrapped part of it.
      const parts = match[2] ? [match[2]] : [];
      // A narrow column cuts the code itself: "121907-001-00-" then "00" (118251).
      const cut = /^-?$/.test(match[2]) && /^\d{2}$/.test(lines[index + 1] ?? "");
      if (cut) {
        result.curriculumCode += `-${lines[index + 1]}`;
        parts.length = 0;
        index += 1;
      }
      for (let next = index + 1; next < Math.min(index + 8, lines.length); next++) {
        const level = BARE_LEVEL.exec(lines[next]);
        if (level) {
          result.nqfLevel = Number(level[1]);
          break;
        }
        // A skills programme's cover has no level line: the title would run
        // into the page footer and the table of contents (SP220320).
        if (/Page \d+ of \d+|^Table of contents?$|^SECTION \d|^Curriculum_\d/i.test(lines[next])) break;
        if (COVER_CONTACTS.test(lines[next]) && lines[next].replace(COVER_CONTACTS, "") === "") break;
        parts.push(lines[next]);
      }

      const title = parts.join(" ").replace(/\s{2,}/g, " ").replace(COVER_CONTACTS, "").replace(/\s+NQF\s+Level$/i, "").trim();
      if (title.length >= 3) result.title = title;
      break;
    }
  }

  /*
   * The QCTO's 2021 skills programme cover is a different table: "SKILLS
   * PROGRAMME ID | TITLE (DESCRIPTOR) | NQF LEVEL | CREDITS", then
   * "SP-260508 Recognition of Prior Learning" / "Advisor" / "7 60", then
   * "CURRICULUM CODE 900537-000-00-00" (SP-260508, 17 November 2026).
   */
  if (!result.curriculumCode) {
    const cover = lines.slice(0, 40);
    const code = cover.map((line) => /^CURRICULUM\s+CODE\s+(\d{5,6}-\d{3}-\d{2}(?:-\d{2})?)\b/i.exec(line)).find(Boolean);
    if (code) result.curriculumCode = code[1];
    const at = cover.findIndex((line) => /^SP-?\s?\d{5,}\s+\S/.test(line));
    if (at !== -1 && !result.title) {
      const parts = [cover[at].replace(/^SP-?\s?\d{5,}\s+/, "")];
      for (let next = at + 1; next < Math.min(at + 5, cover.length); next++) {
        if (/^CURRICULUM\s+CODE/i.test(cover[next])) break;
        parts.push(cover[next]);
      }
      // The level and credits end the title's last line, or have one of their
      // own: "Moderator 6 60" (SP-260321), "discipline 05 43" (SP-250708).
      const end = parts.findIndex((part) => /(?:^|\s)\d{1,2}\s+\d{1,4}$/.test(part));
      if (end !== -1) {
        const figures = /(?:^|\s)(\d{1,2})\s+(\d{1,4})$/.exec(parts[end])!;
        result.nqfLevel ??= Number(figures[1]);
        result.totalCredits ??= Number(figures[2]);
        parts[end] = parts[end].slice(0, figures.index);
        parts.length = end + 1;
      }
      const title = parts.join(" ").replace(/\s{2,}/g, " ").replace(COVER_CONTACTS, "").replace(/\s+NQF\s+Level$/i, "").trim();
      if (title.length >= 3) result.title = title;
    }
  }

  const stated = QUALIFICATION_CREDITS.exec(lines.join("\n"));
  if (stated) {
    result.totalCredits = Number(stated[1]);
  } else {
    /**
     * Not every document prints a qualification total, but all of them print
     * one per component. Adding those up is the document's own arithmetic
     * rather than an assumption of ours.
     *
     * Only the first of each, though. A curriculum that carries part
     * qualifications restates the three totals for every one of them: the
     * Commercial Cleaner document prints fifteen such lines, three for itself
     * and three for each of its four parts, and adding all of them made a
     * 120-credit qualification come out at 308. The first three are the
     * qualification's own, because a document states itself before it states
     * what is carved out of it.
     */
    const joined = lines.join("\n");
    COMPONENT_CREDITS.lastIndex = 0;
    const perComponent = new Map<string, number>();
    for (const match of joined.matchAll(COMPONENT_CREDITS)) {
      const component = match[0]
        .replace(COMPONENT_CREDITS_LABEL, "")
        .toLowerCase()
        .trim();
      if (perComponent.has(component)) continue;
      perComponent.set(component, Number(match[1]));
    }
    if (perComponent.size > 0) {
      result.totalCredits = [...perComponent.values()].reduce(
        (sum, credits) => sum + credits,
        0,
      );
    }
  }

  return result;
}

/**
 * Takes the bullets off a document's lines, in order, but leaves "\u2022 " on
 * criteria that carry no code: 91671 and 118774 list theirs by bullets alone,
 * and with the bullets gone nothing says where one ends and the next begins.
 */
function criteriaBullets(): (line: string) => string {
  let listing = false;
  return (line) => {
    const plain = line
      .replace(/^[•▪●◦‣·*]\s*/, "")
      .replace(/^[-–—]\s+/, "")
      .trim();
    const heading = plain.replace(HEADING_NUMBER, "");
    if (CRITERIA_HEADING.test(heading) && plain === line) {
      listing = true;
      return plain;
    }
    if (listing && (CODED_LINE.test(plain) || BARE_CODE.test(plain) || SECTION_END.test(heading) || /\b(?:K[MT]|PM|PS|WM|WE)-?\d{2}\b/.test(plain))) listing = false;
    return listing && plain && plain !== line ? `\u2022 ${plain}` : plain;
  };
}

/**
 * Codes written with stray spaces or a dropped hyphen, put in the one form the
 * rest of the document uses: "KM-03- KT01" (125144), "KM06-KT04" beside
 * "KM-06-KT04" (118766), "KM-06KT01" (118115), "IAC 0103" (118740). Read as
 * they stand, the first three are taken for a module heading or a second
 * topic, and the last for a run-on of the criterion before it. A document that
 * never writes the hyphenated form keeps its own.
 */
function mendCodes(hyphenated: boolean): (line: string) => string {
  return (line) => {
    const mended = line.replace(/^((?:\u2022 )?)(IAC|KT|PA|AK|WA|WK|SE)\s+(\d{4})\b/, "$1$2$3")
      // "PA-15-02" (104989).
      .replace(/^((?:\u2022 )?)(IAC|KT|PA|AK|WA|WK|SE)-(\d{2})-(\d{2})\b/, "$1$2$3$4");
    if (!hyphenated) return mended;
    return mended.replace(
      /^((?:\u2022 )?(?:\d+(?:\.\d+)*\.?\s+)?)(KM|PM|WM)\s*-?\s*(\d{2})\s*-?\s*(KT|PS|WE)\s*-?\s*(\d{2})(?!\d)/,
      "$1$2-$3-$4$5",
    );
  };
}

/** The line printed at the top of every page, over the QCTO's copyright line: "SP Managing Workplace Discipline 5 43". */
function runningHeads(lines: string[]): Set<string> {
  const count = new Map<string, number>();
  lines.forEach((line, i) => {
    if (line && /^©\s*Copyright/i.test(lines[i + 1] ?? "")) count.set(line, (count.get(line) ?? 0) + 1);
  });
  return new Set([...count].filter(([, times]) => times > 2).map(([line]) => line));
}

/** One reading of the modules: every heading of each code tried, the richest kept. */
function readModules(lines: string[], placed: Set<string>) {
  const candidates = findModuleHeaders(lines);
  const notes: string[] = [];
  reassignMisnumbered(candidates, lines, placed, notes);

  const boundaries = candidates.map((candidate) => candidate.index);

  // A module code appears several times: in the contents, in the summary list,
  // in the details, and — for work experience — again in the statement at the
  // back. The occurrence that matters is the one followed by actual content,
  // so each is tried and the richest kept, rather than assuming a position.
  const byCode = new Map<string, ParsedModule>();

  candidates.forEach((candidate, position) => {
    const from = candidate.index + 1;
    const to =
      position + 1 < boundaries.length ? boundaries[position + 1] : lines.length;

    const topics = parseTopics(
      lines.slice(from, to),
      candidate.entry.component,
      candidate.entry.code.slice(2),
      placed,
    );
    const parsed = { ...candidate.entry, topics };
    const existing = byCode.get(parsed.code);

    if (!existing) {
      byCode.set(parsed.code, parsed);
      return;
    }

    // The occurrences of a module carry different things. The one in the
    // contents states its credits and level and has no content beneath it;
    // the one in the body has every topic and often repeats neither. Choosing
    // one reading whole therefore threw away whatever the other one knew —
    // which is why a document could yield fifteen complete modules and three
    // sets of credits. Each field is taken from whichever reading has it.
    const richer = weight(parsed) > weight(existing) ? parsed : existing;
    const thinner = richer === parsed ? existing : parsed;
    // A topic only listed in the fuller reading and set out in the other
    // (SP-250710 sets PM-05-PS01 out above its module's own table).
    richer.topics = richer.topics.map((topic) => {
      const other = topic.elements.length + topic.criteria.length === 0 ? thinner.topics.find((one) => one.code === topic.code) : undefined;
      return other && other.elements.length + other.criteria.length > 0 ? { ...other, weightPercent: other.weightPercent ?? topic.weightPercent } : topic;
    });

    // The occurrence that heads the specification wins on credits and level,
    // and only falls back to the other when it states neither.
    //
    // These documents contradict themselves. In 121150 the two summary lists
    // give KM01 four credits and the header of its actual specification gives
    // twelve. The specification is the authority - a summary is a table of
    // contents that somebody forgot to update - so the reading with the
    // content beneath it is preferred. The fallback still matters, because
    // 121151 does the opposite: its summary states credits its body header
    // omits.
    // Two headings under one code that name different modules: the one with
    // the content is the module, and the other a slip in a list (118740 lists
    // "Internal controls", KM-03, as a second KM-02).
    const begins = (a: string, b: string) => b.toLowerCase().startsWith(a.toLowerCase());
    const named =
      weight(richer) === 0 ||
      !/[a-z]{3}/i.test(richer.title) ||
      sameTitle(parsed.title, existing.title) ||
      begins(parsed.title, existing.title) ||
      begins(existing.title, parsed.title);
    byCode.set(parsed.code, {
      ...richer,
      credits: richer.credits || thinner.credits,
      nqfLevel: richer.nqfLevel || thinner.nqfLevel,
      // A title truncated by a line break is a shorter title, not a better one.
      title: !named
        ? richer.title
        : parsed.title.length > existing.title.length
          ? parsed.title
          : existing.title,
    });
  });

  return { candidates, byCode, notes };
}

export function parseCurriculumText(text: string): ParsedCurriculum {
  const raw = text.split("\n").map((line) => line.replace(/\s+/g, " ").trim());
  const heads = runningHeads(raw);
  // A narrow table column cuts a module's code: "900465-000-00-KM-" over "02"
  // (SP-250804, whose KM-02 to KM-04 were read as part of KM-01).
  raw.forEach((line, i) => {
    if (!/\d-(?:KM|PM|WM)-?$/i.test(line) || !/^\d{2}$/.test(raw[i + 1] ?? "")) return;
    raw[i] = `${line}${raw[i + 1]}`;
    raw[i + 1] = "";
  });
  const lines = raw
    .filter((line) => !heads.has(line))
    // Bullets come off before anything is matched.
    //
    // Every pattern in this file is anchored to the start of a line, and a
    // skills programme curriculum bullets almost everything: its topic
    // elements, its internal assessment criteria, its module lists. With the
    // bullet still attached none of them matched, so the document parsed with
    // its modules found, every element and criterion missing, and no problem
    // reported - because nothing in the parser knew to expect any.
    //
    // Only characters that never begin a code, and only when followed by
    // space. A bare hyphen is left alone: a wrapped line can begin with one.
    //
    // The one exception is a criterion with no code, where the bullet is all
    // that says a new one starts (criteriaBullets).
    .map(criteriaBullets())
    /*
     * The QCTO's 2021 skills programme template writes every module and topic
     * code in full: "900537-000-00-KM-01-KT01: Introduction to RPL (15%)".
     * A line opening with the curriculum code is otherwise the running page
     * header and skipped, so every topic of SP-260508 was skipped and its
     * elements (KT0101 and on) read as topics in their place. Found 17
     * November 2026. The curriculum code is taken off where a module code
     * follows it, which leaves "KM-01-KT01", a form already read.
     */
    // 118774 prints one topic's weight in front of the next topic's heading,
    // "(Weight 100%)KM-01-KT03: ...", which hid the heading.
    .map((line) => line.replace(/\(\s*weight[:\s]*\d{1,3}\s*%\s*\)\s*(?=(?:KM|PM|WM)-?\d{2}-)/i, ""))
    // Before a hyphen, a space or a comma: "900449-000-00-00 KM-01 Foundations
    // ..., Credits 3" ends in a figure and was thrown out as a page header, so
    // SP-250708 and SP-250804 lost most of their modules; 104989 writes
    // "242203000, WM-09, File statutory returns".
    .map((line) => line.replace(/^((?:\d{1,2}\.\s+)?)(?:\d{5,6}-\d{3}-\d{2}(?:-\d{2})?|\d{9}(?=,))[\s,\-]+(?=(?:KM|PM|WM)-?\d{2}\b)/i, "$1"))
    .map(mendCodes(/\b(?:KM|PM|WM)-\d{2}-(?:KT|PS|WE)\d{2}\b/.test(text)))
    .filter(
      (line) =>
        line.length > 0 &&
        !PAGE_HEADER.test(line) &&
        !CONTENTS_LINE.test(line) &&
        // The 2021 template's running header, "SP Curriculum: Recognition of
        // Prior Learning Advisor 7 60", over "©Copyright: QCTO Page 9 of 36".
        !/^SP\s+(?:Curriculum|Cur|Doc)\s*:/i.test(line) &&
        !/^©\s*Copyright/i.test(line),
    );

  let { candidates, byCode, notes } = readModules(lines, new Set());

  if (candidates.length === 0) {
    return {
      qualification: parseQualificationDetails(lines),
      modules: [],
      notes: [
        "No module headers were found. Either this is not a curriculum document, or its text could not be read. If it is a scan, compare it with the original.",
      ],
    };
  }

  // A second reading, only where topics the document names twice came out
  // empty: they may stand on another module's pages.
  const placed = topicsWithoutContent(byCode, lines);
  if (placed.size > 0) {
    ({ candidates, byCode, notes } = readModules(lines, placed));
    recoverTopics(byCode, lines, placed);
  }
  const modules: ParsedModule[] = [];

  // Matching a module code no longer requires the header to state a level and
  // credits, which is what lets an unfamiliar house style still be read. The
  // price is that a bare mention of a code could otherwise become a module
  // with nothing in it, so a candidate has to show something for itself:
  // either one of the header fields, or actual content underneath. A real
  // module always has one or the other; a stray reference has neither.
  for (const entry of byCode.values()) {
    if (
      entry.credits === 0 &&
      entry.nqfLevel === 0 &&
      entry.topics.length === 0
    ) {
      byCode.delete(entry.code);
    }
  }

  // A code a list gives, with nothing under it anywhere, whose title is another
  // module's: 91671 lists seven work experience modules and specifies six,
  // because one row repeats a title and pushes the rest on by one.
  for (const entry of byCode.values()) {
    if (weight(entry) > 0 || !entry.title) continue;
    const real = [...byCode.values()].find(
      (other) => other !== entry && other.component === entry.component && weight(other) > 0 && sameTitle(other.title, entry.title),
    );
    if (!real) continue;
    byCode.delete(entry.code);
    // A row of bare figures gives no level or credits in words: SP-260508 also
    // calls Conduct RPL another qualification's "242401-003-00-PM-07".
    if (!candidates.some((one) => one.entry.code === entry.code && one.stated)) continue;
    real.alsoListedAs = [...(real.alsoListedAs ?? []), entry.code];
    notes.push(`${entry.code}: the curriculum lists "${entry.title}" under this code and specifies it as ${real.code}. It is read as ${real.code}. Check the document.`);
  }

  // Every other code a list gives a module, kept so that a programme whose own
  // document uses the list's codes still finds it (SP-250710 lists Project
  // scope management as KM-03 and specifies it as KM-02).
  for (const entry of byCode.values()) {
    if (weight(entry) === 0) continue;
    const others = candidates
      .filter((one) => one.entry.code !== entry.code && one.entry.component === entry.component && sameTitle(one.entry.title, entry.title))
      .map((one) => one.entry.code);
    if (others.length) entry.alsoListedAs = [...new Set([...(entry.alsoListedAs ?? []), ...others])];
  }

  modules.push(...byCode.values());
  modules.sort((a, b) => a.code.localeCompare(b.code));

  notes.push(...creditsFromStructureTable(lines, modules));
  notes.push(...shareOutCriteria(modules));
  notes.push(...keepRepeatedCodes(modules));
  notes.push(...review(modules));

  return { qualification: parseQualificationDetails(lines), modules, notes };
}

/**
 * The curriculum structure table: "Number Title NQF Level Credits", then a row
 * per module ending in two bare figures, "242402000-KM-01 Introduction to
 * occupational training 4 4", a long title wrapping onto the next line. 97154
 * Occupational Trainer (19 December 2026) gives its credits only there and as
 * "NQF Level 4 (4)" in its contents, so every module read 0 credits except the
 * last of each kind, which took the "Total Knowledge Credits 48" beneath the
 * table. A module with no credits takes the table's; one whose credits are a
 * table total takes the table's; any other disagreement is reported, never
 * silently settled.
 */
function creditsFromStructureTable(lines: string[], modules: ParsedModule[]): string[] {
  const ROW = /^(?:\d+\s+)?(?:[\d\-.]{0,20}?-)?(KM|PM|WM)[\s\-]?(\d{2})(?!\d)\b.*?\s(\d{1,2})\s+(\d{1,3})\s*$/i;
  const table = new Map<string, { level: number; credits: number }>();
  const totals = new Set<number>();
  let inTable = false;
  lines.forEach((line, i) => {
    if (/Title\s+NQF\s*Level\s+Credits/i.test(line)) inTable = true;
    const total = /^Total\b.*\bCredits\s+(\d{1,3})\s*$/i.exec(line.trim());
    if (total) totals.add(Number(total[1]));
    if (!inTable) return;
    for (const candidate of [line.trim(), `${line.trim()} ${(lines[i + 1] ?? "").trim()}`]) {
      const row = ROW.exec(candidate);
      if (!row) continue;
      const code = `${row[1].toUpperCase()}${row[2]}`;
      if (!table.has(code)) table.set(code, { level: Number(row[3]), credits: Number(row[4]) });
      break;
    }
  });
  const notes: string[] = [];
  const key = (code: string) => code.replace(/[\s\-]/g, "").toUpperCase();
  for (const entry of modules) {
    const row = table.get(key(entry.code));
    if (!row || row.credits === 0) continue;
    if (!entry.nqfLevel) entry.nqfLevel = row.level;
    if (entry.credits === row.credits) continue;
    if (!entry.credits || totals.has(entry.credits)) entry.credits = row.credits;
    else notes.push(`${entry.code}: the curriculum structure table gives ${row.credits} credits; the module's own heading gives ${entry.credits}. ${entry.credits} is recorded; check which is right.`);
  }
  return notes;
}

/**
 * Criteria the document lists once, after all of a module's topics.
 *
 * The QCTO's 2021 skills programme template puts them in one section, "(d)
 * Internal Assessment Criteria (IAC) and Weight", so every one of them was
 * read as the last topic's and the topics before it had none (10 of
 * SP-260321's 14). Their codes say whose they are: IAC0201 is topic KT02's.
 * Where the list has one number throughout, the document gives the criteria
 * for the module as a whole, and that is recorded rather than reported as a
 * gap.
 */
function shareOutCriteria(modules: ParsedModule[]): string[] {
  const notes: string[] = [];
  const topicNumber = (code: string) => /(\d{2})$/.exec(code)?.[1];
  const group = (code: string) => /^IAC(\d{2})\d{2}$/i.exec(code)?.[1];
  for (const entry of modules) {
    if (entry.component === "workplace" || entry.topics.length < 2) continue;
    // Elements printed under the next topic, whose own code names an empty one
    // (118768 prints KT1001 to KT1004 under KM-01-KT11).
    for (const empty of entry.topics.filter((topic) => topic.elements.length === 0)) {
      const number = topicNumber(empty.code);
      for (const topic of entry.topics) {
        const theirs = topic.elements.filter((element) => /^(?:KT|PA|AK)(\d{2})\d{2}$/.exec(element.code)?.[1] === number);
        if (topic === empty || theirs.length === 0 || theirs.length === topic.elements.length) continue;
        empty.elements.push(...theirs);
        topic.elements = topic.elements.filter((element) => !theirs.includes(element));
      }
    }
    const holding = entry.topics.filter((topic) => topic.criteria.length > 0);
    if (holding.length !== 1 || holding[0] !== entry.topics[entry.topics.length - 1]) continue;
    const [last] = holding;
    const groups = new Set(last.criteria.map((criterion) => group(criterion.code)));
    const known = (number: string | undefined) => entry.topics.find((topic) => topicNumber(topic.code) === number);
    if (groups.size > 1) {
      const all = last.criteria;
      last.criteria = [];
      for (const criterion of all) (known(group(criterion.code)) ?? last).criteria.push(criterion);
      continue;
    }
    if (entry.topics.some((topic) => topic !== last && topic.criteriaAnnounced)) continue;
    const owner = known([...groups][0]) ?? last;
    if (owner !== last) {
      owner.criteria = last.criteria;
      last.criteria = [];
    }
    entry.criteriaForWholeModule = true;
    notes.push(`${entry.code}: the curriculum gives one list of assessment criteria for the whole module, not one for each topic. It is recorded under ${owner.code} and applies to all ${entry.topics.length} topics.`);
  }
  return notes;
}

/** How much content a reading of a module found, for choosing between readings. */
function weight(entry: ParsedModule): number {
  return entry.topics.reduce(
    (total, topic) => total + 1 + topic.elements.length + topic.criteria.length,
    0,
  );
}

function findModuleHeaders(lines: string[]) {
  /** stated: its level or credits are given in words, as a module list gives them. */
  const found: { index: number; stated: boolean; entry: ParsedModule }[] = [];

  lines.forEach((line, index) => {
    // Headers wrap: the title runs on and NQF Level lands on the next line, or
    // the one after. Joining is cheaper than a multi-line grammar.
    // It stops at the next module's own row, which is not this one's title.
    const next = lines.slice(index + 1, index + 5);
    const numberless = (text: string) => text.replace(/^\d{1,2}[.)]?\s+(?=(?:KM|PM|WM)-?\d{2}\b)/, "");
    // or at a new list item or heading; past two lines, only while the title
    // plainly runs on (118115's WM-02 takes four).
    const ends = next.findIndex(
      (text, at) => MODULE_HEADER.test(numberless(text)) || (at > 1 && (/^(?:\u2022|\d+(?:\.\d+)+\s)/.test(text) || /\.$/.test(next[at - 1]))),
    );
    const rest = ends === -1 ? next : next.slice(0, ends);
    const candidates = [line, ...rest.map((_, count) => [line, ...rest.slice(0, count + 1)].join(" "))];

    // The shortest candidate that matches is not the most informative one.
    // A header's code and title sit on the first line and its level and
    // credits wrap onto the next, so stopping at the first structural match
    // reads the module and misses both figures. Every candidate is tried, and
    // the first one that also carries a figure wins; the bare match is kept
    // only as what to fall back on.
    let best: {
      prefix: string;
      number: string;
      rawTitle: string;
      candidate: string;
      score: number;
    } | null = null;

    for (const candidate of candidates) {
      const match = MODULE_HEADER.exec(candidate);
      if (!match) continue;

      const [, prefix, number, rawTitle] = match;

      // Scored rather than taken on the first field found: these headers wrap
      // wherever the margin falls, and "NQF Level 6," at the end of one line
      // with "Credits 8." at the start of the next is ordinary. Stopping as
      // soon as either appeared read the level and lost the credits.
      const score =
        (LEVEL_ANYWHERE.test(candidate) ? 1 : 0) +
        (CREDITS_ANYWHERE.test(candidate) ? 1 : 0);

      if (!best || score > best.score) {
        best = { prefix, number, rawTitle, candidate, score };
      }
      if (score === 2) break;
    }

    if (!best) return;

    // The 2021 template's module table: "Project scope management. 6 8 Blended".
    const cells = /\s(\d{1,2})\s+(\d{1,3})\s+(?:Blended|Face|Online|Contact|Distance|Mixed)\b/i.exec(best.candidate);
    const level = LEVEL_ANYWHERE.exec(best.candidate) ?? cells;
    const credits = CREDITS_ANYWHERE.exec(best.candidate) ?? (cells ? [cells[0], cells[2]] : null);

    // The title runs until the first of the other fields, whichever that is.
    const end = best.rawTitle.search(TITLE_ENDS_AT);
    const title = cleanTitle(
      end === -1 ? best.rawTitle : best.rawTitle.slice(0, end),
    );

    found.push({
      index,
      stated: LEVEL_ANYWHERE.test(best.candidate) || CREDITS_ANYWHERE.test(best.candidate),
      entry: {
        code: `${best.prefix.toUpperCase()}${best.number}`,
        component: COMPONENT_BY_PREFIX[best.prefix.toUpperCase()],
        title,
        credits: credits ? Number(credits[1] ?? credits[2]) : 0,
        nqfLevel: level ? Number(level[1]) : 0,
        topics: [],
      },
    });
  });

  return found;
}

/** Topics, elements and criteria within one module's slice of the document. */
function parseTopics(
  lines: string[],
  component: Component,
  moduleNumber: string,
  placed: Set<string>,
): ParsedTopic[] {
  const plan = PLANS[component];

  // Everything before the guidelines heading is the module's purpose and a
  // summary list that repeats what the guidelines then set out in full.
  // Starting at the heading avoids reading every topic twice. When there is no
  // such heading the whole slice is read, which is worse but not nothing.
  const begin = lines.findIndex((line) => plan.guidelines.test(line));
  const body = begin === -1 ? lines : lines.slice(begin + 1);

  // The preferred pattern first. Where a component has one, it is the more
  // precise of the two — but precision that finds nothing is not precision,
  // so a module it cannot read is read again by taking the topic prefix from
  // the module's own first coded line. That fallback is how the practical and
  // workplace components have always worked; knowledge now shares it instead
  // of depending on every topic carrying a percentage.
  // A topic's code carries its module's number: KM04 numbers its topics
  // KM0401, and where a document switches letters it keeps the number, so
  // KM05's topics are KT0501. That number is the module's own answer to which
  // topics are its own, and it is the one thing these documents are
  // consistent about.
  //
  // Anchoring to it is what stops a topic being read into the wrong module.
  // Matching on shape alone — any two letters and four digits with a
  // percentage — let KM03's topics be collected under KM04, whose percentages
  // then came to 200%. Nothing about that reads as an error; it reads as a
  // module with nine topics.
  const ownNumber = new RegExp(
    `^([A-Z]{2}${moduleNumber}\\d{2})[:.]?\\s+(.+?)(?:\\s*\\((\\d{1,3})\\s*%\\))?\\s*$`,
  );

  // Two places to look, in order. Everything after the guidelines heading is
  // the module set out in full, and reading only that avoids taking the
  // summary list above it as a second set of topics.
  //
  // But a module with a single topic declares it above the heading and puts
  // its elements and criteria below — so looking only below found no topic at
  // all, and then attached that module's elements to whatever code came first,
  // which belonged to another module entirely. When the detail section yields
  // no topic, the whole module is searched instead.
  const regions = begin === -1 ? [lines] : [body, lines];

  // Whether a topic code has to carry this module's number is decided by the
  // document, not assumed. 121151 numbers KM04's topics KM0401 and up, so a
  // KT0301 found under KM04 is a neighbour's topic read across a boundary and
  // is dropped. 121150 numbers its practical topics in one sequence for the
  // whole qualification, so PM03's only topic is coded PM0101 — and dropping
  // that would empty the module on the strength of a house rule it never
  // agreed to.
  //
  // So the requirement is tried first and abandoned if it finds nothing
  // anywhere. Where the numbering is per-module it is a strong filter; where
  // it is not, it costs nothing.
  // A module copied from the one before it keeps that module's numbers in its
  // topic headings: 121152 heads KM-02's two topics KM0101 and KM0102. Looked
  // for only when no heading carries this module's number, and before its
  // elements (KT0201) are taken for topics.
  const copied = (): ParsedTopic[] => {
    if (!plan.topic || begin === -1) return [];
    const found = collectTopics(body, component, plan.topic, moduleNumber, placed);
    const numbers = new Set(found.map((topic) => /^KM(\d{2})\d{2}$/.exec(topic.code)?.[1]));
    if (found.length === 0 || numbers.size !== 1 || numbers.has(undefined)) return [];
    return found.map((topic) => ({ ...topic, code: `KM${moduleNumber}${topic.code.slice(-2)}` }));
  };

  for (const requireOwnNumber of [true, false]) {
    for (const region of regions) {
      // Most specific first. The percentage marks a knowledge topic exactly;
      // the module's own first coded line names the one prefix its topics
      // use; only when neither applies is the module number used alone, which
      // is loosest because a module's elements carry its number too — KM01's
      // topics are KM0101 and its elements KT0101, and only the prefix
      // separates them.
      const attempts = [
        PREFIXED_TOPIC,
        plan.topic,
        topicPatternFor(region),
        ownNumber,
      ].filter((pattern): pattern is RegExp => Boolean(pattern));

      for (const pattern of attempts) {
        if (pattern === ownNumber && requireOwnNumber) {
          const renumbered = copied();
          if (renumbered.length > 0) return renumbered;
        }
        const found = collectTopics(region, component, pattern, moduleNumber, placed);
        const topics = requireOwnNumber
          ? found.filter((topic) => belongsHere(topic.code, moduleNumber))
          : found;
        if (topics.length > 0) return topics;
      }
    }
  }

  // Without a first coded line there is nothing to anchor to, and guessing a
  // prefix here is how one document's activities become another's topics.
  return [];
}

/**
 * One entry per topic, where a document names the same topic twice.
 *
 * A skills programme curriculum lists its topics once as a summary under the
 * module's purpose and again as the numbered heading that carries the content.
 * Both match, so the same topic arrives twice: once empty, once full. Left
 * alone that doubles the topic count and puts the empty copy first, which is
 * the one every later reader would have used.
 *
 * The fuller copy wins rather than the later one. A document that happens to
 * put its detail first is then read correctly too, and "keep whichever one
 * actually has the content" needs no assumption about document order.
 */
function mergeRepeatedTopics(topics: ParsedTopic[]): ParsedTopic[] {
  const byCode = new Map<string, ParsedTopic>();
  const full = (entry: ParsedTopic) => entry.elements.length + entry.criteria.length > 0;

  // A topic set out under its neighbour's code: SP-250804 lists KM-02-KT02
  // Taxable income and heads it KM-02-KT01, which is Gross pay calculation.
  // The module's own list says which it is. The same where a listed topic is
  // set out under a code the list never gives (118251's PM-06-PS03).
  for (const topic of topics) {
    if (!full(topic)) continue;
    const others = topics.filter((one) => one !== topic && one.code === topic.code);
    if (others.some((one) => sameTitle(one.title, topic.title))) continue;
    if (others.length === 0 && !topics.some((one) => !full(one))) continue;
    const listedAs = [...new Set(topics.filter((one) => one.code !== topic.code && !full(one) && sameTitle(one.title, topic.title)).map((one) => one.code))];
    if (listedAs.length !== 1 || topics.some((one) => one.code === listedAs[0] && full(one))) continue;
    topic.code = listedAs[0];
  }

  for (const topic of topics) {
    const existing = byCode.get(topic.code);
    if (!existing) {
      byCode.set(topic.code, topic);
      continue;
    }

    const weigh = (entry: ParsedTopic) =>
      entry.elements.length + entry.criteria.length;

    if (weigh(topic) > weigh(existing)) {
      // Keep the title and weight already read, where the fuller copy lacks
      // them - a numbered heading sometimes wraps and loses its percentage.
      byCode.set(topic.code, {
        ...topic,
        title: topic.title || existing.title,
        weightPercent: topic.weightPercent ?? existing.weightPercent,
      });
    } else if (weigh(topic) === weigh(existing)) {
      byCode.set(topic.code, {
        ...existing,
        title: existing.title || topic.title,
        weightPercent: existing.weightPercent ?? topic.weightPercent,
      });
    }
  }

  return [...byCode.values()];
}

/**
 * A topic that carries its module's code in front of its own.
 *
 * Skills programme curriculum documents write topics as "KM-05-KT01: Title
 * (25%)" rather than the bare "KT0101" a full qualification's curriculum uses.
 * The bare form was the only one recognised, so a skills programme parsed with
 * its modules found and every topic, element and criterion missing - and
 * reported no problem, because nothing in the parser knew to expect any.
 *
 * Tried before the others because it is the most specific: a code that names
 * its own module cannot be mistaken for one belonging to another.
 *
 * The leading number is optional because the same topic appears twice in these
 * documents - once in a bulleted summary and again as a numbered heading like
 * "1.2.1. KM-05-KT01: ...". Both are matched and the duplicate is dropped
 * downstream by code.
 *
 * The percentage is optional too, and that is not a relaxation for its own
 * sake. A knowledge topic carries one - "KM-05-KT01: ... (25%)" - and a
 * practical or work experience topic does not: "PM-06-PS01: Prepare for
 * assessment". Requiring it read every practical module's *activities* as its
 * topics instead, which produced thirteen topics where the document has four.
 */
const PREFIXED_TOPIC =
  /^(?:\d+(?:\.\d+)*\.?\s+)?([A-Z]{2}-?\d{2}-[A-Z]{2}\d{2})[:.]?\s+(.+?)(?:[\s,]*\(?(?<![\d.])(\d{1,3})\s*\(?%\)?\)?[.:]?)?\s*$/;

/** The rest of a topic heading that wrapped before its percentage: "Proceedings 50 %". */
const WEIGHTED_REST = /^(?!\u2022|%|[A-Z]{2,3}-?\d{2})([A-Za-z(].{0,90}?|)[\s,]*\(?(?<![\d.])(\d{1,3})\s*\(?%\)?\)?[.:]?$/;

/**
 * Whether a topic code can belong to this module.
 *
 * A four-digit code carries its module's number in the middle two: KM0501 and
 * KT0501 are both KM05's, and KT0101 is not. Anything shaped differently is
 * accepted, because a document that numbers its topics some other way is not
 * thereby wrong — but a code that says plainly it belongs to module 01 is not
 * read into module 05 on the grounds that nothing better turned up.
 */
function belongsHere(code: string, moduleNumber: string): boolean {
  // "KM-05-KT01" says which module it belongs to in front of its own number,
  // and says it unambiguously. Checked first, because the four-digit rule
  // below would read the "05" out of the wrong half of it.
  const prefixed = /^[A-Z]{2}-?(\d{2})-[A-Z]{2}\d{2}$/.exec(code);
  if (prefixed) return prefixed[1] === moduleNumber;

  const parts = /^[A-Z]{2}(\d{2})\d{2}$/.exec(code);
  return !parts || parts[1] === moduleNumber;
}

/**
 * The code a topic line is really about.
 *
 * Detail headers get copied and half-edited: PM04's second topic is headed
 * "PM0101: PM0401 Coordinate the implementation of..." in a published QCTO
 * curriculum, where PM0101 is left over from another module and PM0401 is the
 * topic. Taking the first code drops the topic entirely once it is checked
 * against the module it sits in — so where the leading code belongs elsewhere
 * and the next one belongs here, the document's own second answer is used.
 */
function codeFor(
  code: string,
  title: string,
  moduleNumber: string,
): { code: string; title: string } {
  if (belongsHere(code, moduleNumber)) return { code, title };

  /*
   * A heading that names its module explicitly, and names the wrong one.
   *
   * SAQA 118709 heads KM-07's second topic "7.2.2 KM-02-KT02: Cleaning
   * methodologies of floor types (50%)": numbered 7.2.2, inside KM-07's
   * section, followed by KM-07's own elements and criteria. The module number
   * is a copying slip. Read as written, the topic was dropped for belonging
   * to KM-02, and its nine elements and criteria with it. The module slice
   * this is read from is bounded by KM-07's own header, so the explicit form
   * can only be this module's topic with its number misprinted.
   */
  const prefixed = /^([A-Z]{2})-?(\d{2})-([A-Z]{2}\d{2})$/.exec(code);
  if (prefixed && prefixed[2] !== moduleNumber) {
    return { code: `${prefixed[1]}-${moduleNumber}-${prefixed[3]}`, title };
  }

  const next = /^([A-Z]{2}\d{4})[:.]?\s+(.*)$/.exec(title);
  if (next && belongsHere(next[1], moduleNumber)) {
    return { code: next[1], title: next[2] };
  }

  return { code, title };
}

function collectTopics(
  body: string[],
  component: Component,
  pattern: RegExp,
  moduleNumber: string,
  placed: Set<string>,
): ParsedTopic[] {
  const plan = PLANS[component];
  const allowed = ELEMENT_KINDS_BY_COMPONENT[component] ?? [];

  const topics: ParsedTopic[] = [];
  let current: ParsedTopic | null = null;
  let collecting: ElementKind | "criteria" | null = null;
  // How this topic's criteria are listed where they carry no code of their own.
  let uncoded: "numbered" | "bulleted" | null = null;

  for (let index = 0; index < body.length; index++) {
    const line = bare(body[index]);

    // A topic header wraps as often as not: the title runs on and the
    // percentage lands on the next line. Matching only single lines silently
    // loses every topic in whole modules, which reads as the document being
    // empty rather than as the reader being wrong.
    let topic = pattern.exec(line);
    let consumed = 0;

    if (!topic) {
      for (let extra = 1; extra <= 2 && index + extra < body.length; extra++) {
        const joined = body
          .slice(index, index + extra + 1)
          .map(bare)
          .join(" ");
        const match = pattern.exec(joined);
        if (match) {
          topic = match;
          consumed = extra;
          break;
        }
      }
    }

    // Another module's own topic, set out here because its module has no heading
    // of its own. It ends what was being read; recoverTopics takes it up.
    if (topic && !belongsHere(topic[1], moduleNumber) && placed.has(topic[1])) {
      current = null;
      collecting = null;
      continue;
    }

    if (topic && pattern === PREFIXED_TOPIC && !topic[3] && consumed === 0) {
      const rest = WEIGHTED_REST.exec(bare(body[index + 1] ?? ""));
      if (rest) {
        topic[2] = `${topic[2]} ${rest[1]}`.trim();
        topic[3] = rest[2];
        consumed = 1;
      }
    }

    const resolved = topic ? codeFor(topic[1], topic[2], moduleNumber) : null;

    /*
     * A line shaped like a topic heading, inside one of this module's topics,
     * whose code belongs to another module, is content rather than a topic.
     *
     * 121151's KM0403 gives each topic element its own percentage: "KT0301
     * Definitions and terminology. (20%)". That is the exact shape of a
     * knowledge topic heading, so each element was read as a topic of its own,
     * then dropped for not belonging to module 04, and took the elements and
     * criteria after it with it. KM0403 arrived empty: six elements and five
     * criteria gone, and no note, because an empty topic reads as a document
     * that said nothing. Found on 26 September against Curiosa's alignment
     * matrix.
     *
     * Only while a topic of this module is open. A document that numbers its
     * topics in one sequence across modules, as 121150 does, never opens one
     * that "belongs", so nothing changes for it.
     */
    const contentNotTopic =
      resolved !== null &&
      current !== null &&
      belongsHere(current.code, moduleNumber) &&
      !belongsHere(resolved.code, moduleNumber);

    if (topic && resolved && !contentNotTopic) {
      current = {
        code: resolved.code,
        title: cleanTitle(stripRepeatedCode(resolved.title, resolved.code)),
        weightPercent: topic[3] ? Number(topic[3]) : null,
        elements: [],
        criteria: [],
      };
      topics.push(current);
      collecting = null;
      uncoded = null;
      index += consumed;
      continue;
    }

    if (!current) continue;

    /*
     * Criteria listed as 1, 2, 3 or by bullets alone. How the list starts
     * settles which it is, so a topic whose criteria are coded keeps its
     * numbers and bullets as part of their wording. Read before the headings:
     * "2 Assessment criteria are explained" is a criterion here, not a heading.
     */
    if (collecting === "criteria" && !CODED_LINE.test(line) && !BARE_CODE.test(line) && !FURNITURE.test(line)) {
      const place = current.criteria.length + 1;
      const numbered = uncoded !== "bulleted" && (uncoded || place === 1) ? NUMBERED_ITEM.exec(line) : null;
      const bulleted = uncoded !== "numbered" && (uncoded || place === 1) && BULLETED.test(body[index]);
      if (numbered && Number(numbered[1]) === place) {
        uncoded = "numbered";
        current.criteria.push({ code: criterionCode(current.code, place), description: numbered[2].trim() });
        continue;
      }
      if (bulleted) {
        uncoded = "bulleted";
        current.criteria.push({ code: criterionCode(current.code, place), description: line.replace(/^IAC\s?\d+[:.]?\s*/i, "").trim() });
        continue;
      }
    }

    const heading = line.replace(HEADING_NUMBER, "");
    const section = plan.sections.find((entry) => entry.heading.test(heading));
    if (section) {
      collecting = section.collect;
      if (collecting === "criteria") current.criteriaAnnounced = true;
      continue;
    }

    // Tested against the heading rather than the raw line, so a numbered
    // section - "4.4 SECTION 4D: STATEMENT OF WORK EXPERIENCE" - is recognised
    // by its words. No other pattern here begins with a digit, so none is
    // affected.
    if (SECTION_END.test(heading)) {
      collecting = null;
      continue;
    }

    // Skipped without touching what is being collected: a list interrupted by
    // a page break carries on afterwards.
    if (FURNITURE.test(line) || WEIGHT_LINE.test(line)) continue;

    const bareCode = CODED_LINE.test(line) ? null : BARE_CODE.exec(line);
    const coded: RegExpExecArray | [string, string, string] | null =
      CODED_LINE.exec(line) ?? (bareCode ? [bareCode[0], bareCode[1], ""] : null);

    /*
     * A topic that lists its content without announcing it.
     *
     * Most topics say "Topic elements to be covered include:" and then list
     * them. Some, in the same document, simply list them under the topic
     * heading - SAQA 118709 does it at KM-03-KT01 and five other places. With
     * nothing being collected those lines were dropped in silence, and the
     * note said the topic had nothing to teach when the document plainly
     * showed nine things.
     *
     * So a coded line directly under a topic heading is taken as its content.
     * The code says which half it belongs to: IAC is the QCTO's own
     * abbreviation for an internal assessment criterion, and everything else
     * under a topic is something to be taught. That is a reading of the
     * document's own convention rather than a guess - and it only applies
     * where no heading has been seen, so a document that does announce its
     * sections is unaffected.
     */
    /*
     * An IAC code is a criterion wherever it appears. SP-260508 heads its
     * criteria "(d) Internal Assessment Criteria (IAC) and Weight"; until the
     * lettering was stripped that heading went unrecognised, and every
     * criterion was filed as a topic element under the heading before it.
     */
    if (coded && CRITERION_CODE.test(coded[1]) && plan.sections.some((entry) => entry.collect === "criteria")) {
      collecting = "criteria";
    } else if (!collecting && coded && CRITERION_CODE.test(coded[1])) {
      collecting = "criteria";
    } else if (!collecting && coded) {
      const fallback = plan.sections.find(
        (entry) => entry.collect !== "criteria",
      );
      if (fallback) collecting = fallback.collect;
    }

    // A two-column page can print a topic's elements beneath its criteria
    // (118768 KM-05-KT02). Their own code says they are not criteria.
    if (collecting === "criteria" && coded) {
      const kind = ({ KT: "knowledge_topic", PA: "practical_activity", AK: "applied_knowledge" } as Record<string, ElementKind>)[coded[1].slice(0, 2)];
      if (kind && allowed.includes(kind) && coded[2]) {
        collecting = kind;
        current.elements.push({ code: coded[1], kind, description: coded[2].trim() });
        continue;
      }
    }

    if (!collecting) continue;

    if (coded) {
      const [, code, description] = coded;

      if (collecting === "criteria") {
        current.criteria.push({ code, description: description.trim() });
      } else if (allowed.includes(collecting)) {
        current.elements.push({
          code,
          kind: collecting,
          description: description.trim(),
        });
      }
      continue;
    }

    // Not a coded line, so it continues the one before it: descriptions wrap
    // across two and three lines, and bullet lists hang under a code.
    const target =
      collecting === "criteria" ? current.criteria : current.elements;
    const last = target[target.length - 1];
    if (last) last.description = `${last.description} ${line}`.trim();
  }

  /*
   * A table with a "% OF TIME TO BE SPENT" column (the QCTO's 2021 skills
   * programme template) ends every element and criterion with that figure:
   * "Definition and purpose of RPL. 15". It is a weight, not wording.
   */
  if (body.some((line) => /%\s*OF\s+TIME/i.test(line))) {
    const unweighted = (text: string) => text.replace(/\s+\d{1,3}\s*%?$/, "").trim();
    for (const topic of topics) {
      for (const element of topic.elements) element.description = unweighted(element.description);
      for (const criterion of topic.criteria) criterion.description = unweighted(criterion.description);
    }
  }

  return mergeRepeatedTopics(
    // The 2021 template prints an empty logbook under a practical module that
    // has no workplace part: "WM-01-WE01 SCOPE WORK EXPERIENCE DATE SIGNATURE".
    topics.filter((topic) => !/^SCOPE\s+WORK\s+EXPERIENCE\b/i.test(topic.title)),
  );
}

/**
 * Topics their own module lists, or its code names, that came out empty although
 * the document gives their code and title at least twice.
 */
function topicsWithoutContent(byCode: Map<string, ParsedModule>, lines: string[]): Set<string> {
  const titles = new Map<string, string[]>();
  for (const line of lines) {
    const topic = PREFIXED_TOPIC.exec(bare(line));
    if (topic) titles.set(topic[1], [...(titles.get(topic[1]) ?? []), topic[2]]);
  }
  const empty = (code: string) => {
    const entry = [...byCode.values()].find((one) => code.startsWith(one.code.slice(0, 2)) && belongsHere(code, one.code.slice(2)));
    if (!entry) return false;
    const held = entry.topics.find((topic) => topic.code === code);
    return held ? held.elements.length + held.criteria.length === 0 : entry.topics.length === 0;
  };
  return new Set(
    [...titles].filter(([code, given]) => given.some((one, i) => given.some((other, j) => j > i && sameTitle(one, other))) && empty(code)).map(([code]) => code),
  );
}

/**
 * Topics set out where their module has no heading: SP-250805 goes from PM-01
 * straight to PM-02-PS01. Each module still without a topic's content is
 * looked for by the topic's own code.
 */
function recoverTopics(byCode: Map<string, ParsedModule>, lines: string[], placed: Set<string>) {
  const starts = lines.flatMap((line, index) => {
    const topic = PREFIXED_TOPIC.exec(bare(line));
    return topic && placed.has(topic[1]) ? [{ index, code: topic[1] }] : [];
  });
  const full = (topic: ParsedTopic) => topic.elements.length + topic.criteria.length > 0;
  for (const entry of byCode.values()) {
    const number = entry.code.slice(2);
    for (const code of new Set(starts.map((start) => start.code))) {
      if (!code.startsWith(entry.code.slice(0, 2)) || !belongsHere(code, number)) continue;
      const held = entry.topics.find((topic) => topic.code === code);
      if (held && full(held)) continue;
      const readings = starts
        .filter((start) => start.code === code)
        .map((start) => {
          const after = lines.findIndex((line, at) => at > start.index && (MODULE_HEADER.test(line) || (PREFIXED_TOPIC.exec(bare(line))?.[1] ?? code) !== code));
          return collectTopics(lines.slice(start.index, after === -1 ? undefined : after), entry.component, PREFIXED_TOPIC, number, placed);
        })
        .flat()
        .filter((topic) => topic.code === code);
      const [best] = readings.sort((a, b) => b.elements.length + b.criteria.length - a.elements.length - a.criteria.length);
      if (!best || (held && !full(best))) continue;
      if (held) Object.assign(held, { elements: best.elements, criteria: best.criteria, criteriaAnnounced: best.criteriaAnnounced });
      else if (full(best)) entry.topics.push(best);
    }
    entry.topics.sort((a, b) => (/^(?:KM|PM|WM)-/.test(a.code) && /^(?:KM|PM|WM)-/.test(b.code) ? a.code.localeCompare(b.code) : 0));
  }
}

/** What a person should look at before accepting any of this. */
function review(modules: ParsedModule[]): string[] {
  const notes: string[] = [];

  for (const entry of modules) {
    if (entry.topics.length === 0) {
      notes.push(
        `${entry.code} was found but nothing under it was. Add its topics by hand, or check that page of the document.`,
      );
      continue;
    }

    const weighted = entry.topics.filter((t) => t.weightPercent !== null);
    const total = weighted.reduce((sum, t) => sum + (t.weightPercent ?? 0), 0);

    if (weighted.length === entry.topics.length && total !== 100) {
      notes.push(
        `${entry.code}: its topic percentages come to ${total}, not 100. This is what the document says: check it before accepting.`,
      );
    }

    for (const topic of entry.topics) {
      // A code printed with nothing after it (118768's KT1206). One such line
      // stopped the whole qualification from being created (24 December 2026).
      const blank = [...topic.elements, ...topic.criteria].filter((line) => !line.description.trim()).map((line) => line.code);
      if (blank.length) {
        topic.elements = topic.elements.filter((line) => line.description.trim());
        topic.criteria = topic.criteria.filter((line) => line.description.trim());
        notes.push(`${entry.code} / ${topic.code}: the curriculum document prints ${blank.join(", ")} with nothing after ${blank.length === 1 ? "it, so it is" : "them, so they are"} left out.`);
      }
      // SP250710 prints each criterion's weight after it, and the module's list
      // of equipment follows its last one: over 4,000 characters that no
      // qualification could be created with. A criterion ends at its weight.
      for (const criterion of topic.criteria) {
        const ended = criterion.description.length > 1000 ? /^(.{20,}?)\s+\d{1,3}\s?%\s/.exec(criterion.description) : null;
        if (ended) criterion.description = ended[1];
      }
      if (topic.elements.length === 0) {
        notes.push(`${entry.code} / ${topic.code}: nothing to teach was read.`);
      }
      if (entry.component !== "workplace" && topic.criteria.length === 0 && !entry.criteriaForWholeModule) {
        notes.push(
          topic.criteriaAnnounced
            ? `${entry.code} / ${topic.code}: no assessment criteria were read, though the document has a heading for them.`
            : `${entry.code} / ${topic.code}: no assessment criteria were read.`,
        );
      }
    }
  }

  return notes;
}

/**
 * The prefix that means "topic" in this module, taken from the first coded
 * line after the guidelines heading. That line is the first skill or the first
 * experience by construction, so its prefix is the module's own answer to a
 * question the documents answer inconsistently.
 */
function topicPatternFor(body: string[]): RegExp | null {
  for (const line of body) {
    const coded = CODED_LINE.exec(line);
    if (coded) {
      const prefix = coded[1].slice(0, 2);
      return new RegExp(`^(${prefix}${"\\d"}{2,4})[:.]?${"\\s"}+(.+)$`);
    }
  }
  return null;
}

/**
 * Some modules print the code twice: `PM0101: PM0101 Administer communications`.
 * The second one is not part of the title.
 */
function stripRepeatedCode(title: string, code: string): string {
  const rest = title.startsWith(code) ? title.slice(code.length).replace(/^[:.\s]+/, "") : title;
  // 118740 leaves another module's code in front: "KM-02-KT01: KM-08-KT01 Principles".
  return rest.replace(/^(?:KM|PM|WM)-\d{2}-[A-Z]{2}\d{2}[:.\s]+(?=\S)/, "");
}

/**
 * Every element and criterion kept, where the document gives two of them one
 * code (job sheet D58).
 *
 * A code has to be unique within its topic, because that is where the document
 * makes it unique and, since 16 September, where the platform does too. The
 * real documents still break it: 121150's first work experience module numbers
 * five different activities WA0201, and SP-220320's PM-06-PS02 lists PA0204
 * twice ("guidance on remedial" and "guidance on remediation"). Until 23
 * November only the first was stored and the rest were dropped, which broke
 * the rule that the platform records what a document says and reports the
 * disagreement. Now the second is stored as "PA0204 (2)", the third as
 * "PA0204 (3)", and the note names every one of them.
 *
 * Criteria are scoped to the topic as well, not the module. The QCTO's
 * documents do not agree with themselves: in 121151, PM03 numbers criteria
 * continuously across its module while PM01 restarts at IAC0101 under every
 * topic. Both are unambiguous on the page.
 */
function keepRepeatedCodes(modules: ParsedModule[]): string[] {
  const notes: string[] = [];

  for (const entry of modules) {
    for (const topic of entry.topics) {
      const noun =
        entry.component === "knowledge" ? "topic elements" : "activities";
      notes.push(
        ...renumberRepeats(topic.elements, `${entry.code} / ${topic.code}`, noun),
        ...renumberRepeats(topic.criteria, `${entry.code} / ${topic.code}`, "assessment criteria"),
      );
    }
  }

  return notes;
}

const COUNT_WORDS = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];

/** "a", "a and b", "a, b and c". */
function listed(items: string[]): string {
  return items.length <= 1
    ? (items[0] ?? "")
    : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

function renumberRepeats(
  items: { code: string; description: string }[],
  where: string,
  noun: string,
): string[] {
  const groups = new Map<string, { code: string; description: string }[]>();
  for (const item of items) {
    const group = groups.get(item.code) ?? [];
    group.push(item);
    groups.set(item.code, group);
  }

  const taken = new Set(items.map((item) => item.code));
  const notes: string[] = [];

  for (const [code, group] of groups) {
    if (group.length < 2) continue;

    const renamed: string[] = [];
    let suffix = 2;
    for (const item of group.slice(1)) {
      while (taken.has(`${code} (${suffix})`)) suffix += 1;
      item.code = `${code} (${suffix})`;
      taken.add(item.code);
      renamed.push(item.code);
      suffix += 1;
    }

    const quoted = group.map((item) => {
      const text = item.description.trim();
      return `"${text.length > 110 ? `${text.slice(0, 107).trimEnd()}...` : text}"`;
    });
    const howMany = COUNT_WORDS[group.length] ?? String(group.length);
    const kept = group.length === 2 ? "Both are kept" : `All ${howMany} are kept`;
    const stored =
      renamed.length === 1
        ? `the second is stored as ${renamed[0]}`
        : `the others are stored as ${listed(renamed)}`;

    notes.push(
      `${where}: the curriculum document gives ${howMany} ${noun} the same code, ${code}: ${listed(quoted)}. ${kept}; ${stored}. The curriculum document has a numbering slip here, which its author may wish to correct.`,
    );
  }

  return notes;
}

/** Trailing punctuation from the document's sentence style, not part of a title. */
function cleanTitle(value: string): string {
  return (
    value
      .trim()
      // The level, credits and mode of delivery that follow a title in the
      // 2021 template's module tables: "RPL implementation practices 7 10
      // Blended Learning".
      .replace(/\s+\d{1,2}\s+\d{1,3}(?:\s+(?:Blended|Face|Online|Contact|Distance|Work|Mixed)\b.*|\s+\d{1,3}\b.*)?$/i, "")
      // "... social and economic realities of South Africa, NQF" over "Level 5".
      .replace(/[,\s]+NQF$/i, "")
      // A bracket left open by a percentage on the next line, and the colon
      // 118768 puts between a code and its title.
      .replace(/[\s:]*\((?:\s*weight)?\s*$/i, "")
      .replace(/^[:\s]+/, "")
      .replace(/[.,;:]+$/, "")
      .trim()
  );
}

/** A title reduced to its letters and digits, for telling whether two name the same module. */
function titleKey(title: string): string {
  return title.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function sameTitle(a: string, b: string): boolean {
  const [x, y] = [titleKey(a), titleKey(b)];
  if (x.length < 8 || y.length < 8) return x === y && x.length > 0;
  return x === y || x.startsWith(y) || y.startsWith(x);
}

/**
 * A module specified under another module's code.
 *
 * Only where that code also heads another module's specification. Until 23
 * December 2026 any heading whose title matched another code was moved, and
 * lists that number their modules differently from the specifications emptied
 * eight modules across 104989, 118740, 121152, 121276 and 91671.
 *
 * SP-260508's curriculum lists "PM-02, Conduct RPL, NQF Level 7, 20 credits",
 * then heads that module's specification "900537-000-00-PM-01 Conduct RPL 7
 * 20" and codes its topics PM-01-PS01. Read by code, Conduct RPL's content
 * displaced PM-01's own and PM-02 came out empty (17 November 2026).
 *
 * A heading is moved only when its title matches no other heading of its own
 * code and matches exactly one other code's: then the document has said
 * twice which module this is, and once otherwise. The move is reported.
 */
function reassignMisnumbered(found: { index: number; stated: boolean; entry: ParsedModule }[], lines: string[], placed: Set<string>, notes: string[]) {
  const content = new Map(
    found.map((candidate, position) => [
      candidate,
      weight({
        ...candidate.entry,
        topics: parseTopics(lines.slice(candidate.index + 1, found[position + 1]?.index ?? lines.length), candidate.entry.component, candidate.entry.code.slice(2), placed),
      }),
    ]),
  );
  const named = (title: string) => /[a-z]{3}/i.test(title);
  const titlesByCode = new Map<string, string[]>();
  /** Codes the document lists with a level or credits: its own module list. */
  const listed = new Set<string>();
  for (const { entry, stated } of found) {
    if (entry.title && named(entry.title)) titlesByCode.set(entry.code, [...(titlesByCode.get(entry.code) ?? []), entry.title]);
    if (stated) listed.add(entry.code);
  }
  const reported = new Set<string>();
  for (const candidate of found) {
    const { code, title } = candidate.entry;
    if (!title || !named(title)) continue;
    const own = (titlesByCode.get(code) ?? []).filter((other) => other !== title);
    if (own.length === 0) continue;
    const contested = found.some(
      (other) => other !== candidate && other.entry.code === code && content.get(other)! > 0 && !sameTitle(other.entry.title, title),
    );
    if (!content.get(candidate) || !contested) continue;
    // A code the module list never gives (SP-260508 also calls Conduct RPL
    // "242401-003-00-PM-07", another qualification's) is not a candidate.
    const elsewhere = [...titlesByCode.entries()].filter(
      ([other, titles]) => other !== code && other.slice(0, 2) === code.slice(0, 2) && listed.has(other) && titles.some((one) => sameTitle(one, title)),
    );
    if (elsewhere.length !== 1) continue;
    const [target] = elsewhere[0];
    candidate.entry = { ...candidate.entry, code: target };
    const message = `The curriculum heads "${title}" as ${code} in one place; its module list gives it as ${target}. It is read as ${target}. Check the document.`;
    if (!reported.has(message)) {
      reported.add(message);
      notes.push(message);
    }
  }
}
