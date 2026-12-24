/**
 * The part qualifications a whole qualification's documents set out.
 *
 * Roland calls one a half-qualification. SAQA defines it as "an assessed unit
 * of learning that is registered as part of a qualification". It has no
 * curriculum of its own: the parent's curriculum lists which of its modules
 * the part takes, and the parent's assessment specification gives the part's
 * own outcomes and criteria (its section 1.3.3). So the parent's three
 * documents are enough to build one, which is how 118769 Quality Assurer
 * reaches a provider (Heidi, 24 December 2026).
 *
 * Read by rules from the documents' own words. Imports nothing, so a form may
 * use the types.
 */
export type PublishedPart = {
  number: number;
  title: string;
  nqfLevel: number | null;
  credits: number | null;
  purpose: string | null;
  entry: string | null;
  /** Short codes, KM-01, in the order listed. Empty where the document only names the part. */
  moduleCodes: string[];
  outcomes: { number: string; description: string; criteria: string[] }[];
  /** Its section as printed, page headings left out. */
  text: string;
};

const START = /^(?:\d+(?:\.\d+)*\.?\s+)?Part Qualification (\d+)\s*:?$/i;
const END = /^(?:SECTION\s+\d|PARENT QUALIFICATION|DERIVED QUALIFICATIONS|\d\.?\s+[A-Z][A-Z ]{8,}|\d\.\d+\.?\s+(?!Part Qualification)[A-Z])/;
const NOISE = /Page\s+\d+\s+of\s+\d+|^\d{1,3}$|^\d{6}[\d-]*\s+.*(?:CURRICULUM|Specifications)\s*(?:Page.*)?$/i;
const OUTCOME = /^(?:Integrated Assessment Focus Area|EXIT LEVEL OUTCOMES?)\s+(\d+)\s*:?$/i;
const CRITERIA = /^Associated Assessment Criteria/i;
const STANDARDS = /^Assessment Qualification Standards\s*:?/i;
const BULLET = /^[•▪●\uf0b7-]\s*/;

function linesOf(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => line && !/\.{4,}/.test(line) && !NOISE.test(line));
}

/** Each part's sections, in order. A document may treat one part twice: its outcomes in one place, its modules in another. */
function sections(all: string[]): { number: number; lines: string[] }[] {
  const out: { number: number; lines: string[] }[] = [];
  let current: { number: number; lines: string[] } | null = null;
  for (const line of all) {
    const start = START.exec(line);
    if (start) {
      current = { number: Number(start[1]), lines: [] };
      out.push(current);
    } else if (current && END.test(line)) current = null;
    else current?.lines.push(line);
  }
  return out;
}

function between(lines: string[], from: RegExp, to: RegExp): string[] {
  const at = lines.findIndex((line) => from.test(line));
  if (at < 0) return [];
  const rest = lines[at].replace(from, "").trim();
  const until = lines.findIndex((line, i) => i > at && to.test(line));
  return [rest, ...lines.slice(at + 1, until < 0 ? undefined : until)].filter(Boolean);
}

/** Bullets with the lines they wrap on to; a bullet's own sub-points follow it, parted by semicolons. */
function bulleted(lines: string[]): string[] {
  const out: string[] = [];
  for (const line of lines) {
    if (BULLET.test(line)) out.push(line.replace(BULLET, ""));
    else if (!out.length) out.push(line);
    else if (/^o\s+/.test(line)) out[out.length - 1] += `${/:$/.test(out[out.length - 1]) ? " " : "; "}${line.slice(2)}`;
    else out[out.length - 1] += ` ${line}`;
  }
  return out.map((line) => line.trim()).filter((line) => line.length > 3);
}

function outcomesIn(lines: string[]): PublishedPart["outcomes"] {
  const heads = lines.flatMap((line, i) => (OUTCOME.test(line) ? [i] : []));
  // 101321 lists what each part is assessed against and gives no criteria under it.
  if (!heads.length) return bulleted(between(lines, STANDARDS, /^Part Qualification/i)).map((description, i) => ({ number: String(i + 1), description: description.replace(/\s*\(\d+\s*%\)\s*$/, "").replace(/\.$/, ""), criteria: [] }));
  return heads.map((at, n) => {
    const own = lines.slice(at + 1, heads[n + 1] ?? undefined);
    const split = own.findIndex((line) => CRITERIA.test(line));
    return {
      number: OUTCOME.exec(lines[at])![1],
      description: (split < 0 ? own : own.slice(0, split)).join(" ").replace(/\s*\(\d+\s*%\)\s*$/, "").replace(/\.$/, "").trim(),
      criteria: split < 0 ? [] : bulleted(own.slice(split + 1)),
    };
  });
}

export function readPublishedParts(text: string): PublishedPart[] {
  const all = linesOf(text);
  const parts = new Map<number, PublishedPart>();
  for (const { number, lines } of sections(all)) {
    const head = between(lines, /^Title\s*:/i, /^(?:Purpose|Description|Applicable Modules|RULES OF|Integrated Assessment Focus|EXIT LEVEL)/i).join(" ");
    const named = /^(.*?),?\s*NQF\s*Level\s*(\d+),?\s*Credits\s*(\d+)/i.exec(head);
    const purpose = between(lines, /^(?:Purpose|Description)\s*:/i, /^(?:RULES OF COMBINATION|Applicable Modules|This qualification is made up|Knowledge Modules|MODULES$)/i).join(" ");
    const entry = bulleted(between(lines, /^ENTRY REQUIREMENTS\s*:?/i, /^EXIT LEVEL|^Integrated Assessment Focus|^Assessment Qualification/i)).join("; ");
    // "WWM-04" is printed for WM-04 in the Commercial Cleaner curriculum.
    const codes = [...new Set([...lines.join(" ").matchAll(/\b(K|P|W{1,2})M\s?-?\s?(\d{1,2})\b/g)].map((m) => `${m[1][0]}M-${m[2].padStart(2, "0")}`))];
    const outcomes = outcomesIn(lines);
    const held = parts.get(number);
    parts.set(number, {
      number,
      title: held?.title || (named?.[1] ?? head).trim(),
      nqfLevel: held?.nqfLevel ?? (named ? Number(named[2]) : null),
      credits: held?.credits ?? (named ? Number(named[3]) : null),
      purpose: held?.purpose || purpose || null,
      entry: held?.entry || entry || null,
      moduleCodes: held?.moduleCodes.length ? held.moduleCodes : codes,
      outcomes: held?.outcomes.length ? held.outcomes : outcomes,
      text: [held?.text, lines.join("\n")].filter(Boolean).join("\n"),
    });
  }
  return [...parts.values()].filter((part) => part.title).sort((a, b) => a.number - b.number);
}

/** The parts as the curriculum lists them, with the outcomes the assessment specification gives each. */
export function partsOffered(curriculum: string, assessment: string, qualification = ""): PublishedPart[] {
  const specified = readPublishedParts(assessment);
  const listed = readPublishedParts(curriculum);
  const registered = (title: string) => registeredTitle(title, `${qualification}\n${curriculum}`);
  return (listed.length ? listed : specified).map((part) => {
    const other = specified.find((s) => s.number === part.number && s.credits === part.credits);
    return {
      ...part,
      title: registered(part.title),
      outcomes: other?.outcomes.length ? other.outcomes : part.outcomes,
      moduleCodes: part.moduleCodes.length ? part.moduleCodes : (other?.moduleCodes ?? []),
    };
  });
}

/** "Quality Assurer" is registered as "Occupational Certificate: Quality Assurer", where a document gives the longer form. */
function registeredTitle(title: string, text: string): string {
  const safe = title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
  const found = new RegExp(`((?:[A-Z][a-z]+ )?Occupational (?:Certificate|Diploma):\\s+${safe})(?![A-Za-z ]*[a-z]{4})`, "i").exec(text);
  return (found?.[1] ?? title).replace(/\s+/g, " ").trim();
}

/** Derived qualifications a document names in its table without setting out their modules. */
export function partsOnlyNamed(curriculum: string, offered: PublishedPart[]): boolean {
  return offered.every((part) => part.moduleCodes.length === 0) && /(?:^|\n)[^\n.]*Derived qualifications registered as part qualifications/i.test(curriculum) && /\b\d{6}-?\d{3}(?:-\d{2})*-0[1-9]\b/.test(curriculum);
}

/**
 * The assessment specification as it applies to one part: how the assessment
 * is run, the part's own outcomes and modules, and the general rules after
 * them. The whole qualification's outcomes and the other parts' are left out,
 * so an assessment is never written towards what the part does not cover.
 */
export function assessmentForPart(assessment: string, part: number): string {
  const all = linesOf(assessment);
  const first = all.findIndex((line) => OUTCOME.test(line) || START.test(line));
  if (first < 0) return assessment;
  const own = sections(all).filter((s) => s.number === part).flatMap((s) => s.lines);
  if (!own.length) return assessment;
  const after = all.findIndex((line, i) => i > first && /^2\.?\s+ASSIGNMENTS TO BE/i.test(line));
  const until = all.findIndex((line, i) => i > after && /^6\.1\b/.test(line));
  // 1.2 is the whole qualification's purpose; the part's own section has its own.
  const purpose = all.findIndex((line, i) => i < first && /^1\.2\b/.test(line));
  return [...all.slice(0, purpose < 0 ? first : purpose), ...own, ...(after < 0 ? [] : all.slice(after, until < 0 ? undefined : until))].join("\n");
}
