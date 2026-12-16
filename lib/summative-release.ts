import { and, desc, eq, inArray, isNull, notInArray } from "drizzle-orm";
import { withPlatformScope, withTenant, type TenantDatabase } from "@/db/client";
import { assessmentDecisions, assessmentSubmissions, assessments, cohortMembers, cohorts, organisations, summativeReleases } from "@/db/schema";
import { recordAudit } from "./audit";
import { requestFeedbackWithin } from "./feedback";
import { raise } from "./notifications";
import { assertSessionCan, type AuthenticatedSession } from "./session";

/**
 * A cohort's summative results are released together, after internal
 * moderation (job sheet D136, meeting of 15 December 2026: "2 to 3 weeks of
 * internal moderation before feedback"; "a learner feedback form sent
 * automatically when summative results are released").
 *
 * Until then a learner on a cohort sees their summative as handed in and
 * waiting, whatever the assessor and moderator have decided. A learner on no
 * cohort, an individual enrolment, is not held: there is no cohort to release
 * with.
 *
 * Released by the morning sweep (scripts/notify.mts, daily) once every decision is settled and the
 * moderation period has run from the first hand-in, or earlier by a person
 * with "Release results now". Either way the learners are told, and the
 * feedback form for that summative goes to the cohort, once.
 */

/**
 * The internal moderation period, from the first hand-in. The roll-out
 * schedule's own default (lib/studio/plan.ts) gives the same 21 days between a
 * summative and its feedback.
 */
export const MODERATION_DAYS = 21;
const DAY = 24 * 60 * 60 * 1000;

/** Statuses of a decision still being worked on: not a result anybody may rely on. */
const UNSETTLED = ["draft", "submitted", "assessed", "referred_back"] as const;

/** The learner's open cohorts. */
async function cohortsOf(tx: TenantDatabase, userId: string): Promise<string[]> {
  const rows = await tx
    .select({ cohortId: cohortMembers.cohortId })
    .from(cohortMembers)
    .where(and(eq(cohortMembers.userId, userId), isNull(cohortMembers.leftAt)));
  return rows.map((row) => row.cohortId);
}

/**
 * Whether a learner may see their result on this assessment yet. Workbooks are
 * never held: their feedback is the facilitator's to return.
 */
export async function resultReleased(tx: TenantDatabase, userId: string, assessmentId: string, purpose: string): Promise<boolean> {
  if (purpose !== "summative") return true;
  const mine = await cohortsOf(tx, userId);
  if (mine.length === 0) return true;
  const [released] = await tx
    .select({ id: summativeReleases.id })
    .from(summativeReleases)
    .where(and(eq(summativeReleases.assessmentId, assessmentId), inArray(summativeReleases.cohortId, mine)))
    .limit(1);
  return Boolean(released);
}

/** Whether a learner's result on this summative is held back now, for the decision's own message to wait. */
export async function resultHeld(tx: TenantDatabase, userId: string, assessmentId: string, purpose: string): Promise<boolean> {
  return !(await resultReleased(tx, userId, assessmentId, purpose));
}

export type ReleaseState = {
  assessmentId: string;
  title: string;
  handedIn: number;
  settled: number;
  /** When the morning sweep releases them, if everything is settled by then. */
  due: Date | null;
  /** The moderation period is over; only unsettled decisions hold it back. */
  periodOver: boolean;
  releasedAt: Date | null;
  automatic: boolean;
};

/** Each summative the cohort's learners have handed in, and where its release stands. */
export async function cohortReleases(tx: TenantDatabase, cohortId: string, now = new Date()): Promise<ReleaseState[]> {
  const members = await tx
    .select({ userId: cohortMembers.userId })
    .from(cohortMembers)
    .where(and(eq(cohortMembers.cohortId, cohortId), isNull(cohortMembers.leftAt)));
  if (members.length === 0) return [];
  const rows = await tx
    .select({
      assessmentId: assessmentSubmissions.assessmentId,
      userId: assessmentSubmissions.userId,
      status: assessmentSubmissions.status,
      attempt: assessmentSubmissions.attemptNumber,
      submittedAt: assessmentSubmissions.submittedAt,
      title: assessments.title,
    })
    .from(assessmentSubmissions)
    .innerJoin(assessments, eq(assessments.id, assessmentSubmissions.assessmentId))
    .where(
      and(
        eq(assessments.purpose, "summative"),
        inArray(assessmentSubmissions.userId, members.map((m) => m.userId)),
        notInArray(assessmentSubmissions.status, ["draft"]),
      ),
    )
    .orderBy(desc(assessmentSubmissions.attemptNumber));
  const releases = await tx.select().from(summativeReleases).where(eq(summativeReleases.cohortId, cohortId));

  const byAssessment = new Map<string, typeof rows>();
  for (const row of rows) byAssessment.set(row.assessmentId, [...(byAssessment.get(row.assessmentId) ?? []), row]);
  const out: ReleaseState[] = [];
  for (const [assessmentId, all] of byAssessment) {
    // Each learner's latest attempt.
    const latest = new Map<string, (typeof all)[number]>();
    for (const row of all) if (!latest.has(row.userId)) latest.set(row.userId, row);
    const attempts = [...latest.values()];
    const first = attempts.map((a) => a.submittedAt).filter((d): d is Date => !!d).sort((a, b) => a.getTime() - b.getTime())[0] ?? null;
    const release = releases.find((r) => r.assessmentId === assessmentId);
    const due = first ? new Date(first.getTime() + MODERATION_DAYS * DAY) : null;
    out.push({
      assessmentId,
      title: all[0].title,
      handedIn: attempts.length,
      settled: attempts.filter((a) => !(UNSETTLED as readonly string[]).includes(a.status)).length,
      due,
      periodOver: due !== null && due <= now,
      releasedAt: release?.releasedAt ?? null,
      automatic: release ? release.releasedById === null : false,
    });
  }
  return out.sort((a, b) => a.title.localeCompare(b.title));
}

/** The cohort page's list, read after the page has checked the person may see the cohort. */
export async function cohortReleaseList(session: AuthenticatedSession, cohortId: string): Promise<ReleaseState[]> {
  return withTenant(session.organisationId, (tx) => cohortReleases(tx, cohortId));
}

/**
 * Releases a cohort's results on one summative: records it, tells each learner
 * whose result is settled, and sends the cohort the feedback form for it.
 * Does nothing if already released.
 */
async function releaseWithin(
  tx: TenantDatabase,
  input: { organisationId: string; cohortId: string; assessmentId: string; releasedById: string | null },
): Promise<boolean> {
  const [created] = await tx
    .insert(summativeReleases)
    .values({ organisationId: input.organisationId, cohortId: input.cohortId, assessmentId: input.assessmentId, releasedById: input.releasedById })
    .onConflictDoNothing()
    .returning();
  if (!created) return false;

  const [assessment] = await tx.select({ title: assessments.title }).from(assessments).where(eq(assessments.id, input.assessmentId));
  const [cohort] = await tx.select({ facilitatorId: cohorts.facilitatorId }).from(cohorts).where(eq(cohorts.id, input.cohortId));
  const members = await tx
    .select({ userId: cohortMembers.userId })
    .from(cohortMembers)
    .where(and(eq(cohortMembers.cohortId, input.cohortId), isNull(cohortMembers.leftAt)));
  const settled = members.length
    ? await tx
        .select({ id: assessmentSubmissions.id, userId: assessmentSubmissions.userId, assessorId: assessmentDecisions.assessorId })
        .from(assessmentSubmissions)
        .leftJoin(assessmentDecisions, eq(assessmentDecisions.submissionId, assessmentSubmissions.id))
        .where(
          and(
            eq(assessmentSubmissions.assessmentId, input.assessmentId),
            inArray(assessmentSubmissions.userId, members.map((m) => m.userId)),
            inArray(assessmentSubmissions.status, ["finalised", "moderated"]),
          ),
        )
    : [];

  // The form is sent in somebody's name: who released it, else the cohort's facilitator, else the assessor.
  const sender = input.releasedById ?? cohort?.facilitatorId ?? settled.find((s) => s.assessorId)?.assessorId ?? null;
  const request = sender
    ? await requestFeedbackWithin(tx, { organisationId: input.organisationId, sentById: sender, cohortId: input.cohortId, assessmentId: input.assessmentId })
    : null;

  for (const learner of new Set(settled.map((s) => s.userId))) {
    await raise(tx, {
      organisationId: input.organisationId,
      userId: learner,
      kind: "assessment.decided",
      subject: `Your result for "${assessment?.title ?? "your summative assessment"}" is released`,
      body: request
        ? "Your result and your assessor's comments are ready to read. Please also tell us how this part of the programme went: the feedback form is open for 48 hours."
        : "Your result and your assessor's comments are ready to read.",
      linkPath: request ? `/feedback/${request.id}` : undefined,
      entityType: "summative_release",
      entityId: created.id,
      dedupeKey: `released:${created.id}:${learner}`,
      channels: ["in_app", "email"],
    });
  }

  await recordAudit(tx, {
    organisationId: input.organisationId,
    actorId: input.releasedById,
    action: input.releasedById ? "summative.results_released" : "summative.results_released_automatically",
    entityType: "summative_release",
    entityId: created.id,
    after: { cohortId: input.cohortId, assessmentId: input.assessmentId, learnersTold: new Set(settled.map((s) => s.userId)).size, feedbackRequestId: request?.id ?? null },
  });
  return true;
}

/** "Release results now", by a person who manages sessions. */
export async function releaseResultsNow(session: AuthenticatedSession, cohortId: string, assessmentId: string): Promise<boolean> {
  assertSessionCan(session, "session:manage");
  return withTenant(session.organisationId, (tx) => releaseWithin(tx, { organisationId: session.organisationId, cohortId, assessmentId, releasedById: session.userId }));
}

/** The morning sweep for one provider: releases what is settled and past its moderation period. */
export async function releaseSweep(organisationId: string, now = new Date()): Promise<{ released: number; waiting: number }> {
  return withTenant(organisationId, async (tx) => {
    const open = await tx.select({ id: cohorts.id }).from(cohorts).where(notInArray(cohorts.status, ["cancelled"]));
    let released = 0;
    let waiting = 0;
    for (const cohort of open) {
      for (const state of await cohortReleases(tx, cohort.id, now)) {
        if (state.releasedAt) continue;
        const ready = state.settled === state.handedIn && state.periodOver;
        if (!ready) {
          waiting += 1;
          continue;
        }
        if (await releaseWithin(tx, { organisationId, cohortId: cohort.id, assessmentId: state.assessmentId, releasedById: null })) released += 1;
      }
    }
    return { released, waiting };
  });
}

export async function releaseSweepAllTenants(now = new Date()) {
  const tenants = await withPlatformScope("summative results released after moderation across providers", (tx) =>
    tx.select({ id: organisations.id, name: organisations.displayName }).from(organisations).where(eq(organisations.status, "active")),
  );
  const results: { tenant: string; result: { released: number; waiting: number } }[] = [];
  for (const tenant of tenants) results.push({ tenant: tenant.name, result: await releaseSweep(tenant.id, now) });
  return results;
}
