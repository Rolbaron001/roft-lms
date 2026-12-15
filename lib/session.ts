import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { and, count, eq, gt, isNotNull, isNull, ne, sql } from "drizzle-orm";
import { withTenant, type TenantDatabase } from "@/db/client";
import { loginAttempts, organisations, sessions, userRoles, users } from "@/db/schema";
import { actingRoles, displayRoles, withCombined } from "./roles";
import { recordAudit } from "./audit";
import {
  burnPasswordVerificationTime,
  hashPassword,
  verifyPassword,
} from "./password";
import type { Permission, Role } from "./rbac";
import { can, permissionsFor, PermissionDeniedError } from "./rbac";

export const SESSION_COOKIE = "roft_lms_session";

/** Ends however active the user has been. */
const ABSOLUTE_LIFETIME_MS = 12 * 60 * 60 * 1000;
/** Ends after this long without use. Rolls forward each request. */
const IDLE_LIFETIME_MS = 60 * 60 * 1000;

/** Failed sign-ins tolerated per email address before the account is paused. */
const MAX_FAILED_ATTEMPTS = 8;
const ATTEMPT_WINDOW_MS = 15 * 60 * 1000;

export type AuthenticatedSession = {
  sessionId: string;
  userId: string;
  organisationId: string;
  email: string;
  firstName: string;
  lastName: string;
  roles: Role[];
  permissions: Permission[];
  /** Somebody else chose the current password. Nothing else is reachable
   *  until it has been replaced — see requireSession. */
  mustChangePassword: boolean;
  /**
   * Whether the AI extension is switched on in this sitting.
   *
   * Never carried over from the last one. Signing in always starts it off,
   * whatever the person did yesterday, because an extension left on is a
   * credential in use that nobody remembered choosing.
   */
  aiOn: boolean;
  /**
   * The programme studio is granted to this person (db/schema/tenancy.ts,
   * `users.programmeStudio`). Optional: absent means no.
   */
  programmeStudio?: boolean;
  /**
   * The language this person chose, or null to follow their provider's
   * (job sheet D9). Optional because a session made anywhere but
   * `resolveSession`, as tests make them, has no reason to know it.
   */
  locale?: string | null;
  /**
   * Step-by-step guidance on (job sheet D77): on unless the person turned it
   * off. Optional for the same reason as `locale`; absent means on.
   */
  guidance?: boolean;
  /**
   * Set while an administrator sees the platform as this person ("View as",
   * lib/view-as.ts): who is really looking. Everything is read-only then.
   */
  viewAs?: { byUserId: string; byName: string };
  /**
   * Every role the person holds, when they have chosen to work in one of
   * them (Heidi, 30 October 2026). `roles` and `permissions` are then that
   * one role's alone; this keeps the full set for the badges that switch
   * between them. Absent or null while working in all of them.
   */
  heldRoles?: Role[];
  actingRole?: Role | null;
};

export type RequestContext = {
  ipAddress?: string | null;
  userAgent?: string | null;
};

/**
 * The cookie carries this; the database stores only its hash. A leaked copy of
 * the sessions table therefore contains no usable credential.
 */
function generateToken(): string {
  return randomBytes(32).toString("base64url");
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export async function loadRoles(
  tx: TenantDatabase,
  userId: string,
): Promise<Role[]> {
  return (await loadRolesAndSetting(tx, userId)).roles;
}

/**
 * The roles a person holds, with their provider's Facilitator / Assessor
 * setting applied (lib/roles.ts): combined, either of the pair brings the
 * other. Done here, where roles are read, so every session and every view of
 * one agrees.
 */
export async function loadRolesAndSetting(
  tx: TenantDatabase,
  userId: string,
): Promise<{ roles: Role[]; combined: boolean }> {
  const rows = await tx
    .select({ role: userRoles.role, combined: organisations.combinedFacilitatorAssessor })
    .from(userRoles)
    .innerJoin(organisations, eq(organisations.id, userRoles.organisationId))
    .where(and(eq(userRoles.userId, userId), isNull(userRoles.revokedAt)));

  const combined = rows[0]?.combined ?? false;
  return { roles: withCombined(rows.map((row) => row.role), combined), combined };
}

export type SignInResult =
  | { ok: true; token: string; session: AuthenticatedSession }
  | { ok: false; reason: "invalid_credentials" | "locked" | "not_active" };

/**
 * Verifies an email and password within one tenant and opens a session.
 *
 * Every failure path returns the same "invalid_credentials" and spends
 * comparable time, so the response cannot be used to work out whether an
 * address holds an account here.
 */
export async function signIn(
  organisationId: string,
  email: string,
  password: string,
  context: RequestContext = {},
): Promise<SignInResult> {
  const normalisedEmail = email.trim().toLowerCase();

  return withTenant(organisationId, async (tx) => {
    const [{ failures }] = await tx
      .select({ failures: count() })
      .from(loginAttempts)
      .where(
        and(
          eq(loginAttempts.email, normalisedEmail),
          eq(loginAttempts.succeeded, false),
          gt(
            loginAttempts.attemptedAt,
            new Date(Date.now() - ATTEMPT_WINDOW_MS),
          ),
        ),
      );

    if (failures >= MAX_FAILED_ATTEMPTS) {
      await tx.insert(loginAttempts).values({
        organisationId,
        email: normalisedEmail,
        succeeded: false,
        ipAddress: context.ipAddress ?? null,
      });
      return { ok: false, reason: "locked" };
    }

    const [user] = await tx
      .select({
        id: users.id,
        email: users.email,
        firstName: users.firstName,
        lastName: users.lastName,
        passwordHash: users.passwordHash,
        status: users.status,
        mustChangePassword: users.mustChangePassword,
        accessEndsAt: users.accessEndsAt,
      })
      .from(users)
      .where(eq(users.email, normalisedEmail))
      .limit(1);

    const passwordMatches = user?.passwordHash
      ? await verifyPassword(password, user.passwordHash)
      : await burnPasswordVerificationTime(password);

    // Access that has ended (a Guest's, D51) is refused like any other.
    const accessEnded = user?.accessEndsAt ? user.accessEndsAt.getTime() <= Date.now() : false;

    if (!user || !passwordMatches || user.status !== "active" || accessEnded) {
      await tx.insert(loginAttempts).values({
        organisationId,
        email: normalisedEmail,
        succeeded: false,
        ipAddress: context.ipAddress ?? null,
      });
      return { ok: false, reason: "invalid_credentials" };
    }

    return openSession(tx, organisationId, user, context, "password");
  }, { ownSitting: true });
}

/**
 * Opens a session for a person already proved to be who they say, by password
 * or by their organisation's Google or Microsoft account (job sheet D7). One
 * path for both, so a session is the same thing however it began.
 */
export async function openSession(
  tx: TenantDatabase,
  organisationId: string,
  user: { id: string; email: string; firstName: string; lastName: string; mustChangePassword: boolean },
  context: RequestContext,
  method: "password" | "google" | "microsoft",
): Promise<Extract<SignInResult, { ok: true }>> {
  const normalisedEmail = user.email.trim().toLowerCase();
  const token = generateToken();
  const now = new Date();

  const [created] = await tx
    .insert(sessions)
    .values({
      organisationId,
      userId: user.id,
      tokenHash: hashToken(token),
      absoluteExpiresAt: new Date(now.getTime() + ABSOLUTE_LIFETIME_MS),
      idleExpiresAt: new Date(now.getTime() + IDLE_LIFETIME_MS),
      createdIp: context.ipAddress ?? null,
      userAgent: context.userAgent ?? null,
    })
    .returning({ id: sessions.id });

  await tx.insert(loginAttempts).values({
    organisationId,
    email: normalisedEmail,
    succeeded: true,
    ipAddress: context.ipAddress ?? null,
  });

  await tx
    .update(users)
    .set({ lastLoginAt: now })
    .where(eq(users.id, user.id));

  const roles = await loadRoles(tx, user.id);

  await recordAudit(tx, {
    organisationId,
    actorId: user.id,
    actorRole: roles[0] ?? null,
    action: "session.signed_in",
    entityType: "session",
    entityId: created.id,
    after: { method },
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
  });

  return {
    ok: true,
    token,
    session: {
      sessionId: created.id,
      userId: user.id,
      organisationId,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      roles,
      permissions: permissionsFor({ roles }),
      mustChangePassword: user.mustChangePassword,
      // A new sitting always starts with the extension off. Stated rather
      // than left to the column default, because it is a rule about how
      // signing in behaves and not an incidental initial value.
      aiOn: false,
    },
  };
}

/**
 * Exchanges a cookie token for a session, or null if it is unknown, expired,
 * withdrawn, or belongs to a user who has since been suspended.
 *
 * Rolls the idle window forward on success, so an active user is not signed
 * out mid-task while an abandoned session still lapses.
 */
export async function resolveSession(
  organisationId: string,
  token: string | undefined | null,
  /**
   * Whether to record the session as used. Not while viewing as somebody
   * else: those requests are read-only from the first query (lib/view-as.ts).
   */
  options: { touch?: boolean } = {},
): Promise<AuthenticatedSession | null> {
  if (!token) return null;

  return withTenant(organisationId, async (tx) => {
    const now = new Date();

    const [row] = await tx
      .select({
        sessionId: sessions.id,
        userId: sessions.userId,
        absoluteExpiresAt: sessions.absoluteExpiresAt,
        idleExpiresAt: sessions.idleExpiresAt,
        revokedAt: sessions.revokedAt,
        aiOnSince: sessions.aiOnSince,
        actingRole: sessions.actingRole,
        email: users.email,
        firstName: users.firstName,
        lastName: users.lastName,
        userStatus: users.status,
        mustChangePassword: users.mustChangePassword,
        locale: users.locale,
        guidance: users.guidance,
        accessEndsAt: users.accessEndsAt,
        programmeStudio: users.programmeStudio,
      })
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .where(eq(sessions.tokenHash, hashToken(token)))
      .limit(1);

    if (
      !row ||
      row.revokedAt !== null ||
      row.absoluteExpiresAt <= now ||
      row.idleExpiresAt <= now ||
      row.userStatus !== "active" ||
      // Access that has ended stops a session already open (D51).
      (row.accessEndsAt !== null && row.accessEndsAt <= now)
    ) {
      return null;
    }

    if (options.touch !== false) {
      await tx
        .update(sessions)
        .set({
          lastUsedAt: now,
          idleExpiresAt: new Date(now.getTime() + IDLE_LIFETIME_MS),
        })
        .where(eq(sessions.id, row.sessionId));
    }

    const { roles: held, combined } = await loadRolesAndSetting(tx, row.userId);
    // A chosen role counts only while the person still holds it, and only
    // when there is a choice to make. A combined Facilitator / Assessor is
    // one choice that brings both.
    const acting =
      row.actingRole && displayRoles(held, combined).length > 1 && held.includes(row.actingRole) ? row.actingRole : null;
    const roles = acting ? actingRoles(acting, held, combined) : held;

    return {
      sessionId: row.sessionId,
      userId: row.userId,
      organisationId,
      email: row.email,
      firstName: row.firstName,
      lastName: row.lastName,
      roles,
      permissions: permissionsFor({ roles }),
      mustChangePassword: row.mustChangePassword,
      aiOn: row.aiOnSince !== null,
      programmeStudio: row.programmeStudio,
      locale: row.locale,
      guidance: row.guidance,
      heldRoles: held,
      actingRole: acting,
    };
    // Keeping the sitting alive is the person's own business, under
    // "Administrator View" as for anybody (db/client.ts).
  }, { ownSitting: true });
}

/**
 * Switching the extension on or off for this sitting.
 *
 * Written to the session rather than the person, so it dies with the sitting
 * even if nothing switches it off - a closed laptop, an expired session, a
 * revoked one. The audit entry names which way it went, because "who had a
 * credential live, and when" is the question this design exists to be able to
 * answer.
 */
export async function setSessionAi(
  session: AuthenticatedSession,
  on: boolean,
  context: RequestContext = {},
): Promise<void> {
  await withTenant(session.organisationId, async (tx) => {
    const [row] = await tx
      .update(sessions)
      .set({ aiOnSince: on ? new Date() : null })
      .where(and(eq(sessions.id, session.sessionId), isNull(sessions.revokedAt)))
      .returning({ id: sessions.id });

    if (!row) return;

    await recordAudit(tx, {
      organisationId: session.organisationId,
      actorId: session.userId,
      action: on ? "extension.switched_on" : "extension.switched_off",
      entityType: "session",
      entityId: row.id,
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
    });
  }, { ownSitting: true });
}

/**
 * Working in one of the person's roles, or in all of them with `role` null
 * (Heidi, 30 October 2026). Only a role they hold can be chosen. Kept on the
 * session, so it ends with the sitting.
 *
 * Choosing a role narrows what the person can do; it never widens it. A
 * read-only "Administrator View" holder stays read-only whatever they choose,
 * because the database decides that from the roles they hold (db/client.ts).
 */
export async function setActingRole(
  session: AuthenticatedSession,
  role: Role | null,
): Promise<void> {
  if (session.viewAs) throw new PermissionDeniedError("report:own");
  await withTenant(session.organisationId, async (tx) => {
    if (role !== null) {
      const held = await loadRoles(tx, session.userId);
      if (!held.includes(role)) throw new PermissionDeniedError("report:own");
    }
    const [row] = await tx
      .update(sessions)
      .set({ actingRole: role })
      .where(and(eq(sessions.id, session.sessionId), isNull(sessions.revokedAt)))
      .returning({ id: sessions.id });
    if (!row) return;
    await recordAudit(tx, {
      organisationId: session.organisationId,
      actorId: session.userId,
      action: role ? "session.role_chosen" : "session.all_roles",
      entityType: "session",
      entityId: row.id,
      after: { role },
    });
  }, { ownSitting: true });
}

export async function signOut(
  organisationId: string,
  token: string | undefined | null,
  context: RequestContext = {},
): Promise<void> {
  if (!token) return;

  await withTenant(organisationId, async (tx) => {
    // The extension goes off before the session goes away, and it is two
    // statements rather than one on purpose. Revoking the session would strand
    // the switch as effectively-off, which is not the same as off: the log
    // would show a sitting that ended with a credential still live and nothing
    // saying it had been put down. Somebody who forgets to switch it off gets
    // the same record as somebody who remembered.
    const [live] = await tx
      .update(sessions)
      .set({ aiOnSince: null })
      .where(
        and(
          eq(sessions.tokenHash, hashToken(token)),
          isNull(sessions.revokedAt),
          isNotNull(sessions.aiOnSince),
        ),
      )
      .returning({ id: sessions.id, userId: sessions.userId });

    if (live) {
      await recordAudit(tx, {
        organisationId,
        actorId: live.userId,
        action: "extension.switched_off",
        entityType: "session",
        entityId: live.id,
        ipAddress: context.ipAddress,
        userAgent: context.userAgent,
      });
    }

    const [row] = await tx
      .update(sessions)
      .set({ revokedAt: new Date(), revokedReason: "signed_out" })
      .where(
        and(
          eq(sessions.tokenHash, hashToken(token)),
          isNull(sessions.revokedAt),
        ),
      )
      .returning({ id: sessions.id, userId: sessions.userId });

    if (row) {
      await recordAudit(tx, {
        organisationId,
        actorId: row.userId,
        action: "session.signed_out",
        entityType: "session",
        entityId: row.id,
        ipAddress: context.ipAddress,
        userAgent: context.userAgent,
      });
    }
  }, { ownSitting: true });
}

/**
 * Ends every session a user holds. This is what makes database-backed sessions
 * worth the trouble: suspending someone takes effect on their next request,
 * not whenever a token would have lapsed.
 */
export async function revokeAllSessionsForUser(
  organisationId: string,
  userId: string,
  reason: string,
  actorId?: string,
  options: { exceptSessionId?: string } = {},
): Promise<number> {
  return withTenant(organisationId, async (tx) => {
    const revoked = await tx
      .update(sessions)
      .set({ revokedAt: new Date(), revokedReason: reason })
      .where(
        and(
          eq(sessions.userId, userId),
          isNull(sessions.revokedAt),
          // Changing your own password should end every other session but not
          // the one doing it — being signed out by your own success reads as
          // the change having failed.
          options.exceptSessionId
            ? ne(sessions.id, options.exceptSessionId)
            : undefined,
        ),
      )
      .returning({ id: sessions.id });

    if (revoked.length > 0) {
      await recordAudit(tx, {
        organisationId,
        actorId: actorId ?? null,
        action: "session.revoked_all",
        entityType: "user",
        entityId: userId,
        after: { reason, sessionsEnded: revoked.length },
      });
    }

    return revoked.length;
  },
  // Ending one's own other sittings, after changing one's own password, is
  // the person's own business; ending somebody else's is not.
  { ownSitting: actorId === userId });
}

/** Clears expired and long-revoked sessions. Safe to run on a schedule. */
export async function pruneSessions(organisationId: string): Promise<number> {
  return withTenant(organisationId, async (tx) => {
    const removed = await tx
      .delete(sessions)
      .where(sql`${sessions.absoluteExpiresAt} < now() - interval '30 days'`)
      .returning({ id: sessions.id });
    return removed.length;
  });
}

export async function setPassword(
  organisationId: string,
  userId: string,
  newPassword: string,
  actorId?: string,
): Promise<void> {
  const passwordHash = await hashPassword(newPassword);

  await withTenant(organisationId, async (tx) => {
    await tx
      .update(users)
      .set({ passwordHash, updatedAt: new Date() })
      .where(eq(users.id, userId));

    await recordAudit(tx, {
      organisationId,
      actorId: actorId ?? userId,
      action: "user.password_changed",
      entityType: "user",
      entityId: userId,
    });
  });

  // A password change ends every other session, which is the whole point of
  // changing it after a suspected compromise.
  await revokeAllSessionsForUser(
    organisationId,
    userId,
    "password_changed",
    actorId,
  );
}

/** Throws unless the session holds the permission. */
export function assertSessionCan(
  session: AuthenticatedSession,
  permission: Permission,
): void {
  if (!can(session, permission)) {
    throw new PermissionDeniedError(permission);
  }
}

/** Constant-time comparison, for anywhere a token is checked by value. */
export function tokensMatch(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
