import { createHash, randomBytes } from "node:crypto";
import { and, desc, eq, gt, inArray, isNull } from "drizzle-orm";
import { withTenant } from "@/db/client";
import { cohortMembers, cohorts, organisations, passwordSetTokens, users } from "@/db/schema";
import { recordAudit } from "./audit";
import { raise } from "./notifications";
import { assertPasswordAcceptable, hashPassword } from "./password";
import { PermissionDeniedError } from "./rbac";
import { revokeAllSessionsForUser, type AuthenticatedSession } from "./session";

/**
 * A cohort's welcome (job sheet D91, Roland, 3 December 2026).
 *
 * After a spreadsheet of learners was read in, the administrator was handed
 * every learner's password "with an expectation that the user must now
 * remember these, and even worse send them to the learners". Instead: one
 * button on the cohort, pressed when the cohort is ready (not on upload), sends
 * each ticked learner a welcome with a personal link to set their own
 * password. No password is kept or shown. Roland chose the link over keeping
 * passwords readable, on 3 December.
 */

export const LINK_DAYS = 7;
const DAY = 24 * 60 * 60 * 1000;

export class WelcomeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WelcomeError";
  }
}

const hash = (token: string) => createHash("sha256").update(token).digest("hex");

function mayWelcome(session: AuthenticatedSession): void {
  const has = (permission: string) => session.permissions.includes(permission as never);
  if (!has("enrolment:manage") || !(has("user:invite") || has("learner:create"))) {
    throw new PermissionDeniedError("enrolment:manage");
  }
}

export type WelcomeRow = {
  userId: string;
  firstName: string;
  lastName: string;
  email: string;
  /** When the last link was sent, and whether it has been used. */
  sentAt: Date | null;
  usedAt: Date | null;
  expiresAt: Date | null;
  lastLoginAt: Date | null;
};

/** The cohort's current learners, and where each stands with the welcome. */
export async function welcomeStatus(session: AuthenticatedSession, cohortId: string): Promise<WelcomeRow[]> {
  mayWelcome(session);
  return withTenant(session.organisationId, async (tx) => {
    const members = await tx
      .select({ userId: users.id, firstName: users.firstName, lastName: users.lastName, email: users.email, lastLoginAt: users.lastLoginAt })
      .from(cohortMembers)
      .innerJoin(users, eq(users.id, cohortMembers.userId))
      .where(and(eq(cohortMembers.cohortId, cohortId), isNull(cohortMembers.leftAt)))
      .orderBy(users.lastName, users.firstName);
    if (members.length === 0) return [];
    const tokens = await tx
      .select({ userId: passwordSetTokens.userId, createdAt: passwordSetTokens.createdAt, usedAt: passwordSetTokens.usedAt, expiresAt: passwordSetTokens.expiresAt })
      .from(passwordSetTokens)
      .where(inArray(passwordSetTokens.userId, members.map((member) => member.userId)))
      .orderBy(desc(passwordSetTokens.createdAt));
    return members.map((member) => {
      const latest = tokens.find((token) => token.userId === member.userId);
      return { ...member, sentAt: latest?.createdAt ?? null, usedAt: latest?.usedAt ?? null, expiresAt: latest?.expiresAt ?? null };
    });
  });
}

/**
 * Sends the welcome to the chosen learners of the cohort. Each gets a fresh
 * link; any earlier unused one stops working. Returns how many were sent.
 */
export async function sendWelcome(
  session: AuthenticatedSession,
  input: { cohortId: string; userIds: string[]; message?: string; now?: Date },
): Promise<number> {
  mayWelcome(session);
  const now = input.now ?? new Date();
  const message = (input.message ?? "").trim().slice(0, 2000);
  if (input.userIds.length === 0) throw new WelcomeError("Select at least one learner.");

  return withTenant(session.organisationId, async (tx) => {
    const [cohort] = await tx.select({ id: cohorts.id, name: cohorts.name }).from(cohorts).where(eq(cohorts.id, input.cohortId));
    if (!cohort) throw new WelcomeError("No such cohort.");
    const [provider] = await tx.select({ name: organisations.displayName }).from(organisations).where(eq(organisations.id, session.organisationId));

    // Only learners who are on this cohort now.
    const chosen = await tx
      .select({ userId: cohortMembers.userId })
      .from(cohortMembers)
      .innerJoin(users, eq(users.id, cohortMembers.userId))
      .where(and(eq(cohortMembers.cohortId, cohort.id), isNull(cohortMembers.leftAt), inArray(cohortMembers.userId, input.userIds), eq(users.status, "active")));
    if (chosen.length === 0) throw new WelcomeError("None of the selected learners is active on this cohort.");

    for (const { userId } of chosen) {
      await tx
        .update(passwordSetTokens)
        .set({ revokedAt: now })
        .where(and(eq(passwordSetTokens.userId, userId), isNull(passwordSetTokens.usedAt), isNull(passwordSetTokens.revokedAt)));
      const token = randomBytes(32).toString("base64url");
      const [made] = await tx
        .insert(passwordSetTokens)
        .values({
          organisationId: session.organisationId,
          userId,
          tokenHash: hash(token),
          cohortId: cohort.id,
          createdById: session.userId,
          createdAt: now,
          expiresAt: new Date(now.getTime() + LINK_DAYS * DAY),
        })
        .returning({ id: passwordSetTokens.id });

      const body = [
        `Welcome to ${cohort.name}.`,
        message,
        `Use the link below to set your password for ${provider?.name ?? "the learning platform"}, then sign in with your email address. The link works once, within ${LINK_DAYS} days.`,
        "Once you have signed in you will find your programme's documents, its calendar and your work.",
      ]
        .filter(Boolean)
        .join("\n\n");

      await raise(tx, {
        organisationId: session.organisationId,
        userId,
        kind: "cohort.welcome",
        subject: `Welcome to ${cohort.name}`,
        body,
        linkPath: `/set-password/${token}`,
        entityType: "password_set_token",
        entityId: made.id,
        dedupeKey: `cohort.welcome:${made.id}`,
        channels: ["email"],
      });
    }

    await recordAudit(tx, {
      organisationId: session.organisationId,
      actorId: session.userId,
      action: "cohort.welcome_sent",
      entityType: "cohort",
      entityId: cohort.id,
      after: { learners: chosen.length, withMessage: message.length > 0 },
    });
    return chosen.length;
  });
}

/** Whether a link is still good, for the page it opens. */
export async function linkState(
  organisationId: string,
  token: string,
  now = new Date(),
): Promise<{ state: "ok" | "used" | "expired" | "unknown"; email: string | null }> {
  return withTenant(organisationId, async (tx) => {
    const [row] = await tx
      .select({ usedAt: passwordSetTokens.usedAt, revokedAt: passwordSetTokens.revokedAt, expiresAt: passwordSetTokens.expiresAt, email: users.email })
      .from(passwordSetTokens)
      .innerJoin(users, eq(users.id, passwordSetTokens.userId))
      .where(eq(passwordSetTokens.tokenHash, hash(token)));
    if (!row) return { state: "unknown", email: null };
    if (row.usedAt) return { state: "used", email: null };
    if (row.revokedAt || row.expiresAt <= now) return { state: "expired", email: null };
    return { state: "ok", email: row.email };
  });
}

/**
 * Sets the person's password from their link, and spends the link. Their
 * other sittings end, as after any password change.
 */
export async function setPasswordFromLink(organisationId: string, token: string, password: string, now = new Date()): Promise<void> {
  assertPasswordAcceptable(password);
  const passwordHash = await hashPassword(password);
  const userId = await withTenant(organisationId, async (tx) => {
    const [spent] = await tx
      .update(passwordSetTokens)
      .set({ usedAt: now })
      .where(and(eq(passwordSetTokens.tokenHash, hash(token)), isNull(passwordSetTokens.usedAt), isNull(passwordSetTokens.revokedAt), gt(passwordSetTokens.expiresAt, now)))
      .returning({ userId: passwordSetTokens.userId });
    if (!spent) throw new WelcomeError("This link has been used or has expired. Ask your provider to send a new one.");
    await tx.update(users).set({ passwordHash, mustChangePassword: false, updatedAt: now }).where(eq(users.id, spent.userId));
    await recordAudit(tx, {
      organisationId,
      actorId: spent.userId,
      action: "user.password_set_from_link",
      entityType: "user",
      entityId: spent.userId,
    });
    return spent.userId;
  });
  await revokeAllSessionsForUser(organisationId, userId, "password_set_from_link", userId);
}
