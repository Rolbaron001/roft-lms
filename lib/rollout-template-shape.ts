/**
 * A programme's roll-out schedule kept as a template (meeting of 3 December
 * 2026, job sheet D95). A provider plans one cohort of a programme in a
 * spreadsheet; the next cohort of the same programme follows the same
 * pattern from a different start date. So the schedule is read once, kept
 * against the programme, and each new cohort's calendar is drafted from it:
 * every date moves by the same number of days as the start date, and a date
 * that lands on a public holiday, or on a weekend where the original was a
 * weekday, moves to the next working day. Moving the start date moves every
 * date.
 *
 * Imports nothing that reaches the database, so it can be tested alone.
 */

export type TemplateRow = {
  date: string;
  startTime: string | null;
  endTime: string | null;
  kind: "induction" | "lecture" | "summative" | "revision" | "mock_eisa";
  title: string;
};

/** What a roll-out schedule says, in a form that can be stored as JSON. */
export type RolloutContent = {
  rows: TemplateRow[];
  handouts: [string, string][];
  submissions: [string, string][];
  unitStarts: [number, string][];
  summatives: [number, { opens: string; due: string }][];
  unused: string[];
};

const DAY = 86_400_000;
const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
const weekend = (date: string) => {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  return weekday === 0 || weekday === 6;
};

/** The first dated thing in the schedule: day 0 of the programme. */
export function anchorOf(content: RolloutContent): string | null {
  const dates = [
    ...content.rows.map((row) => row.date),
    ...content.handouts.map(([, date]) => date),
    ...content.submissions.map(([, date]) => date),
    ...content.unitStarts.map(([, date]) => date),
    ...content.summatives.flatMap(([, sitting]) => [sitting.opens, sitting.due]),
  ].sort();
  return dates[0] ?? null;
}

/**
 * What the schedule does not say, named, so the person knows what the
 * platform cannot draft from it (Heidi's older schedules had no submission
 * details). Never a reason to refuse it: what it does say is still used.
 */
export function templateGaps(content: RolloutContent): string[] {
  const gaps: string[] = [];
  if (content.rows.length === 0) gaps.push("No class dates: the Dates column has no dates in it.");
  if (content.handouts.length === 0) gaps.push("No hand-out dates: no workbook is named in a hand-out column, so workbooks will not open on a date.");
  if (content.submissions.length === 0) gaps.push("No submission dates: no workbook is named in a submission column, so workbooks will have no due date.");
  if (content.summatives.length === 0) gaps.push("No summative sittings: no row names a study unit's summative, so summatives will not be dated.");
  const untimed = content.rows.filter((row) => !row.startTime).length;
  if (content.rows.length > 0 && untimed === content.rows.length) gaps.push("No class times: the class sessions will be added without a start or end time.");
  else if (untimed > 0) gaps.push(`${untimed} of ${content.rows.length} classes have no time.`);
  return gaps;
}

/**
 * The template moved to a new start date. Each original date maps to one new
 * date, in order and never onto the same day as another, so a hand-out stays
 * on the day of its class.
 */
export function shiftContent(content: RolloutContent, startDate: string, holidays: readonly string[]): RolloutContent {
  const anchor = anchorOf(content);
  if (!anchor) return content;
  const offset = Math.round((Date.parse(`${startDate}T00:00:00Z`) - Date.parse(`${anchor}T00:00:00Z`)) / DAY);
  const closed = new Set(holidays);

  const originals = [...new Set([
    ...content.rows.map((row) => row.date),
    ...content.handouts.map(([, date]) => date),
    ...content.submissions.map(([, date]) => date),
    ...content.unitStarts.map(([, date]) => date),
    ...content.summatives.flatMap(([, sitting]) => [sitting.opens, sitting.due]),
  ])].sort();

  const moved = new Map<string, string>();
  let last = "";
  for (const original of originals) {
    let date = addDays(original, offset);
    const wasWorkingDay = !weekend(original);
    while (closed.has(date) || (wasWorkingDay && weekend(date)) || date <= last) date = addDays(date, 1);
    moved.set(original, date);
    last = date;
  }
  const to = (date: string) => moved.get(date) ?? date;

  return {
    rows: content.rows.map((row) => ({ ...row, date: to(row.date) })),
    handouts: content.handouts.map(([key, date]) => [key, to(date)]),
    submissions: content.submissions.map(([key, date]) => [key, to(date)]),
    unitStarts: content.unitStarts.map(([unit, date]) => [unit, to(date)]),
    summatives: content.summatives.map(([unit, sitting]) => [unit, { opens: to(sitting.opens), due: to(sitting.due) }]),
    unused: content.unused,
  };
}
