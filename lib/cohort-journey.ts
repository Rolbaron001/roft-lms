import { and, count, countDistinct, eq, isNull, isNotNull, or, inArray } from "drizzle-orm";
import { withTenant } from "@/db/client";
import { cohortArchives, cohortMembers, cohortSessions, cohorts, enrolmentDocuments, stepReleases } from "@/db/schema";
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
 * The steps in the order the work is done (meeting of 3 December 2026, job
 * sheet D96), in two parts: planning the delivery (the learners, the
 * calendar, the class sessions), then administering the programme (running
 * it, the payment, the archive). Running it is a state the cohort is in, not
 * a step to finish. Payment comes after it, as a record of what the
 * provider's finance people did outside the platform (D73): nothing waits on
 * recording it. The cohort's own page is the map of these steps (D74).
 */
export const COHORT_STEPS = ["learners", "plan", "sessions", "run", "payment", "archive"] as const;
export type CohortStepKey = (typeof COHORT_STEPS)[number];

export const PLAN_STEPS: readonly CohortStepKey[] = ["learners", "plan", "sessions"];
export const ADMINISTER_STEPS: readonly CohortStepKey[] = ["run", "payment", "archive"];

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
 * The one next thing. The planning steps in order; then, before the start
 * date, the payment if it is not recorded; once the cohort has ended, its
 * archive; otherwise running it. Payment never stands in front of running it.
 */
export function nextStep(
  done: Record<CohortStepKey, boolean>,
  { started, ended }: { started: boolean; ended: boolean },
): CohortStepKey | null {
  const planning = PLAN_STEPS.find((step) => !done[step]);
  if (planning) return planning;
  if (done.archive) return null;
  if (!started && !done.payment) return "payment";
  if (ended) return "archive";
  return "run";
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

    // Learners paying their own way: each supplies an accepted proof of
    // payment instead, and when every one has, the cohort is paid for too.
    const [selfPaid] = members.n
      ? await tx
          .select({ n: countDistinct(enrolmentDocuments.userId) })
          .from(enrolmentDocuments)
          .innerJoin(cohortMembers, and(eq(cohortMembers.userId, enrolmentDocuments.userId), eq(cohortMembers.cohortId, cohortId), isNull(cohortMembers.leftAt)))
          .where(and(eq(enrolmentDocuments.kind, "proof_of_payment"), eq(enrolmentDocuments.verification, "accepted")))
      : [{ n: 0 }];

    const today = new Date().toISOString().slice(0, 10);
    const started = cohort.startDate <= today;
    const done: Record<CohortStepKey, boolean> = {
      payment: Boolean(cohort.paymentReceivedAt) || (members.n > 0 && selfPaid.n >= members.n),
      learners: members.n > 0,
      // A cohort with everything open has nothing to plan.
      plan: cohort.releaseMode === "open" || dated.n > 0,
      sessions: sessions.n > 0,
      // Running is under way once it has started; it is done when archived.
      run: archived.n > 0,
      archive: archived.n > 0,
    };
    const ended = cohort.status === "finished" || Boolean(cohort.endDate && cohort.endDate < today);
    const next = nextStep(done, { started, ended });

    return {
      cohort: { id: cohort.id, name: cohort.name, startDate: cohort.startDate, releaseMode: cohort.releaseMode },
      done,
      next,
      started,
      running: started && !done.archive && cohort.status !== "cancelled",
    };
  });
}
