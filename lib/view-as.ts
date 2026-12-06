import { eq } from "drizzle-orm";
import { withTenant } from "@/db/client";
import { users } from "@/db/schema";
import { can, permissionsFor } from "./rbac";
import { loadRoles, type AuthenticatedSession } from "./session";

/**
 * "View as": an administrator sees the platform exactly as one of their
 * people does, read-only.
 *
 * Roland, 5 October 2026: "I want to see everything for every roleplayer. I
 * don't see the need to have to pretend to be different roleplayers... Heidi
 * and Tenant owners will have administration access. They need to be able to
 * quality check every aspect of the system. They must see it working."
 *
 * The safeguards, each independent of the others:
 *
 *   - Only somebody who may manage the provider's settings can do it, only
 *     for a person of the same provider, and never as themselves. The cookie
 *     carries only the person's id; it means nothing unless the real session
 *     behind it holds that permission, so setting it by hand does nothing.
 *   - Every request other than reading a page is refused at the door while
 *     the cookie is present (proxy.ts), the way out excepted.
 *   - Every database transaction of such a request is read-only
 *     (db/client.ts), so a page that would record something as it renders
 *     cannot, whoever wrote it.
 *   - Starting is written to the audit log, with who looked as whom.
 */

export const VIEW_AS_COOKIE = "roft_view_as";

/**
 * Whose view may be looked at: an active person, or one invited and not yet
 * signed in, who sees exactly what an active one does. A cohort's learners
 * are usually still invited when it is checked before activation (D106).
 * Never a suspended or anonymised person.
 */
export const viewable = (status: string) => status === "active" || status === "invited";

/**
 * The cookie holds the person's id, and ".learner" after it when the look
 * was started from a cohort: someone on it who also holds a staff role is
 * then seen as the learner, which is what was asked for.
 */
export function viewAsValue(userId: string, asLearner: boolean): string {
  return asLearner ? `${userId}.learner` : userId;
}

export function readViewAs(value: string): { userId: string; asLearner: boolean } {
  const [userId, as] = value.split(".");
  return { userId: userId ?? "", asLearner: as === "learner" };
}

/** Whether this person may view the platform as somebody else. */
export function mayViewAs(session: AuthenticatedSession): boolean {
  return !session.viewAs && can(session, "tenant:manage_settings");
}

/**
 * The session as `targetUserId` sees the platform, for the administrator
 * behind `real`; null when that is not allowed or the person cannot be found.
 */
export async function viewAsSession(real: AuthenticatedSession, cookieValue: string): Promise<AuthenticatedSession | null> {
  const { userId: targetUserId, asLearner } = readViewAs(cookieValue);
  if (!mayViewAs(real) || targetUserId === real.userId) return null;
  return withTenant(real.organisationId, async (tx) => {
    const [person] = await tx
      .select({ id: users.id, email: users.email, firstName: users.firstName, lastName: users.lastName, status: users.status, locale: users.locale })
      .from(users)
      .where(eq(users.id, targetUserId));
    if (!person || !viewable(person.status)) return null;
    const held = await loadRoles(tx, person.id);
    // Looking from a cohort, a person who is also staff is seen as the
    // learner they are on it (6 December 2026). Being on a cohort makes them
    // one, whether or not the learner role was also ticked.
    const roles = asLearner ? (["learner"] as typeof held) : held;
    return {
      // The administrator's own session row: signing out ends both.
      sessionId: real.sessionId,
      userId: person.id,
      organisationId: real.organisationId,
      email: person.email,
      firstName: person.firstName,
      lastName: person.lastName,
      roles,
      permissions: permissionsFor({ roles }),
      mustChangePassword: false,
      aiOn: false,
      locale: person.locale,
      viewAs: { byUserId: real.userId, byName: `${real.firstName} ${real.lastName}`.trim() },
    };
  });
}
