/**
 * Builds that carry on by themselves (23 December 2026). The person who
 * pressed Build or Continue lets the Studio use their AI extension for that
 * programme until it is finished or stopped; the clock takes the work up when
 * its time comes and at no other time.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { withPlatformScope, withTenant } from "@/db/client";
import { organisations, studioProjects, users } from "@/db/schema";
import { stopStudio, takeUpRuns } from "@/lib/studio/projects";
import type { AuthenticatedSession } from "@/lib/session";

let organisationId: string;
let granted: string;
let withdrawn: string;
const slug = `studio-run-${Date.now()}`;

beforeAll(async () => {
  await withPlatformScope("integration test fixture setup", async (tx) => {
    [{ id: organisationId }] = await tx.insert(organisations).values({ slug, legalName: "Studio Run (Pty) Ltd", displayName: "Studio Run", status: "active" }).returning({ id: organisations.id });
    const person = async (name: string, programmeStudio: boolean) =>
      (await tx.insert(users).values({ organisationId, email: `${name}@${slug}.test`, firstName: name, lastName: "Test", status: "active", programmeStudio }).returning({ id: users.id }))[0].id;
    granted = await person("granted", true);
    withdrawn = await person("withdrawn", false);
  });
});

afterAll(async () => {
  await withPlatformScope("integration test clean-up", (tx) => tx.delete(organisations).where(eq(organisations.id, organisationId)));
});

const NOW = new Date();
const ago = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000);

const SETTINGS = { prefix: "EX", year: 2027, induction: "2027-01-13", inductionStart: "18:30", inductionEnd: "19:30", firstLecture: "2027-01-20", weekday: 3, perMonth: 3, lectureStart: "18:30", lectureEnd: "20:30", summativeEnd: "21:30", moderationDays: 21, eisaPreparation: 3 };

async function project(values: Partial<typeof studioProjects.$inferInsert>): Promise<string> {
  const source = { saqaId: "99999", title: "Example", kind: "full", modules: [], exitLevelOutcomes: [], notes: [], text: { curriculum: "", qualification: "", assessment: "" } };
  const [row] = await withTenant(organisationId, (tx) =>
    tx.insert(studioProjects).values({ organisationId, saqaId: "99999", title: "Example", createdById: granted, source, settings: SETTINGS, status: "failed", runStage: "build", ...values } as typeof studioProjects.$inferInsert).returning({ id: studioProjects.id }),
  );
  return row.id;
}
const read = async (id: string) => (await withTenant(organisationId, (tx) => tx.select().from(studioProjects).where(eq(studioProjects.id, id))))[0];

describe("the Studio's clock", () => {
  it("leaves alone what is still waiting, still working, stopped or approved", async () => {
    const waiting = await project({ runById: granted, resumeAt: new Date(NOW.getTime() + 60_000) });
    const working = await project({ runById: granted, heartbeatAt: ago(1) });
    const stopped = await project({ runById: null, resumeAt: ago(5), heartbeatAt: ago(50) });
    const approved = await project({ runById: granted, resumeAt: ago(5), signedOffAt: ago(1) });
    const taken = await takeUpRuns(NOW);
    for (const id of [waiting, working, stopped, approved]) expect(taken).not.toContain(id);
  });

  it("takes up a run whose time has come and one whose server went away, once", async () => {
    const due = await project({ runById: granted, resumeAt: ago(1), heartbeatAt: ago(300) });
    const cut = await project({ runById: granted, heartbeatAt: ago(10) });
    const [a, b] = await Promise.all([takeUpRuns(NOW), takeUpRuns(NOW)]);
    expect([...a, ...b].filter((id) => id === due || id === cut).sort()).toEqual([due, cut].sort());
    // With no study units there is nothing to build: the run ends and holds nobody's permission.
    await expect.poll(async () => (await read(due)).runById, { timeout: 15_000 }).toBeNull();
    await expect.poll(async () => (await read(cut)).runById, { timeout: 15_000 }).toBeNull();
  });

  it("does not let one that cannot start hold up the others", async () => {
    const broken = await project({ runById: granted, resumeAt: ago(3), settings: { prefix: "EX", year: 2027 } });
    const sound = await project({ runById: granted, resumeAt: ago(1) });
    const taken = await takeUpRuns(NOW);
    expect(taken).toContain(sound);
    expect(taken).not.toContain(broken);
    expect((await read(broken)).message).toMatch(/could not carry on by itself/);
    await expect.poll(async () => (await read(sound)).runById, { timeout: 15_000 }).toBeNull();
  });

  it("does not carry on for a person whose studio was withdrawn", async () => {
    const id = await project({ runById: withdrawn, resumeAt: ago(1) });
    expect(await takeUpRuns(NOW)).not.toContain(id);
    const row = await read(id);
    expect(row.runById).toBeNull();
    expect(row.message).toMatch(/no longer has the studio/);
  });

  it("is stopped by Stop", async () => {
    const id = await project({ runById: granted, resumeAt: new Date(NOW.getTime() + 60_000) });
    await stopStudio({ userId: granted, organisationId, roles: [], programmeStudio: true } as unknown as AuthenticatedSession, id);
    const row = await read(id);
    expect([row.runById, row.resumeAt]).toEqual([null, null]);
    expect(row.message).toMatch(/^Stopped\./);
  });
});
