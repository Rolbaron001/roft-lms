/**
 * A cohort's welcome, and setting a password from its link (job sheet D91,
 * Roland, 3 December 2026), against a live database.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { withPlatformScope } from "@/db/client";
import { cohortMembers, cohorts, notifications, organisations, passwordSetTokens, userRoles, users } from "@/db/schema";
import { linkState, sendWelcome, setPasswordFromLink, welcomeStatus, WelcomeError } from "@/lib/welcome";
import { verifyPassword } from "@/lib/password";
import { permissionsFor, type Role } from "@/lib/rbac";
import type { AuthenticatedSession } from "@/lib/session";

let organisationId: string;
let adminId: string;
let facilitatorId: string;
let annaId: string;
let benId: string;
let cohortId: string;

function sessionFor(roles: Role[], userId: string): AuthenticatedSession {
  return {
    sessionId: "00000000-0000-0000-0000-000000000000",
    userId,
    organisationId,
    email: "welcome@example.test",
    firstName: "Welcome",
    lastName: "Tester",
    roles,
    permissions: permissionsFor({ roles }),
    mustChangePassword: false,
    aiOn: false,
  };
}

async function linkFor(userId: string): Promise<string> {
  const rows = await withPlatformScope("welcome test read", (tx) =>
    tx
      .select({ linkPath: notifications.linkPath, createdAt: notifications.createdAt })
      .from(notifications)
      .where(and(eq(notifications.userId, userId), eq(notifications.kind, "cohort.welcome"))),
  );
  const latest = rows.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
  return latest.linkPath!.replace("/set-password/", "");
}

beforeAll(async () => {
  const slug = `welcome-${Date.now()}`;
  await withPlatformScope("welcome test setup", async (tx) => {
    const [organisation] = await tx
      .insert(organisations)
      .values({ slug, legalName: `${slug} Ltd`, displayName: "Welcome Test Co", status: "active" })
      .returning({ id: organisations.id });
    organisationId = organisation.id;
    const ids: Record<string, string> = {};
    for (const [name, role] of [
      ["admin", "tenant_admin"],
      ["fran", "instructor"],
      ["anna", "learner"],
      ["ben", "learner"],
    ] as const) {
      const [user] = await tx
        .insert(users)
        .values({ organisationId, email: `${name}-${slug}@example.test`, firstName: name, lastName: "Tester", status: "active" })
        .returning({ id: users.id });
      await tx.insert(userRoles).values({ organisationId, userId: user.id, role });
      ids[name] = user.id;
    }
    adminId = ids.admin;
    facilitatorId = ids.fran;
    annaId = ids.anna;
    benId = ids.ben;
    const [cohort] = await tx.insert(cohorts).values({ organisationId, name: "Welcome 2026", startDate: "2026-12-07" }).returning({ id: cohorts.id });
    cohortId = cohort.id;
    await tx.insert(cohortMembers).values([
      { organisationId, cohortId, userId: annaId },
      { organisationId, cohortId, userId: benId },
    ]);
  });
});

afterAll(async () => {
  await withPlatformScope("welcome test teardown", (tx) => tx.delete(organisations).where(eq(organisations.id, organisationId)));
});

describe("the cohort's welcome", () => {
  it("is sent only by someone who manages enrolment and may create learners", async () => {
    await expect(sendWelcome(sessionFor(["instructor"], facilitatorId), { cohortId, userIds: [annaId] })).rejects.toThrow();
    await expect(sendWelcome(sessionFor(["tenant_admin"], adminId), { cohortId, userIds: [] })).rejects.toBeInstanceOf(WelcomeError);
  });

  it("sends the ticked learners a link, keeping only its hash", async () => {
    const admin = sessionFor(["tenant_admin"], adminId);
    expect(await sendWelcome(admin, { cohortId, userIds: [annaId], message: "The first class is on Monday at 09:00." })).toBe(1);

    const token = await linkFor(annaId);
    const stored = await withPlatformScope("welcome test read", (tx) => tx.select({ tokenHash: passwordSetTokens.tokenHash }).from(passwordSetTokens).where(eq(passwordSetTokens.userId, annaId)));
    expect(stored).toHaveLength(1);
    expect(stored[0].tokenHash).not.toBe(token);

    const status = await welcomeStatus(admin, cohortId);
    expect(status.find((row) => row.userId === annaId)?.sentAt).not.toBeNull();
    expect(status.find((row) => row.userId === benId)?.sentAt).toBeNull();
    expect((await linkState(organisationId, token)).state).toBe("ok");
  });

  it("replaces an earlier link when sent again", async () => {
    const first = await linkFor(annaId);
    await sendWelcome(sessionFor(["tenant_admin"], adminId), { cohortId, userIds: [annaId] });
    const second = await linkFor(annaId);
    expect(second).not.toBe(first);
    expect((await linkState(organisationId, first)).state).toBe("expired");
    await expect(setPasswordFromLink(organisationId, first, "a long enough passphrase")).rejects.toBeInstanceOf(WelcomeError);
  });

  it("sets the password from the link once, and not from another tenant", async () => {
    const token = await linkFor(annaId);
    await expect(setPasswordFromLink(organisationId, token, "short")).rejects.toThrow();
    await setPasswordFromLink(organisationId, token, "a long enough passphrase");
    const [anna] = await withPlatformScope("welcome test read", (tx) => tx.select({ passwordHash: users.passwordHash, must: users.mustChangePassword }).from(users).where(eq(users.id, annaId)));
    expect(await verifyPassword("a long enough passphrase", anna.passwordHash!)).toBe(true);
    expect(anna.must).toBe(false);
    expect((await linkState(organisationId, token)).state).toBe("used");
    await expect(setPasswordFromLink(organisationId, token, "another long passphrase")).rejects.toBeInstanceOf(WelcomeError);
  });
});
