/**
 * A course's facilitation plan for one lecture, read from the provider's own
 * Word document (job sheet D136 (7), meeting of 15 December 2026: a
 * facilitation plan template per course; QCTO monitoring asks for plans and
 * registers).
 *
 * Read by its row labels, not by position, so a provider's own template
 * reads as well as the one the studio writes: "Agenda", "Facilitator
 * Resources" (or any row naming resources) and the planned "Proceedings" (or
 * "Running order"). The planned proceedings go into the agenda, as the
 * running order: on the platform "proceedings" is what the facilitator
 * records afterwards, and filling it in advance would mark the lecture done.
 *
 * Imports nothing, so the page and the tests can both use it.
 */

export type CoursePlan = { agenda: string; resources: string };

const AGENDA = /^agenda\b/i;
const RESOURCES = /resources/i;
const RUNNING_ORDER = /^(proceedings|running order|programme of the day)\b/i;
/** Housekeeping the studio writes first in the running order; the register already covers it. */
const HOUSEKEEPING = /^recording, note taker and attendance tracker$/i;

/** The lecture number an FP document is for: "SU2 FP10", "FP 10", "Lecture 10". */
export function planNumberMatches(name: string, lecture: number): boolean {
  return new RegExp(`\\bFP\\s?0*${lecture}\\b|\\bLecture\\s+0*${lecture}\\b`, "i").test(name);
}

/** The plan in a document's tables, or null when its rows are empty (a blank template). */
export function planFromTables(tables: string[][][]): CoursePlan | null {
  let agenda = "";
  let resources = "";
  let order = "";
  for (const rows of tables) {
    for (const [label, ...cells] of rows) {
      const text = cells.filter((cell) => cell.trim()).join("\n").trim();
      if (!label || !text) continue;
      const name = label.trim();
      if (!agenda && AGENDA.test(name)) agenda = text;
      else if (!resources && RESOURCES.test(name)) resources = text;
      else if (!order && RUNNING_ORDER.test(name)) order = text;
    }
  }
  const steps = order
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && !HOUSEKEEPING.test(line));
  const full = [agenda, steps.length ? `Running order:\n${steps.join("\n")}` : ""].filter(Boolean).join("\n\n");
  if (!full && !resources) return null;
  return { agenda: full, resources };
}
