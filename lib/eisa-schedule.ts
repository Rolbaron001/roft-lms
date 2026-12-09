import { and, asc, eq, gte, inArray, isNull, or } from "drizzle-orm";
import { withTenant } from "@/db/client";
import { cohorts, eisaSittings } from "@/db/schema";
import { CohortError, setEisaDates } from "./cohorts";
import { assertSessionCan, type AuthenticatedSession } from "./session";
import { cohortsWithin, reachWithin } from "./staff-scope";

/**
 * The EISA year against each cohort (D112, meeting of 8 December 2026).
 *
 * The assessment partner publishes the year's sittings; the platform holds
 * them (eisa_sittings). What it did not do was set them against each cohort:
 * a cohort's EISA dates were typed by hand. Here each cohort's expected end
 * is matched to the first sitting after it whose registration is still open,
 * so the right sitting is chosen and the 90 days are planned from it.
 */

export type Sitting = {
  id: string;
  name: string;
  qualificationId: string | null;
  sittingDate: string;
  registrationCloses: string;
};

/**
 * The sitting a cohort should be entered for: the earliest one on or after
 * its expected end whose registration has not closed. A sitting for the
 * cohort's own qualification wins over a general one on the same date.
 * Null when the cohort has no end date or no such sitting is published.
 */
export function suggestSitting(
  sittings: Sitting[],
  cohort: { qualificationId: string | null; endDate: string | null },
  today: string,
): Sitting | null {
  if (!cohort.endDate) return null;
  const fits = sittings
    .filter((sitting) => sitting.qualificationId === null || sitting.qualificationId === cohort.qualificationId)
    .filter((sitting) => sitting.sittingDate >= cohort.endDate! && sitting.registrationCloses >= today)
    .sort(
      (a, b) =>
        a.sittingDate.localeCompare(b.sittingDate) ||
        Number(a.qualificationId === null) - Number(b.qualificationId === null),
    );
  return fits[0] ?? null;
}

/**
 * Sets a cohort's EISA dates from a published sitting: the sitting's date and
 * its registration deadline, read here rather than taken from the form. The
 * cohort's note is kept; an empty one names the sitting.
 */
export async function applySitting(session: AuthenticatedSession, cohortId: string, sittingId: string) {
  const found = await withTenant(session.organisationId, async (tx) => {
    const [sitting] = await tx
      .select({ name: eisaSittings.name, sittingDate: eisaSittings.sittingDate, registrationCloses: eisaSittings.registrationCloses })
      .from(eisaSittings)
      .where(eq(eisaSittings.id, sittingId));
    const [cohort] = await tx.select({ note: cohorts.eisaNote }).from(cohorts).where(eq(cohorts.id, cohortId));
    return { sitting, cohort };
  });
  if (!found.sitting) throw new CohortError("No such sitting.", "not_found");
  if (!found.cohort) throw new CohortError("No such cohort.", "not_found");
  return setEisaDates(session, cohortId, {
    registrationCloses: found.sitting.registrationCloses,
    eisaDate: found.sitting.sittingDate,
    note: found.cohort.note || found.sitting.name,
  });
}

export type CohortAgainstSchedule = {
  cohortId: string;
  cohortName: string;
  endDate: string | null;
  /** What the cohort holds now. */
  eisaDate: string | null;
  suggested: Sitting | null;
  /** The cohort's dates already match the suggested sitting. */
  matches: boolean;
};

/** Planned and running cohorts, each against the published sittings. */
export async function cohortsAgainstSchedule(
  session: AuthenticatedSession,
  options: { cohortId?: string } = {},
): Promise<CohortAgainstSchedule[]> {
  assertSessionCan(session, "enrolment:read_all");
  const today = new Date().toISOString().slice(0, 10);
  return withTenant(session.organisationId, async (tx) => {
    const sittings = await tx
      .select({
        id: eisaSittings.id,
        name: eisaSittings.name,
        qualificationId: eisaSittings.qualificationId,
        sittingDate: eisaSittings.sittingDate,
        registrationCloses: eisaSittings.registrationCloses,
      })
      .from(eisaSittings)
      .where(gte(eisaSittings.registrationCloses, today))
      .orderBy(asc(eisaSittings.sittingDate));
    const reach = await reachWithin(tx, session);
    const rows = await tx
      .select({
        id: cohorts.id,
        name: cohorts.name,
        qualificationId: cohorts.qualificationId,
        endDate: cohorts.endDate,
        eisaDate: cohorts.eisaDate,
        registrationCloses: cohorts.eisaRegistrationDate,
      })
      .from(cohorts)
      .where(
        and(
          inArray(cohorts.status, ["planned", "running"]),
          cohortsWithin(reach, cohorts.id),
          options.cohortId ? eq(cohorts.id, options.cohortId) : or(isNull(cohorts.eisaDate), gte(cohorts.eisaDate, today)),
        ),
      )
      .orderBy(asc(cohorts.endDate));
    return rows.map((row) => {
      const suggested = suggestSitting(sittings, row, today);
      return {
        cohortId: row.id,
        cohortName: row.name,
        endDate: row.endDate,
        eisaDate: row.eisaDate,
        suggested,
        matches:
          !!suggested && row.eisaDate === suggested.sittingDate && row.registrationCloses === suggested.registrationCloses,
      };
    });
  });
}
