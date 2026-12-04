import { and, count, countDistinct, eq, isNull, isNotNull, or, inArray } from "drizzle-orm";
import { withTenant } from "@/db/client";
import { cohortArchives, cohortMembers, cohortSessions, cohorts, passwordSetTokens, stepReleases, users } from "@/db/schema";
import { CohortError } from "./cohorts";
import { assertSessionCan, type AuthenticatedSession } from "./session";

/**
 * Where a cohort is in being set up and run, step by step (Roland, 8 October
 * 2026: building a cohort with Heidi, he "was unable to explain what comes
 * next or what was required at specific points"). Each step is read from what
 * the platform holds, never ticked by hand, so the guide cannot claim a step
 * is done when it is not. The screen is components/cohort-nav.tsx.
 */

/*
 * The steps follow the learner's life cycle (Heidi's specification of 3
 * December 2026, job sheet D99), one step to each of its stages, in the two
 * parts of D96. Planning the delivery: the learners and their LEISA, the
 * calendar, the class sessions, and the induction that gives the learners
 * access. Administering the programme: running it, the external assessment,
 * the archive. Heidi asked for clarity, not a rebuild, so each step is a page
 * that already existed or gathers what did (the welcome, the EISA dates and
 * registration list).
 *
 * Running it is a state the cohort is in, not a step to finish. The payment
 * is not a step at all (Heidi, 4 December 2026): it is a finance record, kept
 * on its own page under Learners and Cohorts (app/payments), where the cohort
 * is chosen from a list. The cohort's own page is the map (D74).
 */
export const COHORT_STEPS = ["learners", "plan", "sessions", "induction", "run", "eisa", "archive"] as const;
export type CohortStepKey = (typeof COHORT_STEPS)[number];

export const PLAN_STEPS: readonly CohortStepKey[] = ["learners", "plan", "sessions", "induction"];
export const ADMINISTER_STEPS: readonly CohortStepKey[] = ["run", "eisa", "archive"];

/** How long before the external assessment its registration is due: Heidi's 90-day milestone. */
export const EISA_LEAD_DAYS = 90;

export type CohortJourney = {
  cohort: { id: string; name: string; startDate: string; releaseMode: string };
  done: Record<CohortStepKey, boolean>;
  /** The first step not yet done, or null once it is all done. */
  next: CohortStepKey | null;
  started: boolean;
  /** Started and not yet archived: Running it shows as under way. */
  running: boolean;
};

/**
 * The one next thing. The planning steps in order; once the cohort has
 * ended, its archive; while the external assessment is within its 90 days
 * and not yet sat, the EISA; otherwise running it.
 */
export function nextStep(
  done: Record<CohortStepKey, boolean>,
  { ended, eisaDue = false }: { ended: boolean; eisaDue?: boolean },
): CohortStepKey | null {
  if (done.archive) return null;
  const planning = PLAN_STEPS.find((step) => !done[step]);
  if (planning) return planning;
  if (ended) return done.eisa || !eisaDue ? "archive" : "eisa";
  if (eisaDue && !done.eisa) return "eisa";
  return "run";
}

/** Whether a cohort's external assessment is within its 90 days (or past) and not yet sat. */
export function eisaWindow(eisaDate: string | null, today: string): { due: boolean; sat: boolean } {
  if (!eisaDate) return { due: false, sat: false };
  const opens = new Date(`${eisaDate}T00:00:00Z`);
  opens.setUTCDate(opens.getUTCDate() - EISA_LEAD_DAYS);
  const sat = eisaDate < today;
  return { due: !sat && opens.toISOString().slice(0, 10) <= today, sat };
}

export async function cohortJourney(session: AuthenticatedSession, cohortId: string): Promise<CohortJourney> {
  assertSessionCan(session, "enrolment:read_all");
  return withTenant(session.organisationId, async (tx) => {
    const [cohort] = await tx.select().from(cohorts).where(eq(cohorts.id, cohortId));
    if (!cohort) throw new CohortError("No such cohort.", "not_found");

    const [members] = await tx
      .select({ n: count() })
      .from(cohortMembers)
      .where(and(eq(cohortMembers.cohortId, cohortId), isNull(cohortMembers.leftAt)));
    const [dated] = await tx
      .select({ n: count() })
      .from(stepReleases)
      .where(and(eq(stepReleases.cohortId, cohortId), or(isNotNull(stepReleases.opensAfterDays), isNotNull(stepReleases.releasedAt))));
    const [sessions] = await tx.select({ n: count() }).from(cohortSessions).where(eq(cohortSessions.cohortId, cohortId));
    const [archived] = await tx
      .select({ n: count() })
      .from(cohortArchives)
      .where(and(eq(cohortArchives.cohortId, cohortId), inArray(cohortArchives.status, ["verified", "removed"])));

    const [inductions] = await tx
      .select({ n: count() })
      .from(cohortSessions)
      .where(and(eq(cohortSessions.cohortId, cohortId), eq(cohortSessions.kind, "induction")));

    // Access is granted by the welcome (D91): a learner has it once a link to
    // set a password has been sent, or once they have signed in at all.
    const [withAccess] = members.n
      ? await tx
          .select({ n: countDistinct(cohortMembers.userId) })
          .from(cohortMembers)
          .innerJoin(users, eq(users.id, cohortMembers.userId))
          .leftJoin(passwordSetTokens, eq(passwordSetTokens.userId, cohortMembers.userId))
          .where(
            and(
              eq(cohortMembers.cohortId, cohortId),
              isNull(cohortMembers.leftAt),
              or(isNotNull(users.lastLoginAt), isNotNull(passwordSetTokens.id)),
            ),
          )
      : [{ n: 0 }];

    const today = new Date().toISOString().slice(0, 10);
    const started = cohort.startDate <= today;
    const eisa = eisaWindow(cohort.eisaDate, today);
    const done: Record<CohortStepKey, boolean> = {
      learners: members.n > 0,
      // A cohort with everything open has nothing to plan.
      plan: cohort.releaseMode === "open" || dated.n > 0,
      sessions: sessions.n > 0,
      // Everybody has had the welcome, and the induction is on the calendar.
      induction: members.n > 0 && withAccess.n >= members.n && inductions.n > 0,
      // Running is under way once it has started; it is done when archived.
      run: archived.n > 0,
      // The external assessment has been sat.
      eisa: eisa.sat || archived.n > 0,
      archive: archived.n > 0,
    };
    const ended = cohort.status === "finished" || Boolean(cohort.endDate && cohort.endDate < today);
    const next = nextStep(done, { ended, eisaDue: eisa.due });

    return {
      cohort: { id: cohort.id, name: cohort.name, startDate: cohort.startDate, releaseMode: cohort.releaseMode },
      done,
      next,
      started,
      running: started && !done.archive && cohort.status !== "cancelled",
    };
  });
}
