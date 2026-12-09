import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { withTenant } from "@/db/client";
import { cohortMembers, cohortSessions, cohorts, users } from "@/db/schema";
import { recordAudit } from "./audit";
import { raise, usersWithRole } from "./notifications";
import { assertSessionCan, type AuthenticatedSession } from "./session";
import { CohortError } from "./cohorts";
import { inReach, reachWithin } from "./staff-scope";
import { cohortLifecycle } from "./cohort-lifecycle";
import { sendWelcome } from "./welcome";
import { writtenDay } from "./date-format";

/**
 * What a person records in Heidi's life cycle (job sheet D99), because the
 * platform cannot know it for itself: how many places the client booked, the
 * activation, the EISA entries, the mock scores and the final outcomes.
 */

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const todayIso = () => new Date().toISOString().slice(0, 10);

export async function cohortInReach(session: AuthenticatedSession, cohortId: string) {
  return withTenant(session.organisationId, async (tx) => {
    const [cohort] = await tx.select().from(cohorts).where(eq(cohorts.id, cohortId));
    if (!cohort) throw new CohortError("No such cohort.", "not_found");
    if (!inReach(await reachWithin(tx, session), { cohortId })) {
      throw new CohortError("This is not one of the programmes you are assigned to.", "not_permitted");
    }
    return cohort;
  });
}

/** How many learners the client booked places for; null for as many as are on it. */
export async function setExpectedLearners(session: AuthenticatedSession, cohortId: string, expected: number | null) {
  assertSessionCan(session, "enrolment:manage");
  if (expected !== null && (!Number.isInteger(expected) || expected < 1 || expected > 10_000)) {
    throw new CohortError("Give the number of places as a whole number.", "invalid");
  }
  const before = await cohortInReach(session, cohortId);
  await withTenant(session.organisationId, async (tx) => {
    await tx.update(cohorts).set({ expectedLearners: expected, updatedAt: new Date() }).where(eq(cohorts.id, cohortId));
    await recordAudit(tx, {
      organisationId: session.organisationId,
      actorId: session.userId,
      action: "cohort.expected_learners",
      entityType: "cohort",
      entityId: cohortId,
      before: { expectedLearners: before.expectedLearners },
      after: { expectedLearners: expected },
    });
  });
}

/** The mock EISA's pass mark for this cohort, as a whole percentage. */
export async function setMockPassMark(session: AuthenticatedSession, cohortId: string, mark: number) {
  assertSessionCan(session, "enrolment:manage");
  if (!Number.isInteger(mark) || mark < 1 || mark > 100) {
    throw new CohortError("Give the pass mark as a whole percentage, 1 to 100.", "invalid");
  }
  const before = await cohortInReach(session, cohortId);
  if (before.mockPassMark === mark) return;
  await withTenant(session.organisationId, async (tx) => {
    await tx.update(cohorts).set({ mockPassMark: mark, updatedAt: new Date() }).where(eq(cohorts.id, cohortId));
    await recordAudit(tx, {
      organisationId: session.organisationId,
      actorId: session.userId,
      action: "cohort.mock_pass_mark",
      entityType: "cohort",
      entityId: cohortId,
      before: { mockPassMark: before.mockPassMark },
      after: { mockPassMark: mark },
    });
  });
}

/**
 * Activates the cohort (her stage 4): its learners are given access to the
 * material, and each is sent the welcome pack (her trigger 1). A learner who
 * has never signed in gets the welcome with their link to set a password; one
 * who already has a password is told the cohort is open. Both are sent the
 * induction's calendar invitation where an induction is on the calendar.
 *
 * Refused until every gate holds: the payment, the learners, the QCTO
 * submission (for a programme the QCTO is told about), the calendar and the
 * class sessions.
 */
export async function activateCohort(
  session: AuthenticatedSession,
  cohortId: string,
  input: { message?: string; now?: Date } = {},
): Promise<{ welcomed: number; told: number }> {
  assertSessionCan(session, "enrolment:manage");
  const lifecycle = await cohortLifecycle(session, cohortId);
  if (lifecycle.facts.activated) throw new CohortError("This cohort is already active.", "invalid");
  if (!lifecycle.canActivate) {
    throw new CohortError(`Not yet: ${lifecycle.gates.filter((gate) => !gate.ok).map((gate) => GATE_WORDS[gate.key]).join("; ")}.`, "invalid");
  }
  const now = input.now ?? new Date();

  const { induction, members, cohortName } = await withTenant(session.organisationId, async (tx) => {
    const [cohort] = await tx.select({ name: cohorts.name }).from(cohorts).where(eq(cohorts.id, cohortId));
    await tx.update(cohorts).set({ activatedAt: now, activatedById: session.userId, updatedAt: now }).where(eq(cohorts.id, cohortId));
    const [first] = await tx
      .select({ id: cohortSessions.id, date: cohortSessions.scheduledDate, startTime: cohortSessions.startTime, meetingUrl: cohortSessions.meetingUrl, venue: cohortSessions.venue })
      .from(cohortSessions)
      .where(and(eq(cohortSessions.cohortId, cohortId), eq(cohortSessions.kind, "induction"), inArray(cohortSessions.status, ["scheduled", "postponed"])))
      .orderBy(asc(cohortSessions.scheduledDate), asc(cohortSessions.startTime))
      .limit(1);
    const people = await tx
      .select({ userId: cohortMembers.userId, lastLoginAt: users.lastLoginAt })
      .from(cohortMembers)
      .innerJoin(users, eq(users.id, cohortMembers.userId))
      .where(and(eq(cohortMembers.cohortId, cohortId), isNull(cohortMembers.leftAt), eq(users.status, "active")));
    await recordAudit(tx, {
      organisationId: session.organisationId,
      actorId: session.userId,
      action: "cohort.activated",
      entityType: "cohort",
      entityId: cohortId,
      after: { activatedAt: now.toISOString(), learners: people.length },
    });
    return { induction: first ?? null, members: people, cohortName: cohort?.name ?? "your cohort" };
  });

  const inductionLine = induction
    ? `Your induction is on ${writtenDay(induction.date)}${induction.startTime ? ` at ${induction.startTime.slice(0, 5)}` : ""}${induction.venue ? `, ${induction.venue}` : ""}${induction.meetingUrl ? `, online at ${induction.meetingUrl}` : ""}.`
    : "";
  const message = [inductionLine, (input.message ?? "").trim()].filter(Boolean).join("\n\n");

  // Never signed in: the welcome, with the link to set a password.
  const newcomers = members.filter((member) => member.lastLoginAt === null).map((member) => member.userId);
  const welcomed = newcomers.length > 0 ? await sendWelcome(session, { cohortId, userIds: newcomers, message, now }) : 0;

  // Already have a password: told the cohort is open. Everybody: the induction's invitation.
  const returning = members.filter((member) => member.lastLoginAt !== null).map((member) => member.userId);
  await withTenant(session.organisationId, async (tx) => {
    for (const userId of returning) {
      await raise(tx, {
        organisationId: session.organisationId,
        userId,
        kind: "cohort.activated",
        subject: `${cohortName} is open`,
        body: [`${cohortName} is open. Your programme's material is now available.`, message].filter(Boolean).join("\n\n"),
        linkPath: "/",
        entityType: "cohort",
        entityId: cohortId,
        dedupeKey: `cohort.activated:${cohortId}:${userId}`,
        channels: ["in_app", "email"],
      });
    }
    if (induction) {
      for (const member of members) {
        await raise(tx, {
          organisationId: session.organisationId,
          userId: member.userId,
          kind: "cohort.induction_invite",
          subject: `Induction: ${cohortName}`,
          body: `${inductionLine} The calendar invitation with this email puts it in your calendar.`,
          linkPath: "/my-calendar",
          entityType: "cohort_session",
          entityId: induction.id,
          dedupeKey: `cohort.induction_invite:${induction.id}:${induction.date}:${induction.startTime ?? ""}:${member.userId}`,
          channels: ["email"],
        });
      }
    }
  });

  return { welcomed, told: returning.length };
}

/** The gates, in words, for a refusal. */
const GATE_WORDS: Record<string, string> = {
  payment: "record the payment under Payments",
  learners: "enrol every learner the client booked",
  qcto: "submit every learner's LEISA to the QCTO",
  plan: "plan the calendar",
  sessions: "add the class sessions",
};

/** Entering learners for the EISA: submitted to the quality partner, then confirmed; null withdraws. */
export async function recordEisaEntries(
  session: AuthenticatedSession,
  cohortId: string,
  input: { userIds: string[]; status: "submitted" | "confirmed" | null; on?: string },
): Promise<number> {
  assertSessionCan(session, "enrolment:manage");
  if (input.userIds.length === 0) throw new CohortError("Select at least one learner.", "invalid");
  const on = input.status ? (input.on ?? todayIso()) : null;
  if (on && !ISO.test(on)) throw new CohortError("Give the date as YYYY-MM-DD.", "invalid");
  await cohortInReach(session, cohortId);
  return withTenant(session.organisationId, async (tx) => {
    const changed = await tx
      .update(cohortMembers)
      .set({ eisaRegistration: input.status, eisaRegistrationOn: on })
      .where(and(eq(cohortMembers.cohortId, cohortId), inArray(cohortMembers.userId, input.userIds), isNull(cohortMembers.leftAt)))
      .returning({ userId: cohortMembers.userId });
    await recordAudit(tx, {
      organisationId: session.organisationId,
      actorId: session.userId,
      action: "cohort.eisa_entries",
      entityType: "cohort",
      entityId: cohortId,
      after: { learners: changed.length, status: input.status, on },
    });
    return changed.length;
  });
}

/**
 * The candidate registration number the assessment quality partner gave the
 * learner on accepting the entry (D124). Only for a learner entered for the
 * EISA; an empty value clears it.
 */
export async function recordCandidateNumber(
  session: AuthenticatedSession,
  cohortId: string,
  input: { userId: string; number: string },
): Promise<void> {
  assertSessionCan(session, "enrolment:manage");
  const number = input.number.trim();
  if (number.length > 60) throw new CohortError("The candidate number is too long.", "invalid");
  await cohortInReach(session, cohortId);
  await withTenant(session.organisationId, async (tx) => {
    const [member] = await tx
      .select({ registration: cohortMembers.eisaRegistration, current: cohortMembers.eisaCandidateNumber })
      .from(cohortMembers)
      .where(and(eq(cohortMembers.cohortId, cohortId), eq(cohortMembers.userId, input.userId)));
    if (!member) throw new CohortError("That learner is not on this cohort.", "invalid");
    if ((member.current ?? "") === number) return;
    if (number && !member.registration) {
      throw new CohortError("Enter the learner for the EISA before recording their candidate number.", "invalid");
    }
    await tx
      .update(cohortMembers)
      .set({ eisaCandidateNumber: number || null })
      .where(and(eq(cohortMembers.cohortId, cohortId), eq(cohortMembers.userId, input.userId)));
    await recordAudit(tx, {
      organisationId: session.organisationId,
      actorId: session.userId,
      action: "cohort.eisa_candidate_number",
      entityType: "cohort",
      entityId: cohortId,
      before: { userId: input.userId, number: member.current },
      after: { userId: input.userId, number: number || null },
    });
  });
}

/**
 * A learner's mock EISA score. Below the cohort's pass mark the learner needs
 * remediation, and the cohort's facilitator is told to schedule a targeted
 * revision session (her trigger 4).
 */
export async function recordMock(
  session: AuthenticatedSession,
  cohortId: string,
  input: { userId: string; score: number | null; on?: string; note?: string },
): Promise<"ready" | "needs_remediation" | "cleared"> {
  assertSessionCan(session, "enrolment:manage");
  if (input.score !== null && (!Number.isInteger(input.score) || input.score < 0 || input.score > 100)) {
    throw new CohortError("Give the mock score as a whole percentage, 0 to 100.", "invalid");
  }
  const on = input.score === null ? null : (input.on || todayIso());
  if (on && !ISO.test(on)) throw new CohortError("Give the date as YYYY-MM-DD.", "invalid");
  const cohort = await cohortInReach(session, cohortId);
  return withTenant(session.organisationId, async (tx) => {
    const [member] = await tx
      .update(cohortMembers)
      .set({ mockScore: input.score, mockOn: on, mockNote: input.note?.trim().slice(0, 1000) || null })
      .where(and(eq(cohortMembers.cohortId, cohortId), eq(cohortMembers.userId, input.userId), isNull(cohortMembers.leftAt)))
      .returning({ userId: cohortMembers.userId });
    if (!member) throw new CohortError("That learner is not on this cohort.", "not_found");
    await recordAudit(tx, {
      organisationId: session.organisationId,
      actorId: session.userId,
      action: "cohort.mock_recorded",
      entityType: "cohort",
      entityId: cohortId,
      after: { userId: input.userId, score: input.score, on },
    });
    if (input.score === null) return "cleared";
    if (input.score >= cohort.mockPassMark) return "ready";

    const [learner] = await tx.select({ firstName: users.firstName, lastName: users.lastName }).from(users).where(eq(users.id, input.userId));
    const name = learner ? `${learner.firstName} ${learner.lastName}` : "A learner";
    const told = cohort.facilitatorId ? [cohort.facilitatorId] : await usersWithRole(tx, "tenant_admin");
    for (const userId of told) {
      await raise(tx, {
        organisationId: session.organisationId,
        userId,
        kind: "cohort.mock_remediation",
        subject: `${name} needs remediation before the EISA`,
        body: `${name} scored ${input.score}% in the mock EISA on ${cohort.name}, below the pass mark of ${cohort.mockPassMark}%. Schedule a targeted revision session.`,
        linkPath: `/cohorts/${cohortId}/sessions`,
        entityType: "cohort",
        entityId: cohortId,
        dedupeKey: `cohort.mock_remediation:${cohortId}:${input.userId}:${on}:${userId}`,
        channels: ["in_app", "email"],
      });
    }
    return "needs_remediation";
  });
}

/** A learner's final EISA outcome; null clears it. Dropping out is recorded by removing them from the cohort. */
export async function recordOutcome(
  session: AuthenticatedSession,
  cohortId: string,
  input: { userId: string; outcome: "competent" | "not_yet_competent" | null; on?: string },
) {
  assertSessionCan(session, "enrolment:manage");
  const on = input.outcome ? (input.on || todayIso()) : null;
  if (on && !ISO.test(on)) throw new CohortError("Give the date as YYYY-MM-DD.", "invalid");
  await cohortInReach(session, cohortId);
  await withTenant(session.organisationId, async (tx) => {
    const [member] = await tx
      .update(cohortMembers)
      .set({ finalOutcome: input.outcome, finalOutcomeOn: on })
      .where(and(eq(cohortMembers.cohortId, cohortId), eq(cohortMembers.userId, input.userId), isNull(cohortMembers.leftAt)))
      .returning({ userId: cohortMembers.userId });
    if (!member) throw new CohortError("That learner is not on this cohort.", "not_found");
    await recordAudit(tx, {
      organisationId: session.organisationId,
      actorId: session.userId,
      action: "cohort.outcome_recorded",
      entityType: "cohort",
      entityId: cohortId,
      after: { userId: input.userId, outcome: input.outcome, on },
    });
  });
}
