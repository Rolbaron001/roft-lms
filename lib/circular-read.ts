/**
 * What a QCTO circular changes, read from its own text (job sheet D120).
 *
 * The QCTO moves registration dates by circular: Circular 2 of 2026 moved the
 * registration end of 660 occupational certificates to 31 December 2027 and
 * deregistered 80; Circular 1 of 2026 extended 75 skills programmes by three
 * years, each with its own end, last enrolment and last achievement dates.
 * The circulars sit on the Library's Regulator shelf with their text already
 * read for search, so the platform can say which of a provider's programmes a
 * circular names and what it changes, and the provider applies it with one
 * check (CLAUDE.md: "where the documents settle it, the platform does it;
 * people verify once").
 *
 * Two shapes, both found in the real circulars as the platform's own text
 * extraction gives them (tests/circular-read.test.ts):
 *
 * - Numbered lists under a heading that says what happens to every entry:
 *   "List 1: 615 Occupational Certificates – Registration End Date – 31
 *   December 2027", "List 3: 80 Occupational Certificates – Deregistered".
 *   Each row starts with its number and the SAQA ID.
 * - A table of skills programmes, each row with its SP number and four dates
 *   in `yyyy/mm/dd`: start, end, last date for enrolment, last date for
 *   achievement.
 *
 * Where a heading's count disagrees with the rows found, that is reported
 * rather than hidden: the reader should know the list may be incomplete.
 * This module imports nothing.
 */

export type CircularChange =
  | { id: string; title: string; kind: "registration_end"; registrationEnd: string }
  | { id: string; title: string; kind: "deregistered"; reason: string }
  | {
      id: string;
      title: string;
      kind: "skills_programme_dates";
      registrationStart: string;
      registrationEnd: string;
      lastEnrolment: string;
      lastAchievement: string;
    };

export type CircularReading = {
  changes: CircularChange[];
  /** Each list's own count against the rows found under it. */
  lists: { heading: string; stated: number | null; found: number }[];
};

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

/** "31 December 2027" as `2027-12-31`; null if it is not a date. */
export function writtenDate(value: string): string | null {
  const match = /(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})/.exec(value);
  if (!match) return null;
  const month = MONTHS.indexOf(match[2].toLowerCase());
  if (month < 0) return null;
  const day = Number(match[1]);
  const date = new Date(Date.UTC(Number(match[3]), month, day));
  if (date.getUTCDate() !== day) return null;
  return date.toISOString().slice(0, 10);
}

const slashDate = (value: string) => value.replace(/\//g, "-");

/** The circular's lists and table, as changes to named programmes. */
export function readCircular(text: string): CircularReading {
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const changes: CircularChange[] = [];
  const lists: CircularReading["lists"] = [];

  // The numbered lists.
  let current: { heading: string; stated: number | null; found: number; end: string | null; deregistered: boolean } | null = null;
  let row: { id: string; text: string } | null = null;

  const closeRow = () => {
    if (!row || !current) return;
    const title = row.text.replace(/^Occupational Certificate\s*/i, "").replace(/\s+NQF\s+Level\b.*$/i, "").trim();
    if (current.deregistered) {
      const reason = /NQF\s+Level\s+\d+\s+\d+\s*(.*)$/i.exec(row.text)?.[1]?.trim() ?? "";
      changes.push({ id: row.id, title, kind: "deregistered", reason });
    } else if (current.end) {
      changes.push({ id: row.id, title, kind: "registration_end", registrationEnd: current.end });
    }
    current.found += 1;
    row = null;
  };
  const closeList = () => {
    closeRow();
    if (current) lists.push({ heading: current.heading, stated: current.stated, found: current.found });
    current = null;
  };

  for (const line of lines) {
    const heading = /^List\s+\d+\s*:\s*(\d+)?\s*(.*)$/i.exec(line);
    if (heading) {
      closeList();
      const rest = heading[2];
      const deregistered = /\bderegistered\b/i.test(rest);
      const endMatch = /Registration\s+End\s+Date\s*[–—-]\s*(.+)$/i.exec(rest);
      current = {
        heading: line,
        stated: heading[1] ? Number(heading[1]) : null,
        found: 0,
        end: endMatch ? writtenDate(endMatch[1]) : null,
        deregistered,
      };
      continue;
    }
    if (!current) continue;
    const start = /^(\d+)\s+(\d{5,6})\b\s*(.*)$/.exec(line);
    if (start) {
      closeRow();
      row = { id: start[2], text: start[3] };
    } else if (row && !/^(NO\.|SAQA ID|LEVEL|CREDITS|QCTO CIRCULAR|Page \d+)/i.test(line)) {
      // A row the extraction wrapped over several lines.
      row.text = `${row.text} ${line}`;
    }
  }
  closeList();

  // The skills programme table.
  const date = String.raw`(\d{4}\/\d{2}\/\d{2})`;
  const spRow = new RegExp(String.raw`^\d+\s+(SP-\d{5,})\s+(.*?)\s+\d+\s+\d+\s+${date}\s+${date}\s+${date}\s+${date}\s*$`);
  const fourDates = new RegExp(String.raw`${date}\s+${date}\s+${date}\s+${date}\s*$`);
  // A row the extraction wrapped ("6 SP-201201 SERVICES", "SETA", "Workplace
  // Preparation 2 30 2025/12/11 ...") is joined until it reaches its dates.
  const spRows: string[] = [];
  let pending: string | null = null;
  for (const line of lines) {
    if (/^\d+\s+SP-\d{5,}\b/.test(line)) pending = line;
    else if (pending !== null) pending = `${pending} ${line}`;
    if (pending !== null && fourDates.test(pending)) {
      spRows.push(pending);
      pending = null;
    }
  }
  let spFound = 0;
  for (const line of spRows) {
    const match = spRow.exec(line);
    if (!match) continue;
    spFound += 1;
    // The title follows the quality partner, which is one or more words ending
    // in SETA or QCTO; take what comes after it when it is there.
    const title = match[2].replace(/^.*?\b(?:SETA|QCTO)\b\s*/, "").trim() || match[2];
    changes.push({
      id: match[1],
      title,
      kind: "skills_programme_dates",
      registrationStart: slashDate(match[3]),
      registrationEnd: slashDate(match[4]),
      lastEnrolment: slashDate(match[5]),
      lastAchievement: slashDate(match[6]),
    });
  }
  if (spFound > 0) {
    const stated = /\(?(\d+)\)?\s+Skills\s+Programmes/i.exec(text);
    lists.push({ heading: "Skills programmes", stated: stated ? Number(stated[1]) : null, found: spFound });
  }

  return { changes, lists };
}
