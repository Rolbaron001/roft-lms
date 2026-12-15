import { and, asc, count, desc, eq, gt, gte, inArray, isNull, lte } from "drizzle-orm";
import { withPlatformScope, withTenant, type TenantDatabase } from "@/db/client";
import { dayFrom } from "./schedule";
import { DEFAULT_TIME_ZONE, dateInZone } from "./timezone";
import {
  stepReleases,
  courseSteps,
  cohortMembers,
  cohortSessions,
  cohorts,
  assessmentSubmissions,
  assessments,
  courses,
  enrolments,
  moderationQueue,
  notifications,
  organisations,
  userRoles,
  users,
} from "@/db/schema";
import type { AuthenticatedSession } from "./session";
import { writtenDay } from "./date-format";
import { heldInClassroom } from "./classroom-rules";

/**
 * Notifications.
 *
 * Written down first, delivered separately. Two consequences worth stating:
 *
 *   - A message is never lost because sending failed, and the absence of a
 *     mail server is not a reason to skip recording that somebody should have
 *     been told. Whatever queues now goes out when SMTP is configured.
 *   - Every notification carries a dedupe key. A nightly job scanning for
 *     overdue training would otherwise send the same reminder every night,
 *     which is how people learn to ignore notifications entirely.
 *
 * In-app is a first-class channel, not a consolation. An assessor signing in
 * to "three submissions waiting" has been told, and told at the moment they
 * can act.
 */

export type NotificationKind =
  | "enrolment.assigned"
  | "enrolment.due_soon"
  | "enrolment.overdue"
  | "assessment.waiting"
  | "moderation.waiting"
  | "assessment.referred_back"
  | "assessment.decided"
  /** To the learner: their workbook is marked and back with them (14 October 2026). */
  | "assessment.feedback_returned"
  /** A facilitator's new discussion, and a reply in one you have posted in (14 October 2026). */
  | "discussion.started"
  | "discussion.reply"
  | "certificate.issued"
  | "programme.step_unlocked"
  | "course.new_version"
  /**
   * Handoffs that previously told nobody.
   *
   * Each of these is a point where the platform works out that somebody else
   * now has to act. Until the functional review of 11 September they all simply
   * changed a status and waited for the right person to open the right screen.
   * The workplace one mattered most: a coach is the employer's supervisor
   * rather than provider staff, so they have no reason to log in at all.
   */
  | "workplace.signature_wanted"
  | "workplace.signed"
  | "workplace.returned"
  | "appeal.lodged"
  | "grievance.lodged"
  /** To the learner, about their own appeal or grievance (12 October 2026). */
  | "appeal.acknowledged"
  | "appeal.resolved"
  | "grievance.acknowledged"
  | "grievance.decided"
  | "statutory.due_soon"
  | "statutory.overdue"
  /** A scheduled session a week ahead, and one called off after being announced. */
  | "session.announced"
  | "session.cancelled"
  /**
   * The LMS classroom (D41): a class the day before and fifteen minutes
   * before, and, to its facilitator, a register filled in from the classroom.
   */
  | "class.reminder"
  | "class.register_to_check"
  /** To the facilitator: the class's transcript is ready to check and publish (D41 phase B). */
  | "class.record_ready"
  /** To the cohort's learners: a class's notes are published to read (D41 phase C). */
  | "class.notes_published"
  /** To the cohort's learners: their facilitator's announcement (D52, 17 November 2026). */
  | "cohort.announcement"
  /** To a learner: the cohort's welcome, with their link to set a password (D91, 3 December 2026). */
  | "cohort.welcome"
  /**
   * A cohort's evidentiary checklist (D130, 15 December 2026): the link to
   * the outside party, their reminders, a document returned to them, and a
   * note to staff when something is provided.
   */
  | "checklist.invite"
  | "checklist.reminder"
  | "checklist.returned"
  | "checklist.provided"
  /**
   * Heidi's life cycle (D99): a cohort activated, to learners who already
   * have a password; the induction's calendar invitation; a mock EISA below
   * the pass mark, to the facilitator; work 48 hours overdue, to the learner
   * and facilitator; and the EISA's 90 days opening, to the administrators.
   */
  | "cohort.activated"
  | "cohort.induction_invite"
  | "cohort.mock_remediation"
  | "assessment.overdue_48h"
  | "cohort.eisa_window"
  /** A workplace coach's signed record, and a coach's message to staff (D52 (8) to (10)). */
  | "coach.record"
  | "coach.message";

export type RaiseInput = {
  organisationId: string;
  userId: string;
  kind: NotificationKind;
  subject: string;
  body: string;
  linkPath?: string;
  entityType?: string;
  entityId?: string;
  dedupeKey: string;
  /** In-app only by default; email is added when it is worth an interruption. */
  channels?: ("in_app" | "email")[];
};

/**
 * Records a notification, or does nothing if the same one already exists.
 *
 * Takes a transaction so a notification is raised with the thing that caused
 * it: if the enrolment rolls back, so does the message telling somebody about
 * it. A notification about something that did not happen is worse than none.
 */
export async function raise(
  tx: TenantDatabase,
  input: RaiseInput,
): Promise<void> {
  const channels = input.channels ?? ["in_app"];

  await tx
    .insert(notifications)
    .values(
      channels.map((channel) => ({
        organisationId: input.organisationId,
        userId: input.userId,
        channel,
        kind: input.kind,
        subject: input.subject,
        body: input.body,
        linkPath: input.linkPath ?? null,
        entityType: input.entityType ?? null,
        entityId: input.entityId ?? null,
        dedupeKey: input.dedupeKey,
        // In-app messages are "delivered" the moment they are written; there
        // is nowhere else for them to go.
        status: channel === "in_app" ? ("sent" as const) : ("pending" as const),
        sentAt: channel === "in_app" ? new Date() : null,
      })),
    )
    .onConflictDoNothing();
}

/** Everyone in the tenant holding a role, for notifications aimed at a job. */
export async function usersWithRole(
  tx: TenantDatabase,
  role:
    | "assessor"
    | "moderator"
    | "tenant_admin"
    | "line_manager"
    | "skills_development_facilitator",
): Promise<string[]> {
  const rows = await tx
    .select({ userId: userRoles.userId })
    .from(userRoles)
    .innerJoin(users, eq(users.id, userRoles.userId))
    .where(
      and(
        eq(userRoles.role, role),
        isNull(userRoles.revokedAt),
        eq(users.status, "active"),
      ),
    );

  return [...new Set(rows.map((row) => row.userId))];
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

export async function myNotifications(
  session: AuthenticatedSession,
  options: { unreadOnly?: boolean; limit?: number } = {},
) {
  return withTenant(session.organisationId, (tx) =>
    tx
      .select({
        id: notifications.id,
        kind: notifications.kind,
        subject: notifications.subject,
        body: notifications.body,
        linkPath: notifications.linkPath,
        createdAt: notifications.createdAt,
        readAt: notifications.readAt,
      })
      .from(notifications)
      .where(
        and(
          eq(notifications.userId, session.userId),
          eq(notifications.channel, "in_app"),
          options.unreadOnly ? isNull(notifications.readAt) : undefined,
        ),
      )
      .orderBy(desc(notifications.createdAt))
      .limit(options.limit ?? 50),
  );
}

export async function unreadCount(
  session: AuthenticatedSession,
): Promise<number> {
  const [row] = await withTenant(session.organisationId, (tx) =>
    tx
      .select({ total: count() })
      .from(notifications)
      .where(
        and(
          eq(notifications.userId, session.userId),
          eq(notifications.channel, "in_app"),
          isNull(notifications.readAt),
        ),
      ),
  );

  return row?.total ?? 0;
}

export async function markRead(
  session: AuthenticatedSession,
  notificationId: string,
) {
  await withTenant(session.organisationId, (tx) =>
    tx
      .update(notifications)
      .set({ readAt: new Date() })
      // Scoped to the reader: marking somebody else's notification read would
      // hide something they had not seen.
      .where(
        and(
          eq(notifications.id, notificationId),
          eq(notifications.userId, session.userId),
        ),
      ),
    { ownSitting: true },
  );
}

export async function markAllRead(session: AuthenticatedSession) {
  await withTenant(session.organisationId, (tx) =>
    tx
      .update(notifications)
      .set({ readAt: new Date() })
      .where(
        and(
          eq(notifications.userId, session.userId),
          eq(notifications.channel, "in_app"),
          isNull(notifications.readAt),
        ),
      ),
    { ownSitting: true },
  );
}

// ---------------------------------------------------------------------------
// The scheduled sweep
// ---------------------------------------------------------------------------

/** Bucket a date into a week, so a reminder repeats weekly rather than nightly. */
function weekBucket(date = new Date()): string {
  const copy = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  );
  copy.setUTCDate(copy.getUTCDate() - copy.getUTCDay());
  return copy.toISOString().slice(0, 10);
}

export type SweepResult = {
  dueSoon: number;
  overdue: number;
  awaitingAssessor: number;
  awaitingModerator: number;
  /** Steps on a cohort schedule that opened today, or fell due today. */
  stepsOpened: number;
  stepsDue: number;
  /** Learners whose QCTO enrolment notification is close, or past. */
  statutoryDueSoon: number;
  statutoryOverdue: number;
  /** Sessions announced to the people expected at them. */
  sessionsAnnounced: number;
};

/** "Tuesday, 6 October 2026", for a date held as YYYY-MM-DD. */
function spokenDate(day: string): string {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString("en-ZA", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** What a session announcement says: when, and how to be there. */
export function sessionAnnouncement(row: {
  title: string | null;
  kind: string;
  cohortName: string;
  scheduledDate: string;
  startTime: string | null;
  endTime: string | null;
  deliveryMode: string;
  meetingUrl: string | null;
  venue: string | null;
}): { subject: string; body: string } {
  const name = row.title ?? `${row.kind.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase())}`;
  const when = `${spokenDate(row.scheduledDate)}${
    row.startTime ? `, ${row.startTime}${row.endTime ? ` to ${row.endTime}` : ""}` : ""
  }`;
  const where = [
    row.deliveryMode !== "in_person" && row.meetingUrl ? `Join online: ${row.meetingUrl}` : null,
    row.deliveryMode !== "virtual" && row.venue ? `Venue: ${row.venue}` : null,
  ].filter(Boolean);
  return {
    subject: `${name}, ${row.cohortName}: ${when}`,
    body: [`${name} for ${row.cohortName} is on ${when}.`, ...where].join("\n"),
  };
}

/**
 * Looks for things somebody should be told about and queues the messages.
 *
 * Run on a schedule. Safe to run repeatedly: the dedupe key means a second run
 * on the same day changes nothing.
 */
export async function sweepTenant(
  organisationId: string,
  now = new Date(),
): Promise<SweepResult> {
  const result: SweepResult = {
    dueSoon: 0,
    overdue: 0,
    awaitingAssessor: 0,
    awaitingModerator: 0,
    stepsOpened: 0,
    stepsDue: 0,
    statutoryDueSoon: 0,
    statutoryOverdue: 0,
    sessionsAnnounced: 0,
  };

  // Meetings in the provider's Google Meet or Teams for the coming week's
  // classes still without one, so the announcement below carries the link
  // (D41). A service refusing is logged there and never stops the sweep.
  try {
    const { ensureMeetings } = await import("./meetings");
    await ensureMeetings(organisationId, now);
  } catch (error) {
    console.error("meetings not created in the sweep", { organisationId, message: error instanceof Error ? error.message : "unknown" });
  }

  await withTenant(organisationId, async (tx) => {
    const week = weekBucket(now);
    const soon = new Date(now.getTime() + 7 * 86_400_000);

    // --- training due within a week, not yet finished ----------------------
    const dueSoon = await tx
      .select({
        enrolmentId: enrolments.id,
        userId: enrolments.userId,
        dueDate: enrolments.dueDate,
        courseTitle: courses.title,
      })
      .from(enrolments)
      .innerJoin(courses, eq(courses.id, enrolments.courseId))
      .where(
        and(
          inArray(enrolments.status, ["assigned", "in_progress"]),
          lte(enrolments.dueDate, soon),
          // gt(), not a raw fragment: a Date interpolated into raw SQL cannot
          // be bound as a parameter and fails at the driver.
          gt(enrolments.dueDate, now),
        ),
      );

    for (const row of dueSoon) {
      const days = Math.max(
        1,
        Math.ceil((row.dueDate!.getTime() - now.getTime()) / 86_400_000),
      );

      await raise(tx, {
        organisationId,
        userId: row.userId,
        kind: "enrolment.due_soon",
        subject: `"${row.courseTitle}" is due in ${days} ${days === 1 ? "day" : "days"}`,
        body: `You have not finished "${row.courseTitle}" yet. It is due on ${writtenDay(row.dueDate)}.`,
        linkPath: `/learn/${row.enrolmentId}`,
        entityType: "enrolment",
        entityId: row.enrolmentId,
        dedupeKey: `due_soon:${row.enrolmentId}:${week}`,
        channels: ["in_app", "email"],
      });
      result.dueSoon += 1;
    }

    // --- overdue -----------------------------------------------------------
    const overdue = await tx
      .select({
        enrolmentId: enrolments.id,
        userId: enrolments.userId,
        dueDate: enrolments.dueDate,
        courseTitle: courses.title,
      })
      .from(enrolments)
      .innerJoin(courses, eq(courses.id, enrolments.courseId))
      .where(eq(enrolments.status, "overdue"));

    // A line manager hears about their own reports, so the reminder does not
    // rest entirely on the person who is already not doing it.
    const managers = await tx
      .select({ userId: users.id, managerId: users.lineManagerId })
      .from(users)
      .where(eq(users.status, "active"));

    const managerOf = new Map(
      managers.map((row) => [row.userId, row.managerId]),
    );

    for (const row of overdue) {
      await raise(tx, {
        organisationId,
        userId: row.userId,
        kind: "enrolment.overdue",
        subject: `"${row.courseTitle}" is overdue`,
        body: `"${row.courseTitle}" was due on ${row.dueDate ? writtenDay(row.dueDate) : "an earlier date"} and has not been finished.`,
        linkPath: `/learn/${row.enrolmentId}`,
        entityType: "enrolment",
        entityId: row.enrolmentId,
        dedupeKey: `overdue:${row.enrolmentId}:${week}`,
        channels: ["in_app", "email"],
      });
      result.overdue += 1;

      const managerId = managerOf.get(row.userId);
      if (managerId) {
        const [learner] = await tx
          .select({ firstName: users.firstName, lastName: users.lastName })
          .from(users)
          .where(eq(users.id, row.userId));

        await raise(tx, {
          organisationId,
          userId: managerId,
          kind: "enrolment.overdue",
          subject: `${learner.firstName} ${learner.lastName} has overdue training`,
          body: `"${row.courseTitle}" was due on ${row.dueDate ? writtenDay(row.dueDate) : "an earlier date"}.`,
          linkPath: "/reports",
          entityType: "enrolment",
          entityId: row.enrolmentId,
          dedupeKey: `overdue_manager:${row.enrolmentId}:${week}`,
        });
      }
    }

    // --- work waiting for an assessor --------------------------------------
    const [{ waiting }] = await tx
      .select({ waiting: count() })
      .from(assessmentSubmissions)
      .where(eq(assessmentSubmissions.status, "submitted"));

    if (waiting > 0) {
      for (const assessorId of await usersWithRole(tx, "assessor")) {
        await raise(tx, {
          organisationId,
          userId: assessorId,
          kind: "assessment.waiting",
          subject: `${waiting} ${waiting === 1 ? "submission is" : "submissions are"} waiting to be assessed`,
          body: "Learners are waiting on a competency decision.",
          linkPath: "/assess",
          dedupeKey: `assess_waiting:${assessorId}:${week}`,
        });
        result.awaitingAssessor += 1;
      }
    }

    // --- work waiting for a moderator --------------------------------------
    const [{ queued }] = await tx
      .select({ queued: count() })
      .from(moderationQueue)
      .where(isNull(moderationQueue.resolvedAt));

    if (queued > 0) {
      for (const moderatorId of await usersWithRole(tx, "moderator")) {
        await raise(tx, {
          organisationId,
          userId: moderatorId,
          kind: "moderation.waiting",
          subject: `${queued} ${queued === 1 ? "decision is" : "decisions are"} waiting for moderation`,
          body: "Assessor decisions have been sampled for independent review.",
          linkPath: "/moderate",
          dedupeKey: `moderate_waiting:${moderatorId}:${week}`,
        });
        result.awaitingModerator += 1;
      }
    }

    // --- cohort schedule: what opened today, and what is now due ----------
    //
    // A learner told nothing when a step opens has to keep checking, and one
    // told nothing when it falls due finds out from a facilitator's chase.
    // Both are what a schedule exists to prevent.
    const scheduled = await tx
      .select({
        cohortName: cohorts.name,
        startDate: cohorts.startDate,
        stepId: stepReleases.stepId,
        stepTitle: courseSteps.title,
        opensAfterDays: stepReleases.opensAfterDays,
        dueAfterDays: stepReleases.dueAfterDays,
        userId: cohortMembers.userId,
        cohortId: cohorts.id,
        facilitatorId: cohorts.facilitatorId,
        assessmentId: courseSteps.assessmentId,
        purpose: assessments.purpose,
      })
      .from(stepReleases)
      .innerJoin(cohorts, eq(cohorts.id, stepReleases.cohortId))
      .innerJoin(courseSteps, eq(courseSteps.id, stepReleases.stepId))
      .leftJoin(assessments, eq(assessments.id, courseSteps.assessmentId))
      .innerJoin(cohortMembers, eq(cohortMembers.cohortId, cohorts.id))
      .where(and(eq(cohorts.status, "running"), isNull(cohortMembers.leftAt)));

    const today = now.toISOString().slice(0, 10);

    for (const row of scheduled) {
      const name = row.stepTitle ?? "The next step";

      if (row.opensAfterDays !== null) {
        const opensAt = dayFrom(row.startDate, row.opensAfterDays);
        if (opensAt.toISOString().slice(0, 10) === today) {
          await raise(tx, {
            organisationId,
            userId: row.userId,
            kind: "programme.step_unlocked",
            subject: `${name} is open`,
            body: `${name} is now open on ${row.cohortName}.`,
            linkPath: "/",
            entityType: "course_step",
            entityId: row.stepId,
            dedupeKey: `step_open:${row.stepId}:${row.userId}`,
          });
          result.stepsOpened += 1;
        }
      }

      if (row.dueAfterDays !== null) {
        const dueAt = dayFrom(row.startDate, row.dueAfterDays);
        if (dueAt.toISOString().slice(0, 10) === today) {
          await raise(tx, {
            organisationId,
            userId: row.userId,
            kind: "enrolment.due_soon",
            subject: `${name} is due today`,
            body: `${name} is due today on ${row.cohortName}.`,
            linkPath: "/",
            entityType: "course_step",
            entityId: row.stepId,
            dedupeKey: `step_due:${row.stepId}:${row.userId}`,
            channels: ["in_app", "email"],
          });
          result.stepsDue += 1;
        }

        // Heidi's trigger 2 (D99): a formative or summative not handed in 48
        // hours after it was due. The learner and the cohort's facilitator.
        const graceOver = dayFrom(row.startDate, row.dueAfterDays + 2).toISOString().slice(0, 10);
        if (graceOver === today && row.assessmentId && row.purpose) {
          const [handedIn] = await tx
            .select({ n: count() })
            .from(assessmentSubmissions)
            .where(
              and(
                eq(assessmentSubmissions.assessmentId, row.assessmentId),
                eq(assessmentSubmissions.userId, row.userId),
                inArray(assessmentSubmissions.status, ["submitted", "assessed", "moderated", "referred_back", "finalised"]),
              ),
            );
          if (handedIn.n === 0) {
            const [learner] = await tx.select({ firstName: users.firstName, lastName: users.lastName }).from(users).where(eq(users.id, row.userId));
            const who = learner ? `${learner.firstName} ${learner.lastName}` : "A learner";
            const told = [
              { userId: row.userId, subject: `${name} was due two days ago`, body: `${name} on ${row.cohortName} was due on ${writtenDay(dueAt)} and has not been handed in. Hand it in, or speak to your facilitator.`, link: "/" },
              ...(row.facilitatorId
                ? [{ userId: row.facilitatorId, subject: `${who}: ${name} not handed in`, body: `${who} has not handed in ${name} on ${row.cohortName}, due on ${writtenDay(dueAt)}.`, link: `/cohorts/${row.cohortId}/today` }]
                : []),
            ];
            for (const person of told) {
              await raise(tx, {
                organisationId,
                userId: person.userId,
                kind: "assessment.overdue_48h",
                subject: person.subject,
                body: person.body,
                linkPath: person.link,
                entityType: "course_step",
                entityId: row.stepId,
                dedupeKey: `overdue_48h:${row.stepId}:${row.userId}:${person.userId}`,
                channels: ["in_app", "email"],
              });
            }
          }
        }
      }
    }

    // --- Heidi's trigger 3 (D99): the EISA's 90 days are open -------------
    //
    // From 90 days before a cohort's EISA until it is sat, while any learner
    // entered (or none yet) is not confirmed, the administrators are told once
    // a week to submit the EISA registrations. Home carries the same alert.
    const eisaFrom = today;
    const eisaTo = dayFrom(today, 90).toISOString().slice(0, 10);
    const eisaCohorts = await tx
      .select({ id: cohorts.id, name: cohorts.name, eisaDate: cohorts.eisaDate })
      .from(cohorts)
      .where(and(inArray(cohorts.status, ["planned", "running"]), gte(cohorts.eisaDate, eisaFrom), lte(cohorts.eisaDate, eisaTo)));
    if (eisaCohorts.length > 0) {
      const admins = [...new Set([...(await usersWithRole(tx, "tenant_admin")), ...(await usersWithRole(tx, "skills_development_facilitator"))])];
      for (const cohort of eisaCohorts) {
        const entries = await tx
          .select({ registration: cohortMembers.eisaRegistration })
          .from(cohortMembers)
          .where(and(eq(cohortMembers.cohortId, cohort.id), isNull(cohortMembers.leftAt)));
        const entered = entries.filter((one) => one.registration !== null);
        if (entered.length > 0 && entered.every((one) => one.registration === "confirmed")) continue;
        const days = Math.round((Date.parse(`${cohort.eisaDate}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
        for (const userId of admins) {
          await raise(tx, {
            organisationId,
            userId,
            kind: "cohort.eisa_window",
            subject: `Submit the EISA registrations for ${cohort.name}`,
            body: `The EISA for ${cohort.name} is on ${writtenDay(cohort.eisaDate)}, in ${days} days and its registrations are not all confirmed. Register the eligible learners with the quality partner.`,
            linkPath: `/cohorts/${cohort.id}/eisa`,
            entityType: "cohort",
            entityId: cohort.id,
            dedupeKey: `cohort.eisa_window:${cohort.id}:${week}:${userId}`,
            channels: ["in_app", "email"],
          });
        }
      }
    }

    // --- sessions in the coming week -------------------------------------
    //
    // Job sheet D4, 27 September 2026. A session carried its date and meeting
    // link and nothing told anybody it existed. Announced a week ahead rather
    // than when entered: a roll-out schedule is thirty-odd lectures entered in
    // one sitting, and thirty messages at once is how people learn to ignore
    // them. The dedupe key carries the date and time, so a session moved to
    // another day is announced again, and one left alone is announced once.
    const firstDay = dateInZone(now, DEFAULT_TIME_ZONE);
    const lastDay = dateInZone(soon, DEFAULT_TIME_ZONE);
    const upcoming = await tx
      .select({
        id: cohortSessions.id,
        cohortId: cohortSessions.cohortId,
        cohortName: cohorts.name,
        kind: cohortSessions.kind,
        title: cohortSessions.title,
        scheduledDate: cohortSessions.scheduledDate,
        startTime: cohortSessions.startTime,
        endTime: cohortSessions.endTime,
        deliveryMode: cohortSessions.deliveryMode,
        meetingUrl: cohortSessions.meetingUrl,
        liveClassMethod: cohortSessions.liveClassMethod,
        venue: cohortSessions.venue,
        facilitatorId: cohortSessions.facilitatorId,
      })
      .from(cohortSessions)
      .innerJoin(cohorts, eq(cohorts.id, cohortSessions.cohortId))
      .where(
        and(
          eq(cohortSessions.status, "scheduled"),
          inArray(cohorts.status, ["planned", "running"]),
          gte(cohortSessions.scheduledDate, firstDay),
          lte(cohortSessions.scheduledDate, lastDay),
        ),
      );

    const [provider] = await tx
      .select({ method: organisations.liveClassMethod })
      .from(organisations)
      .where(eq(organisations.id, organisationId));

    for (const row of upcoming) {
      // A class in the LMS classroom is announced by the classroom's own
      // reminders, with its calendar invitation (lib/classroom-reminders.ts).
      if (heldInClassroom(provider?.method ?? "meeting_link", row)) continue;
      const members = await tx
        .select({ userId: cohortMembers.userId })
        .from(cohortMembers)
        .where(and(eq(cohortMembers.cohortId, row.cohortId), isNull(cohortMembers.leftAt)));
      const { subject, body } = sessionAnnouncement(row);
      const people = [
        ...members.map((m) => ({ userId: m.userId, link: "/" })),
        ...(row.facilitatorId ? [{ userId: row.facilitatorId, link: `/cohorts/${row.cohortId}` }] : []),
      ];

      for (const person of people) {
        await raise(tx, {
          organisationId,
          userId: person.userId,
          kind: "session.announced",
          subject,
          body,
          linkPath: person.link,
          entityType: "cohort_session",
          entityId: row.id,
          dedupeKey: `session:${row.id}:${row.scheduledDate}:${row.startTime ?? ""}:${person.userId}`,
          channels: ["in_app", "email"],
        });
        result.sessionsAnnounced += 1;
      }
    }
  });

  /**
   * The QCTO enrolment notification, which has the hardest deadline here.
   *
   * Outside the transaction above because it needs the tenant's public holiday
   * calendar, and because it reads across cohorts rather than down one.
   *
   * Missing this one is not a paperwork slip: the learners are not registered,
   * so when they finish there is nowhere for their results to go. It was built
   * on 11 September with a screen and no alert at all, which made it exactly
   * the kind of obligation that only gets noticed late.
   */
  await withTenant(organisationId, async (tx) => {
    const { statutoryWatch } = await import("./statutory-notification");
    const watch = await statutoryWatch(organisationId, now);

    if (watch.length === 0) return;

    const staff = [
      ...new Set([
        ...(await usersWithRole(tx, "tenant_admin")),
        ...(await usersWithRole(tx, "skills_development_facilitator")),
      ]),
    ];

    const overdue = watch.filter((row) => row.state === "overdue");
    const soon = watch.filter((row) => row.state === "due_soon");

    for (const userId of staff) {
      if (overdue.length > 0) {
        await raise(tx, {
          organisationId,
          userId,
          kind: "statutory.overdue",
          subject: `${overdue.length} QCTO enrolment ${overdue.length === 1 ? "notification is" : "notifications are"} overdue`,
          body: "Submit them now, with an explanation.",
          linkPath: "/statutory/notify",
          // One a week, not one a night: an overdue item stays overdue, and a
          // nightly repeat of the same bad news teaches people to ignore it.
          dedupeKey: `statutory.overdue:${weekBucket(now)}:${userId}`,
          channels: ["in_app", "email"],
        });
        result.statutoryOverdue += overdue.length;
      }

      if (soon.length > 0) {
        await raise(tx, {
          organisationId,
          userId,
          kind: "statutory.due_soon",
          subject: `${soon.length} QCTO enrolment ${soon.length === 1 ? "notification is" : "notifications are"} due within a week`,
          body: "The deadline counts working days from induction, excluding public holidays.",
          linkPath: "/statutory/notify",
          dedupeKey: `statutory.due_soon:${weekBucket(now)}:${userId}`,
          channels: ["in_app", "email"],
        });
        result.statutoryDueSoon += soon.length;
      }
    }
  });

  return result;
}

/** Runs the sweep for every active tenant. Used by the scheduled job. */
export async function sweepAllTenants(now = new Date()) {
  const tenants = await withPlatformScope(
    "scheduled notification sweep across all tenants",
    (tx) =>
      tx
        .select({ id: organisations.id, name: organisations.displayName })
        .from(organisations)
        .where(eq(organisations.status, "active"))
        .orderBy(asc(organisations.displayName)),
  );

  const results: { tenant: string; result: SweepResult }[] = [];

  for (const tenant of tenants) {
    results.push({
      tenant: tenant.name,
      result: await sweepTenant(tenant.id, now),
    });
  }

  return results;
}

// ---------------------------------------------------------------------------
// The outbox
// ---------------------------------------------------------------------------

export type PendingEmail = {
  id: string;
  organisationId: string;
  email: string;
  firstName: string;
  subject: string;
  body: string;
  linkPath: string | null;
  attempts: number;
  /** The recipient's own language, and their provider's, for writing the email in (D9). */
  locale: string | null;
  providerLocale: string | null;
  /** What it is about, so a class's message can carry its calendar invitation (D41). */
  kind: string;
  entityType: string | null;
  entityId: string | null;
};

/**
 * Email notifications waiting to go out, oldest first. `kinds` narrows it to
 * some kinds of message: the classroom's run every five minutes sends its own
 * reminders at once rather than waiting for the hourly send.
 */
export async function pendingEmails(limit = 100, kinds?: NotificationKind[]): Promise<PendingEmail[]> {
  return withPlatformScope(
    "draining the notification outbox for delivery",
    (tx) =>
      tx
        .select({
          id: notifications.id,
          organisationId: notifications.organisationId,
          email: users.email,
          firstName: users.firstName,
          subject: notifications.subject,
          body: notifications.body,
          linkPath: notifications.linkPath,
          attempts: notifications.attempts,
          locale: users.locale,
          providerLocale: organisations.defaultLocale,
          kind: notifications.kind,
          entityType: notifications.entityType,
          entityId: notifications.entityId,
        })
        .from(notifications)
        .innerJoin(users, eq(users.id, notifications.userId))
        .innerJoin(organisations, eq(organisations.id, notifications.organisationId))
        .where(
          and(
            eq(notifications.channel, "email"),
            eq(notifications.status, "pending"),
            kinds ? inArray(notifications.kind, kinds) : undefined,
            // Anonymised accounts have no working address, and a suspended
            // person should not be chased.
            eq(users.status, "active"),
          ),
        )
        .orderBy(asc(notifications.createdAt))
        .limit(limit),
  );
}

export async function markEmailSent(notificationId: string, options: { dropLink?: boolean } = {}) {
  await withPlatformScope("recording a delivered notification", (tx) =>
    tx
      .update(notifications)
      // A welcome's link is the person's key to set a password: once the
      // email has gone, no copy of it is kept (D91).
      .set({ status: "sent", sentAt: new Date(), ...(options.dropLink ? { linkPath: null } : {}) })
      .where(eq(notifications.id, notificationId)),
  );
}

/**
 * Records a failure.
 *
 * A transient failure — the relay was down, the connection timed out — is
 * retried, and given up on after several attempts so a permanently bad address
 * is not tried on every run until somebody notices.
 *
 * A permanent rejection is given up on at once. SMTP distinguishes the two
 * itself: 4xx means "not now", 5xx means "not ever". Retrying a 5xx five times
 * achieves nothing except making the pending count meaningless.
 */
export async function markEmailFailed(
  notificationId: string,
  error: string,
  options: { retryable?: boolean; giveUpAfter?: number } = {},
) {
  const { retryable = true, giveUpAfter = 5 } = options;
  await withPlatformScope("recording a failed delivery", async (tx) => {
    const [row] = await tx
      .select({ attempts: notifications.attempts })
      .from(notifications)
      .where(eq(notifications.id, notificationId));

    const attempts = (row?.attempts ?? 0) + 1;

    await tx
      .update(notifications)
      .set({
        attempts,
        lastError: error.slice(0, 500),
        status:
          !retryable || attempts >= giveUpAfter ? "failed" : "pending",
      })
      .where(eq(notifications.id, notificationId));
  });
}

export { notifications as notificationsTable };
