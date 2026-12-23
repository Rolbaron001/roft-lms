/**
 * Reading a QCTO Skills Programme Document (job sheet D39, 23 October 2026).
 *
 * An occupational skills programme is founded on two documents, not a full
 * qualification's three: the Skills Programme Document, which registers it
 * (its SP number, level, credits, duration, dates, modules, exit level
 * outcomes and how its FISA is run), and its own Curriculum Document. There is
 * no assessment specification, because a skills programme ends in a FISA the
 * provider sets and moderates rather than in an external EISA.
 *
 * Built against SP220320 Assessment Practitioner as the platform's PDF reader
 * returns it: a cover page of labelled fields, then "SKILLS PROGRAMME DETAILS"
 * numbered 1 to 13. Pure text in, fields out; it imports nothing, so it can be
 * tested on the published document directly.
 */

export type ParsedSkillsProgramme = {
  /** "SP-220320": the registration number, held where a SAQA ID would be. */
  spId: string | null;
  title: string | null;
  nqfLevel: number | null;
  totalCredits: number | null;
  durationDays: number | null;
  ofoCode: string | null;
  qualityPartner: string | null;
  relatedQualification: string | null;
  purpose: string | null;
  entryRequirements: string | null;
  startDate: Date | null;
  endDate: Date | null;
  lastEnrolmentDate: Date | null;
  lastAchievementDate: Date | null;
  /** As the document writes them, e.g. "242401001-KM-05". */
  moduleCodes: string[];
  exitLevelOutcomes: { number: number; description: string; criteria: string[] }[];
  notes: string[];
};

/** Whether this text is a Skills Programme Document rather than a SAQA qualification document. */
export function isSkillsProgrammeDocument(text: string): boolean {
  return /SKILLS\s+PROGRAMM?E\s+DOCUMENT/i.test(text) || /Skills\s+Programme\s+ID\s+SP-?\s?\d{5,}/i.test(text);
}

const DATE = /(\d{2})\/(\d{2})\/(\d{4})/;

/** "02/03/2022" is the second of March: South African documents write the day first. */
function day(match: RegExpMatchArray | null, at = 1): Date | null {
  if (!match) return null;
  const [d, m, y] = [Number(match[at]), Number(match[at + 1]), Number(match[at + 2])];
  if (!d || !m || !y || m > 12 || d > 31) return null;
  return new Date(Date.UTC(y, m - 1, d));
}

function number(value: string | undefined): number | null {
  const parsed = value ? Number(value) : NaN;
  return Number.isFinite(parsed) ? parsed : null;
}

/** The text of one numbered detail, up to the next number in sequence. */
function detail(lines: string[], index: number): string | null {
  const start = lines.findIndex((line) => new RegExp(`^${index}\\.\\s`).test(line));
  if (start === -1) return null;
  const end = lines.findIndex((line, at) => at > start && new RegExp(`^${index + 1}\\.\\s`).test(line));
  return lines
    .slice(start, end === -1 ? undefined : end)
    .join(" ")
    .replace(new RegExp(`^${index}\\.\\s*`), "")
    .replace(/\s+/g, " ")
    .trim();
}

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

/** "14 May 2026", as the 2021 template's cover writes its dates. */
function dayInWords(value: string | undefined): Date | null {
  const match = value ? /^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/.exec(value.trim()) : null;
  if (!match) return null;
  const month = MONTHS.indexOf(match[2].toLowerCase());
  if (month === -1) return null;
  return new Date(Date.UTC(Number(match[3]), month, Number(match[1])));
}

/** The lines under a heading, up to the first line matching `stop`. */
function under(lines: string[], heading: RegExp, stop: RegExp): string[] {
  const start = lines.findIndex((line) => heading.test(line));
  if (start === -1) return [];
  const end = lines.findIndex((line, at) => at > start && stop.test(line));
  return lines.slice(start + 1, end === -1 ? undefined : end);
}

const joined = (lines: string[]) => lines.join(" ").replace(/\s+/g, " ").trim() || null;

/**
 * The QCTO's 2021 Skills Programme Document template ("IN LINE WITH OQSF
 * POLICY (2021)"), found 17 November 2026 in SP-260508 Recognition of Prior
 * Learning Advisor. Its details are numbered sections (1.3 Title Descriptor,
 * 1.4 NQF Level, 1.5 Credits, 3 Purpose, 4 Entry Requirements, 6.1
 * Components, 7.x Exit Level Outcomes) where SP220320's are a numbered list 1
 * to 13, so the earlier reader found nothing and Heidi typed the details in.
 */
function parseOqsf2021(lines: string[], all: string): ParsedSkillsProgramme {
  const notes: string[] = [];
  const spId = /\bSP-?\s?(\d{5,})\b/.exec(all)?.[1];
  const firstNumber = (heading: RegExp, stop: RegExp) => number(/(\d+)/.exec(under(lines, heading, stop).join(" "))?.[1]);

  // The template's own instruction is sometimes left above the answer: "State
  // the Occupation, Specialisation, context or Skills Programme context".
  // SP-260321 answers on the heading's own line: "1.3 Title Descriptor: Moderator".
  const inline = lines.map((line) => /^1\.3\s+Title\s+Descriptor\s*:\s*(\S.*)$/i.exec(line)?.[1]).find(Boolean);
  const title = inline ?? joined(under(lines, /^1\.3\s+Title\s+Descriptor/i, /^1\.4\b/).filter((line) => !/^State\s+the\s+Occupation\b/i.test(line)));
  const nqfLevel = firstNumber(/^1\.4\s+NQF\s+Level/i, /^1\.5\b/);
  const totalCredits = firstNumber(/^1\.5\s+Credits/i, /^1\.6\b/);
  const qualityPartner = joined(under(lines, /^1\.8\.1\b/, /^1\.8\.2\b|^1\.9\b/));
  const ofoCode = /\b(\d{6})\s*:\s*[A-Z]/.exec(joined(under(lines, /^1\.1\.1\b/, /^1\.1\.2\b/)) ?? "")?.[1] ?? null;

  const purpose =
    joined(under(lines, /^3\.2\s/, /^3\.3\b|^4\.\s/)) ?? joined(under(lines, /^3\.\s+PURPOSE/i, /^4\.\s/));
  const entryRequirements = joined(under(lines, /^4\.\s+ENTRY\s+REQUIREMENTS/i, /^5\.\s/));

  // The cover: four headings, then the four dates in the same order.
  const cover = /START\s+DATE\s+END\s+DATE\s+LAST\s+DATE\s+FOR\s+ENROLMENT\s+LAST\s+DATE\s+FOR\s+ACH\w*\s+((?:\d{1,2}\s+[A-Za-z]+\s+\d{4}\s*){4})/i.exec(
    all.replace(/\s+/g, " "),
  );
  const dates = cover ? Array.from(cover[1].matchAll(/\d{1,2}\s+[A-Za-z]+\s+\d{4}/g)).map((one) => dayInWords(one[0])) : [];

  // The modules, as listed under 6.1 Components: "900537-000-00-KM-01".
  // "900449-000-00- KM-01" with a space, in SP-250708.
  const components = under(lines, /^6\.\s+RULES\s+OF\s+COMBINATION/i, /^7\.\s/).join(" ");
  const moduleCodes = [
    ...new Set(
      Array.from(components.matchAll(/\b(\d{6}-\d{3}-\d{2})(?:-\d{2})?-?\s*(KM|PM|WM)-?\s*(\d{2})\b/g)).map((match) => `${match[1]}-${match[2]}-${match[3]}`),
    ),
  ];

  // 7.1 Exit Level Outcomes (ELO) 1: the outcome, then its criteria as bullets
  // that run onto further lines.
  const exitLevelOutcomes: ParsedSkillsProgramme["exitLevelOutcomes"] = [];
  let current: (typeof exitLevelOutcomes)[number] | null = null;
  let inCriteria = false;
  for (const line of under(lines, /^7\.\s+EXIT\s+LEVEL\s+OUTCOMES/i, /^8\.\s/)) {
    const heading = /^7\.(\d+)\s+Exit\s+Level\s+Outcomes?\b/i.exec(line);
    if (heading) {
      current = { number: Number(heading[1]), description: "", criteria: [] };
      exitLevelOutcomes.push(current);
      inCriteria = false;
      continue;
    }
    if (!current) continue;
    if (/^Associated\s+Assessment\s+Criteria/i.test(line)) {
      inCriteria = true;
      continue;
    }
    const bullet = /^(?:o|•||-)\s+(.+)/.exec(line);
    if (inCriteria && bullet) current.criteria.push(bullet[1].trim());
    else if (inCriteria && current.criteria.length > 0) current.criteria[current.criteria.length - 1] += ` ${line}`;
    else if (!inCriteria) current.description = current.description ? `${current.description} ${line}` : line;
  }

  // The template prints room for more outcomes than a programme has: "7.3 Exit
  // Level Outcomes (ELO) 3:" over "N/A" (SP-250805).
  const outcomes = exitLevelOutcomes.filter((one) => !/^(?:N\/?A\.?)?$/i.test(one.description.trim()));

  if (!spId) notes.push("No Skills Programme ID (SP-number) was found. Enter it by hand.");
  if (outcomes.length === 0) notes.push("No Exit Level Outcomes were found in the Skills Programme Document.");
  for (const one of outcomes) if (one.criteria.length === 0) notes.push(`Exit Level Outcome ${one.number} has no associated assessment criteria. Check the document.`);
  if (moduleCodes.length === 0) notes.push("The Skills Programme Document lists no module codes under Rules of Combination.");

  return {
    spId: spId ? `SP-${spId}` : null,
    title,
    nqfLevel,
    totalCredits,
    durationDays: null,
    ofoCode,
    qualityPartner,
    relatedQualification: null,
    purpose,
    entryRequirements,
    startDate: dates[0] ?? null,
    endDate: dates[1] ?? null,
    lastEnrolmentDate: dates[2] ?? null,
    lastAchievementDate: dates[3] ?? null,
    moduleCodes,
    exitLevelOutcomes: outcomes,
    notes,
  };
}

export function parseSkillsProgrammeDocument(text: string): ParsedSkillsProgramme {
  const notes: string[] = [];
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    // Page footers ("SP Doc Assessment Practitioner 5 20 Page 2 of 6") break a
    // detail across pages; they are not part of any field.
    .filter((line) => line !== "" && !/Page \d+ of \d+$/.test(line))
    // The 2021 template's page header: "SP Doc: Recognition of Prior Learning
    // Advisor 7 60" over "©Copyright: QCTO".
    .filter((line) => !/^SP\s+(?:Doc|Curriculum)\s*:/i.test(line) && !/^©\s*Copyright/i.test(line))
    // Table of contents entries ("1.3 Title Descriptor: ........ 4") repeat
    // every heading with a page number, and would be read as the heading.
    .filter((line) => !/\.{5,}\s*\d*\s*$/.test(line));
  const all = lines.join("\n");

  if (lines.some((line) => /^1\.3\s+Title\s+Descriptor/i.test(line))) return parseOqsf2021(lines, all);

  const spRaw = /Skills\s+Programme\s+ID\s+(SP)-?\s?(\d{5,})/i.exec(all);
  const spId = spRaw ? `SP-${spRaw[2]}` : null;

  const title =
    /Skills\s+Programme\s+Title\s+(.+)/i.exec(all)?.[1]?.trim() ??
    /^1\.\s*Title\s+(.+)$/im.exec(all)?.[1]?.trim() ??
    null;

  const nqfLevel =
    number(/NQF\s+Level\s+(\d+)\s+Credits/i.exec(all)?.[1]) ?? number(/^3\.\s*NQF\s+Level\s+(\d+)/im.exec(all)?.[1]);
  const totalCredits =
    number(/Credits\s+(\d+)\s+Duration/i.exec(all)?.[1]) ?? number(/^5\.\s*Credits\s+(\d+)/im.exec(all)?.[1]);
  const durationDays =
    number(/Duration\s+in\s+days\s+(\d+)/i.exec(all)?.[1]) ?? number(/^4\.\s*Duration\s+(\d+)/im.exec(all)?.[1]);
  const ofoCode = /OFO\s+Code\s+(\d{6})/i.exec(all)?.[1] ?? null;
  const qualityPartner = /^6\.\s*Quality\s+Assuring\s+Body\s+(.+)$/im.exec(all)?.[1]?.trim() ?? null;

  const span = /Start\s+Date\s+End\s+Date\s+(\d{2})\/(\d{2})\/(\d{4})\s+(\d{2})\/(\d{2})\/(\d{4})/i.exec(all);
  const startDate = day(span, 1);
  const endDate = day(span, 4);
  const lastEnrolmentDate = day(new RegExp(`Last\\s+date\\s+for\\s+enrolment\\s+${DATE.source}`, "i").exec(all));
  const lastAchievementDate = day(new RegExp(`Last\\s+date\\s+for\\s+achievement\\s+${DATE.source}`, "i").exec(all));

  const relatedQualification =
    detail(lines, 8)
      ?.replace(/^Related\s+registered\s+qualification\/s\s*/i, "")
      .trim() || null;
  const purpose = detail(lines, 9)?.replace(/^Purpose\s*/i, "").trim() || null;
  const entryRequirements = detail(lines, 11)?.replace(/^Minimum\s+entry\s+requirements\s*/i, "").trim() || null;

  // The modules, as listed under Content: knowledge and application components.
  const content = detail(lines, 10) ?? all;
  const moduleCodes = [
    ...new Set(
      // "900045-000-00-KM-01" in SP-211007, which keeps its hyphens.
      Array.from(content.matchAll(/\b(\d{6}-?\d{3}(?:-\d{2})?)-((?:KM|PM|WM))-(\d{2})\b/g)).map(
        (match) => `${match[1].length > 10 ? match[1] : match[1].replace("-", "")}-${match[2]}-${match[3]}`,
      ),
    ),
  ];

  // Exit Level Outcomes, each followed by its Associated Assessment Criteria
  // written as "o" bullets that run onto further lines.
  const exitLevelOutcomes: ParsedSkillsProgramme["exitLevelOutcomes"] = [];
  const eloStart = lines.findIndex((line) => /^12\.\s*Exit\s+Level\s+Outcomes/i.test(line));
  const eloEnd = lines.findIndex((line, at) => at > eloStart && /^13\.\s/.test(line));
  if (eloStart !== -1) {
    const block = lines.slice(eloStart + 1, eloEnd === -1 ? undefined : eloEnd);
    let current: (typeof exitLevelOutcomes)[number] | null = null;
    let inCriteria = false;
    // Four layouts, all published: outcomes numbered 1, 2, 3; numbered as in the
    // qualification they come from, with criteria headed "for Exit Level Outcome
    // 4" (SP-220322); one outcome with no number (SP-220319, SP-220321); and
    // "ELO 1:" over "AAC for ELO 1:" (SP-211007). Only the first was read until
    // 23 December 2026.
    const start = (number: number, description: string) => {
      current = { number, description: description.trim(), criteria: [] };
      exitLevelOutcomes.push(current);
      inCriteria = false;
    };
    for (const written of block) {
      const line = written.replace(/^\([a-z]\)\s+/i, "");
      const elo = /^ELO\s*(\d+)\s*[:.]\s*(.+)/i.exec(line);
      if (elo) {
        start(Number(elo[1]), elo[2]);
        continue;
      }
      const criteriaFor = /^(?:AAC|Associated\s+Assessment\s+Criteria)\s+for\s+(?:ELO|Exit\s+Level\s+Outcome)\s*(\d+)/i.exec(line);
      if (criteriaFor) {
        current = exitLevelOutcomes.find((one) => one.number === Number(criteriaFor[1])) ?? null;
        if (!current) notes.push(`Criteria are listed for Exit Level Outcome ${criteriaFor[1]}, but no such outcome was found.`);
        inCriteria = true;
        continue;
      }
      if (/^Exit\s+Level\s+Outcome\b/i.test(line) || /^and\s+Associated\s+Assessment/i.test(line) || /^Criteria\s+\(AAC\)/i.test(line)) {
        inCriteria = false;
        continue;
      }
      const outcome = /^(\d+)\.\s+(.+)/.exec(line);
      if (outcome && !inCriteria) {
        start(Number(outcome[1]), outcome[2]);
        continue;
      }
      if (/^Associated\s+Assessment\s+Criteria/i.test(line)) {
        inCriteria = true;
        continue;
      }
      if (!current) {
        if (!inCriteria && exitLevelOutcomes.length === 0) start(1, line);
        continue;
      }
      const bullet = /^(?:o|•||-)\s+(.+)/.exec(line);
      if (inCriteria && bullet) {
        current.criteria.push(bullet[1].trim());
      } else if (inCriteria && current.criteria.length > 0) {
        current.criteria[current.criteria.length - 1] += ` ${line}`;
      } else if (!inCriteria) {
        current.description += ` ${line}`;
      }
    }
  }

  if (!spId) notes.push("No Skills Programme ID (SP-number) was found. Enter it by hand.");
  if (exitLevelOutcomes.length === 0) notes.push("No Exit Level Outcomes were found in the Skills Programme Document.");
  if (moduleCodes.length === 0) notes.push("The Skills Programme Document lists no module codes under Content.");

  return {
    spId,
    title,
    nqfLevel,
    totalCredits,
    durationDays,
    ofoCode,
    qualityPartner,
    relatedQualification,
    purpose,
    entryRequirements,
    startDate,
    endDate,
    lastEnrolmentDate,
    lastAchievementDate,
    moduleCodes,
    exitLevelOutcomes,
    notes,
  };
}
