import areas from "./data/statssa-areas.json";

/**
 * STATSSA's area codes, for the enrolment form (D127, 9 December 2026).
 *
 * The QCTO's data loading specification, column AG: the code is "selected
 * from the code list provided by STATSSA", is worked out from the learner's
 * home address and agrees with the province in column AF. The list has some
 * 22,000 areas, so the form searches it rather than showing it whole. The
 * form searches every province and does not hold the code to column AF:
 * Roland, 11 December 2026, AF stays the province of work, which may differ
 * from the province of home.
 *
 * The data is built from STATSSA's spreadsheet by
 * scripts/build-statssa-areas.py. Server-side only: the file is 1.4 MB.
 */

type Row = [code: string, area: string, town: string, municipality: string, province: string];

export type StatssaArea = {
  code: string;
  area: string;
  town: string;
  municipality: string;
  /** The QCTO province code, 1 to 9. */
  province: string;
};

const ROWS = areas as Row[];
const BY_CODE = new Map(ROWS.map((row) => [row[0], row]));

const asArea = (row: Row): StatssaArea => ({
  code: row[0],
  area: row[1],
  town: row[2],
  municipality: row[3],
  province: row[4],
});

export function findStatssaArea(code: string): StatssaArea | null {
  const row = BY_CODE.get(code.trim());
  return row ? asArea(row) : null;
}

/**
 * Areas whose name, town or municipality contains every word typed, within a
 * province when one is given. Exact area names first, then names that start
 * with the words, then the rest; at most `limit`.
 */
export function searchStatssaAreas(query: string, province?: string | null, limit = 20): StatssaArea[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0 || query.trim().length < 2) return [];
  const within = province && /^[1-9]$/.test(province) ? province : null;
  const phrase = words.join(" ");

  const found: { row: Row; rank: number }[] = [];
  for (const row of ROWS) {
    if (within && row[4] !== within) continue;
    const haystack = `${row[1]} ${row[2]} ${row[3]}`.toLowerCase();
    if (!words.every((word) => haystack.includes(word))) continue;
    const area = row[1].toLowerCase();
    const town = row[2].toLowerCase();
    const rank = area === phrase || town === phrase ? 0 : area.startsWith(phrase) || town.startsWith(phrase) ? 1 : 2;
    found.push({ row, rank });
  }
  return found
    .sort((a, b) => a.rank - b.rank || a.row[1].localeCompare(b.row[1]))
    .slice(0, limit)
    .map((entry) => asArea(entry.row));
}

/**
 * What is wrong with a code against the province given, if anything: not on
 * STATSSA's list, or in another province. Null when it is fine, or when
 * either is blank.
 */
export function statssaAreaProblem(code: string | null, province: string | null): string | null {
  if (!code) return null;
  const area = findStatssaArea(code);
  if (!area) return "is not on STATSSA's area code list. Choose it from the list.";
  if (province && /^[1-9]$/.test(province) && area.province !== province) {
    return `is in another province from the one given (${area.area}, ${area.municipality}). The QCTO requires the two to agree.`;
  }
  return null;
}
