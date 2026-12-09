import { and, eq, inArray } from "drizzle-orm";
import { withTenant } from "@/db/client";
import { cohorts, qualifications } from "@/db/schema";
import { recordAudit } from "./audit";
import { assertSessionCan, type AuthenticatedSession } from "./session";

/**
 * The provider's accreditation for one programme (D121, 9 December 2026): the
 * letter's date, the accreditation number and the period. Which number a
 * report prints is lib/accreditation.ts; this is about the dates.
 *
 * The QCTO accepts learner data only when its dates fall within the
 * accreditation period (LEISA guideline, section 1). So the platform warns
 * before the period ends and flags any cohort that runs outside it; the LEISA
 * builder checks each learner's row against it too
 * (lib/statutory-notification.ts).
 */

export class AccreditationError extends Error {
  constructor(message: string, readonly reason: "not_found" | "invalid") {
    super(message);
    this.name = "AccreditationError";
  }
}

export type AccreditationPeriod = {
  number: string | null;
  letterDate: string | null;
  start: string | null;
  end: string | null;
};

export type AccreditationNotice = {
  level: "warning" | "info";
  key: "ended" | "ends" | "notStarted" | "cohortOutside";
  values: Record<string, string>;
  cohortId?: string;
};

/** How far ahead the end of the period is mentioned. */
export const WARN_DAYS = 180;

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const addDays = (on: string, days: number) =>
  new Date(new Date(`${on}T00:00:00Z`).getTime() + days * 86_400_000).toISOString().slice(0, 10);

/** What to say about the period today, and which cohorts run outside it. */
export function accreditationNotices(
  period: { start: string | null; end: string | null },
  running: { id: string; name: string; startDate: string | null; endDate: string | null }[],
  today: string,
): AccreditationNotice[] {
  const notices: AccreditationNotice[] = [];
  const { start, end } = period;
  if (end && today > end) notices.push({ level: "warning", key: "ended", values: { date: end } });
  else if (end && end <= addDays(today, WARN_DAYS)) notices.push({ level: "info", key: "ends", values: { date: end } });
  if (start && today < start) notices.push({ level: "info", key: "notStarted", values: { date: start } });

  for (const cohort of running) {
    const early = start && cohort.startDate && cohort.startDate < start;
    const late = end && cohort.endDate && cohort.endDate > end;
    if (early || late) {
      notices.push({
        level: "warning",
        key: "cohortOutside",
        cohortId: cohort.id,
        values: { cohort: cohort.name, start: start ?? "", end: end ?? "" },
      });
    }
  }
  return notices;
}

/**
 * Why a learner's data cannot go to the QCTO under this accreditation, or
 * null. Checked against the day of submission and the expected completion.
 */
export function leisaAccreditationProblem(
  period: { start: string | null; end: string | null },
  submittedOn: string,
  expectedCompletion: string | null,
): string | null {
  if (period.end && submittedOn > period.end) {
    return `The accreditation for this programme ended on ${period.end}. The QCTO accepts learner data only within the accreditation period.`;
  }
  if (period.start && submittedOn < period.start) {
    return `The accreditation for this programme starts on ${period.start}. The QCTO accepts learner data only within the accreditation period.`;
  }
  if (period.end && expectedCompletion && expectedCompletion > period.end) {
    return `Training is expected to finish on ${expectedCompletion}, after the accreditation ends on ${period.end}.`;
  }
  return null;
}

/** The accreditation for a programme, with what to say about it today. */
export async function accreditationPeriodFor(session: AuthenticatedSession, qualificationId: string) {
  assertSessionCan(session, "qualification:manage");
  const today = new Date().toISOString().slice(0, 10);
  return withTenant(session.organisationId, async (tx) => {
    const [programme] = await tx
      .select({
        number: qualifications.accreditationNumber,
        letterDate: qualifications.accreditationLetterDate,
        start: qualifications.accreditationStart,
        end: qualifications.accreditationEnd,
      })
      .from(qualifications)
      .where(eq(qualifications.id, qualificationId));
    if (!programme) throw new AccreditationError("No such programme.", "not_found");
    const running = await tx
      .select({ id: cohorts.id, name: cohorts.name, startDate: cohorts.startDate, endDate: cohorts.endDate })
      .from(cohorts)
      .where(and(eq(cohorts.qualificationId, qualificationId), inArray(cohorts.status, ["planned", "running"])));
    return { ...programme, notices: accreditationNotices(programme, running, today) };
  });
}

/** Records the letter's details. A blank field clears it. */
export async function setAccreditationPeriod(
  session: AuthenticatedSession,
  qualificationId: string,
  input: AccreditationPeriod,
): Promise<void> {
  assertSessionCan(session, "qualification:manage");
  const clean = {
    number: input.number?.trim() || null,
    letterDate: input.letterDate?.trim() || null,
    start: input.start?.trim() || null,
    end: input.end?.trim() || null,
  };
  if (clean.number && clean.number.length > 100) throw new AccreditationError("The accreditation number is too long.", "invalid");
  for (const value of [clean.letterDate, clean.start, clean.end]) {
    if (value && !ISO.test(value)) throw new AccreditationError("Give each date as a date.", "invalid");
  }
  if (clean.start && clean.end && clean.end < clean.start) {
    throw new AccreditationError("The period ends before it starts.", "invalid");
  }
  await withTenant(session.organisationId, async (tx) => {
    const [before] = await tx
      .select({
        number: qualifications.accreditationNumber,
        letterDate: qualifications.accreditationLetterDate,
        start: qualifications.accreditationStart,
        end: qualifications.accreditationEnd,
      })
      .from(qualifications)
      .where(eq(qualifications.id, qualificationId));
    if (!before) throw new AccreditationError("No such programme.", "not_found");
    await tx
      .update(qualifications)
      .set({
        accreditationNumber: clean.number,
        accreditationLetterDate: clean.letterDate,
        accreditationStart: clean.start,
        accreditationEnd: clean.end,
      })
      .where(eq(qualifications.id, qualificationId));
    await recordAudit(tx, {
      organisationId: session.organisationId,
      actorId: session.userId,
      action: "qualification.accreditation_set",
      entityType: "qualification",
      entityId: qualificationId,
      before,
      after: clean,
    });
  });
}
