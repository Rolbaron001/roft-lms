import { and, eq, isNull } from "drizzle-orm";
import { withTenant } from "@/db/client";
import { cohortMembers, users } from "@/db/schema";
import { cohortInReach, recordOutcome } from "./cohort-lifecycle-records";
import { CohortError } from "./cohorts";
import { readGrid } from "./roster-import";
import { assertSessionCan, type AuthenticatedSession } from "./session";

/**
 * EISA results from the assessment partner's spreadsheet (D113, meeting of
 * 8 December 2026): uploaded once and matched to the cohort's learners,
 * rather than each learner looked up and typed in.
 *
 * Every partner lays its results out differently, so the columns are found by
 * their headings: one that identifies the learner (identity number,
 * candidate number or name) and one that gives the result. Nothing is
 * recorded until a person has seen the matches and confirmed them.
 */

export type Outcome = "competent" | "not_yet_competent";

export type ResultLine = {
  /** The spreadsheet's own row number, as the spreadsheet shows it. */
  line: number;
  /** What the sheet says, for the person checking. */
  said: string;
  result: string;
  userId: string | null;
  name: string | null;
  outcome: Outcome | null;
  on: string | null;
  /** Why the line cannot be recorded, if it cannot. */
  problem: string | null;
};

export type ResultsProposal = { filename: string; lines: ResultLine[] };

const ID = /\b(id|identity)\s*(no|number|nr)?\b|national\s*id/i;
const CANDIDATE = /candidate|registration\s*(no|number)/i;
const SURNAME = /surname|last\s*name|family\s*name/i;
const FIRST = /first\s*name|given\s*name|forename|^name$/i;
const FULL = /full\s*name|learner\s*name|candidate\s*name|^learner$/i;
const RESULT = /result|outcome|competen|decision|achievement/i;
// A whole word: "Candidate" contains "date".
const DATE = /\bdate\b/i;

/** The result as the platform records it, or null when the words are not a result. */
export function readOutcome(value: string): Outcome | null {
  const text = value.trim().toLowerCase().replace(/\s+/g, " ");
  if (/^(c|comp|competent|declared competent|pass|passed|achieved)$/.test(text)) return "competent";
  if (/^(nyc|not yet competent|not competent|fail|failed|not achieved)$/.test(text)) return "not_yet_competent";
  return null;
}

/** A date written as the partner writes it, as YYYY-MM-DD, or null. */
export function readDate(value: string): string | null {
  const text = value.trim();
  let match = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(text);
  if (match) return `${match[1]}-${match[2].padStart(2, "0")}-${match[3].padStart(2, "0")}`;
  match = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(text);
  if (match) return `${match[3]}-${match[2].padStart(2, "0")}-${match[1].padStart(2, "0")}`;
  // A spreadsheet date serial, which is days from 30 December 1899.
  if (/^\d{5}(\.\d+)?$/.test(text)) {
    const day = new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(text)) * 86_400_000);
    return day.toISOString().slice(0, 10);
  }
  return null;
}

type Columns = { id?: number; candidate?: number; surname?: number; first?: number; full?: number; result: number; date?: number };

/** The first row, among the first twenty, whose headings name a result and a learner. */
export function findResultColumns(grid: string[][]): { header: number; columns: Columns } | null {
  for (let row = 0; row < Math.min(grid.length, 20); row++) {
    const cells = grid[row].map((cell) => cell.trim());
    const at = (pattern: RegExp, except?: number[]) =>
      cells.findIndex((cell, index) => cell !== "" && pattern.test(cell) && !(except ?? []).includes(index));
    const result = at(RESULT);
    if (result < 0) continue;
    const columns: Columns = { result };
    const candidate = at(CANDIDATE, [result]);
    if (candidate >= 0) columns.candidate = candidate;
    const id = at(ID, [result, candidate]);
    if (id >= 0) columns.id = id;
    const surname = at(SURNAME, [result]);
    if (surname >= 0) columns.surname = surname;
    const first = at(FIRST, [result, surname]);
    if (first >= 0) columns.first = first;
    const full = at(FULL, [result, candidate]);
    if (full >= 0) columns.full = full;
    const date = at(DATE, [result]);
    if (date >= 0) columns.date = date;
    if (columns.id !== undefined || columns.candidate !== undefined || columns.surname !== undefined || columns.full !== undefined) {
      return { header: row, columns };
    }
  }
  return null;
}

const digits = (value: string | null | undefined) => (value ?? "").replace(/\D/g, "");
const plain = (value: string | null | undefined) => (value ?? "").trim().toLowerCase().replace(/\s+/g, " ");

/** Reads the file and matches each line to a learner on the cohort. Records nothing. */
export async function proposeEisaResults(
  session: AuthenticatedSession,
  cohortId: string,
  filename: string,
  bytes: Uint8Array,
): Promise<ResultsProposal> {
  assertSessionCan(session, "enrolment:manage");
  await cohortInReach(session, cohortId);

  const grid = readGrid(filename, bytes);
  const found = findResultColumns(grid);
  if (!found) {
    throw new CohortError(
      "No heading row was found with a result column and a column naming the learner (identity number, candidate number or name).",
      "invalid",
    );
  }
  const { header, columns } = found;

  const members = await withTenant(session.organisationId, (tx) =>
    tx
      .select({
        userId: cohortMembers.userId,
        firstName: users.firstName,
        lastName: users.lastName,
        nationalId: users.nationalId,
        candidate: cohortMembers.eisaCandidateNumber,
      })
      .from(cohortMembers)
      .innerJoin(users, eq(users.id, cohortMembers.userId))
      .where(and(eq(cohortMembers.cohortId, cohortId), isNull(cohortMembers.leftAt))),
  );

  const cell = (row: string[], index: number | undefined) => (index === undefined ? "" : (row[index] ?? "").trim());
  const seen = new Set<string>();
  const lines: ResultLine[] = [];

  for (let index = header + 1; index < grid.length; index++) {
    const row = grid[index];
    if (row.every((value) => value.trim() === "")) continue;

    const id = digits(cell(row, columns.id));
    const candidate = plain(cell(row, columns.candidate));
    const name =
      cell(row, columns.full) || [cell(row, columns.first), cell(row, columns.surname)].filter(Boolean).join(" ");
    const result = cell(row, columns.result);
    const said = [name, id || cell(row, columns.candidate)].filter(Boolean).join(", ");

    let match =
      (id && members.find((member) => digits(member.nationalId) === id)) ||
      (candidate && members.find((member) => plain(member.candidate) === candidate)) ||
      undefined;
    if (!match && name) {
      const byName = members.filter((member) => plain(`${member.firstName} ${member.lastName}`) === plain(name));
      if (byName.length === 1) match = byName[0];
    }

    const outcome = readOutcome(result);
    const on = columns.date === undefined ? null : readDate(cell(row, columns.date));
    let problem: string | null = null;
    if (!match) problem = "No learner on this cohort matches this line.";
    else if (seen.has(match.userId)) problem = "This learner appears on an earlier line too.";
    else if (!outcome) problem = result ? `"${result}" is not a result the platform recognises.` : "No result is given.";
    if (match && !problem) seen.add(match.userId);

    lines.push({
      line: index + 1,
      said: said || `Row ${index + 1}`,
      result,
      userId: match ? match.userId : null,
      name: match ? `${match.firstName} ${match.lastName}` : null,
      outcome: problem ? null : outcome,
      on,
      problem,
    });
  }

  if (lines.length === 0) throw new CohortError("The spreadsheet has headings but no results under them.", "invalid");
  return { filename, lines };
}

/** Records the confirmed results. Each one through recordOutcome, so each is audited. */
export async function commitEisaResults(
  session: AuthenticatedSession,
  cohortId: string,
  results: { userId: string; outcome: Outcome; on: string | null }[],
  fallbackOn?: string,
): Promise<number> {
  assertSessionCan(session, "enrolment:manage");
  let recorded = 0;
  for (const result of results) {
    if (result.outcome !== "competent" && result.outcome !== "not_yet_competent") continue;
    await recordOutcome(session, cohortId, {
      userId: result.userId,
      outcome: result.outcome,
      on: result.on ?? fallbackOn ?? undefined,
    });
    recorded++;
  }
  return recorded;
}
