import type { ProgrammeSource } from "./model";

/**
 * What the regulator's documents require of the programme, set out before
 * anything is written (Roland, 23 December 2026: "It must read the initial
 * programme identification documents and then setout their requirements").
 *
 * Read by rules from the documents' own words, so nothing here is invented
 * and it costs no tokens. The programme's page shows it; every request to the
 * AI carries the purpose, the occupation and the learners' starting point.
 */
export type Requirements = {
  /** What the programme prepares a learner to do. */
  purpose: string | null;
  /** The occupation's tasks, as the curriculum lists them. */
  tasks: string[];
  /** Who may enter: the learning a learner is assumed to have. */
  entry: string | null;
  /** What a provider must have, from the curriculum's accreditation criteria. */
  physical: string[];
  human: string[];
  legal: string[];
  /** Hours of learning: ten to a credit, by component. */
  hours: { knowledge: number; practical: number; workplace: number };
  outcomes: number;
  outcomeCriteria: number;
  topics: number;
  criteria: number;
};

const NOISE = /^(?:©|\d{1,3}$|Curriculum: .*(?:NQF|Credit)|copyright|page\s+\d+|.*\bpage \d+ of \d+\s*$|\d{6,9}(?:-\d+)*\s+-\s|SP Doc\b|SP (?:Curr(?:iculum)?:? )?[A-Z][A-Za-z ]+ \d+ \d+$)/i;
const lines = (text: string) => text.split(/\r?\n/).map((l) => l.replace(/\s+/g, " ").trim()).filter((l) => l && !NOISE.test(l));
/** A heading in a table of contents runs on in dots. */
const CONTENTS = /\.{4,}|\.\s\.\s\./;

function under(all: string[], heading: RegExp, end: RegExp, max: number): string[] {
  for (let i = 0; i < all.length; i += 1) {
    if (!heading.test(all[i]) || CONTENTS.test(all[i])) continue;
    const rest = all[i].replace(heading, "").replace(/^[\s:.-]+/, "").trim();
    const out: string[] = rest ? [rest] : [];
    for (let j = i + 1; j < all.length && out.length < max && !end.test(all[j]); j += 1) out.push(all[j]);
    if (out.join("").length > 5) return out;
  }
  return [];
}

/** Bullets joined with the lines they wrap on to; plain lines joined into one. */
function bullets(found: string[]): string[] {
  const out: string[] = [];
  for (const line of found) {
    const b = /^(?:[•o\-*–]|\d+[.)])\s+(.*)/.exec(line);
    if (b) out.push(b[1]);
    else if (out.length) out[out.length - 1] += ` ${line}`;
    else out.push(line);
  }
  return out.map((x) => x.trim()).filter((x) => x.length > 3);
}

/** The groups under a skills programme's accreditation requirements: they part one requirement from the next and are not headings that end the list. */
const GROUP = /^(?:SKILLS DEVELOPMENT PROVIDERS?(?: \(SDP\))?|ASSESSMENT CENTRES?|EQUIPMENT\s*(?:&|AND)\s*TOOLS|CONSUMABLES|QUALIFICATIONS\s*(?:&|AND)|EXPERIENCE|(?:FACILITATOR|ASSESSOR)\/LEARNER|RATIO)(?![A-Za-z]):?\s*/;
const HEADING = /^(?:\d+(?:\.\d+)*\.?\s+[A-Z]|[A-Z][A-Z ,/&()]{12,}$)/;

/** Whole sentences up to a length. */
function sentences(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const stop = cut.lastIndexOf(". ");
  return stop > max / 3 ? cut.slice(0, stop + 1) : `${cut.slice(0, cut.lastIndexOf(" "))} ...`;
}

export function requirementsOf(source: ProgrammeSource): Requirements {
  const curriculum = lines(source.text?.curriculum ?? "");
  const own = lines(source.text?.qualification ?? "");
  const purposeEnd = /^(?:Rationale|LEARNING ASSUMED|\d+\.\s+ENTRY|4\.\s|10\.\s*Content|3\.3\b)/i;
  const statement =
    under(own, /^3\.2\s+What the skills programmes? intends? to achieve/i, purposeEnd, 30);
  const purpose = (statement.length ? statement : null) ??
    [/^PURPOSE AND RATIONALE OF THE (?:PART[- ])?QUALIFICATION/i, /^(?:\d+\.\s*)?Purpose\b/i].map((h) => under(own, h, purposeEnd, 24)).find((f) => f.length) ??
    [];
  const occupation = under(curriculum, /^(?:\d+(?:\.\d+)*\.?\s+)Occupational(?:\/Skills Programme)? Purpose/i, /^(?:\d+(?:\.\d+)*\.?\s+)?(?:Occupational )?Tasks?\b|^SECTION/i, 14);
  const text = (purpose.length ? purpose : occupation).join(" ").replace(/^Purpose:\s*/i, "").replace(/^\d+(?:\.\d+)+\s+/, "");
  const tasks = bullets(under(curriculum, /^(?:\d+(?:\.\d+)*\.?\s+)?Occupational Tasks\b/i, /^(?:\d+(?:\.\d+)*\.?\s+)?(?:Occupational Task Details|Curriculum|SECTION)\b|^3\./i, 30));
  const entry =
    [/^(?:\d+(?:\.\d+)*\.?\s+)?(?:Minimum )?entry requirements(?: are)?\b/i]
      .flatMap((h) => [under(own, h, /^(?:RECOGNI[SZ]|\d+\.|Exit Level|QUALIFICATION RULES|and Associated)/i, 5), // The curriculum's entry requirements are the whole qualification's, not a part's.
        source.kind === "part" ? [] : under(curriculum, h, /^(?:\d+(?:\.\d+)*\.?\s+[A-Z]|SECTION)/, 5)])
      .find((f) => f.length) ?? [];
  const accreditation = (name: RegExp) => {
    // Repeated under every module: each different line once.
    const seen = new Map<string, string>();
    for (let i = 0; i < curriculum.length; i += 1) {
      if (!name.test(curriculum[i]) || CONTENTS.test(curriculum[i])) continue;
      const found: string[] = [];
      for (let j = i + 1; j < curriculum.length && found.length < 40; j += 1) {
        const group = GROUP.exec(curriculum[j]);
        if (group) {
          let rest = curriculum[j].slice(group[0].length).trim();
          for (let more = GROUP.exec(rest); more; more = GROUP.exec(rest)) rest = rest.slice(more[0].length).trim();
          const ratio = /^RATIO|LEARNER/.test(group[0]) && /^\d/.test(rest) ? "Learner ratio " : "";
          if (rest && !/^(?:N\/A|none|not applicable)\b/i.test(rest)) found.push(`• ${ratio}${rest.replace(/^[•*-]\s*/, "")}`);
          continue;
        }
        if (/^(?:Physical|Human Resource|Legal|Additional) Requirements?\b/i.test(curriculum[j]) || /Exemptions?\b/i.test(curriculum[j]) || HEADING.test(curriculum[j]) || /\b[KPW]M-?\s?\d{2}\b/.test(curriculum[j])) break;
        found.push(curriculum[j]);
      }
      for (const b of bullets(found)) seen.set(b.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 60), b);
    }
    return [...seen.values()].slice(0, 12);
  };
  const credits = (c: string) => source.modules.filter((m) => m.component === c).reduce((a, m) => a + (m.credits ?? 0), 0);
  const topics = source.modules.flatMap((m) => m.topics);
  return {
    purpose: text ? sentences(text, 1200) : null,
    tasks: tasks.filter((t) => !/^(?:none|n\/a|not applicable)\.?$/i.test(t)).slice(0, 15).map((t) => t.replace(/\s*\(NQF Level \d+\)\s*$/i, "")),
    entry: entry.length ? sentences(bullets(entry).join("; "), 300) : null,
    physical: accreditation(/^(?:\d+(?:\.\d+)*\.?\s+)?Physical Requirements?\s*(?::|$)/i),
    human: accreditation(/^(?:\d+(?:\.\d+)*\.?\s+)?Human Resource Requirements?\s*(?::|$)/i),
    legal: accreditation(/^(?:\d+(?:\.\d+)*\.?\s+)?Legal Requirements?\s*(?::|$)/i),
    hours: { knowledge: credits("knowledge") * 10, practical: credits("practical") * 10, workplace: credits("workplace") * 10 },
    outcomes: source.exitLevelOutcomes.length,
    outcomeCriteria: source.exitLevelOutcomes.reduce((a, e) => a + e.criteria.length, 0),
    topics: topics.length,
    criteria: topics.reduce((a, t) => a + t.criteria.length, 0),
  };
}

/** The requirements as every request carries them: short, because it is sent with each. */
export function requirementsBlock(source: ProgrammeSource): string[] {
  const r = requirementsOf(source);
  const out: string[] = [];
  if (source.parent) out.push(`This programme is a part qualification of ${source.parent.title}. Write only towards its own modules and outcomes; the rest of that qualification is not taught or assessed here.`);
  if (r.purpose) out.push(`The programme's purpose, in the regulator's words: ${sentences(r.purpose, 700)}`);
  if (r.entry) out.push(`Learners enter with: ${r.entry}. Assume that and no more.`);
  return out;
}
