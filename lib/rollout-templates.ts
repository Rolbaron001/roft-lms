import { and, desc, eq } from "drizzle-orm";
import { withTenant, type TenantDatabase } from "@/db/client";
import { cohorts, courses, qualifications, rolloutTemplates } from "@/db/schema";
import { recordAudit } from "./audit";
import type { ParsedRollout } from "./rollout-import";
import { anchorOf, shiftContent, templateGaps, type RolloutContent } from "./rollout-template-shape";
import { assertSessionCan, type AuthenticatedSession } from "./session";
import { holidaysForTenant } from "./tenant-holidays";

/**
 * Programme roll-out templates (job sheet D95): kept from a roll-out schedule
 * read on a cohort, and drafted into the next cohort of the same programme.
 * The arithmetic is in lib/rollout-template-shape.ts.
 */

export function contentOf(parsed: ParsedRollout): RolloutContent {
  return {
    rows: parsed.rows,
    handouts: [...parsed.handouts.entries()],
    submissions: [...parsed.submissions.entries()],
    unitStarts: [...parsed.unitStarts.entries()],
    summatives: [...parsed.summatives.entries()],
    unused: parsed.unused,
  };
}

export function parsedOf(content: RolloutContent): ParsedRollout {
  return {
    rows: content.rows,
    handouts: new Map(content.handouts),
    submissions: new Map(content.submissions),
    unitStarts: new Map(content.unitStarts),
    summatives: new Map(content.summatives),
    unused: content.unused,
  };
}

export type RolloutTemplate = {
  id: string;
  programme: string;
  filename: string;
  firstDate: string | null;
  classes: number;
  gaps: string[];
  createdAt: Date;
};

/** The programme a cohort walks: its qualification, or its course. */
async function programmeOf(tx: TenantDatabase, cohortId: string) {
  const [cohort] = await tx
    .select({ startDate: cohorts.startDate, qualificationId: cohorts.qualificationId, courseId: cohorts.courseId })
    .from(cohorts)
    .where(eq(cohorts.id, cohortId));
  if (!cohort) throw new Error("No such cohort.");
  return cohort;
}

async function findTemplate(tx: TenantDatabase, programme: { qualificationId: string | null; courseId: string | null }) {
  const where = programme.qualificationId
    ? eq(rolloutTemplates.qualificationId, programme.qualificationId)
    : programme.courseId
      ? eq(rolloutTemplates.courseId, programme.courseId)
      : null;
  if (!where) return null;
  const [row] = await tx.select().from(rolloutTemplates).where(where).orderBy(desc(rolloutTemplates.createdAt)).limit(1);
  return row ?? null;
}

/** Stores the template for one programme, replacing any earlier one. */
async function storeTemplate(
  tx: TenantDatabase,
  session: AuthenticatedSession,
  programme: { qualificationId: string | null; courseId: string | null },
  parsed: ParsedRollout,
  filename: string,
  from: Record<string, string>,
): Promise<{ gaps: string[] }> {
  if (!programme.qualificationId && !programme.courseId) throw new Error("This cohort has no programme to keep a template for.");
  const content = contentOf(parsed);
  const gaps = templateGaps(content);
  const match = programme.qualificationId
    ? eq(rolloutTemplates.qualificationId, programme.qualificationId)
    : eq(rolloutTemplates.courseId, programme.courseId!);
  await tx.delete(rolloutTemplates).where(and(eq(rolloutTemplates.organisationId, session.organisationId), match));
  const [saved] = await tx
    .insert(rolloutTemplates)
    .values({
      organisationId: session.organisationId,
      qualificationId: programme.qualificationId,
      courseId: programme.qualificationId ? null : programme.courseId,
      filename: filename.slice(0, 300),
      content,
      gaps,
      createdById: session.userId,
    })
    .returning({ id: rolloutTemplates.id });
  await recordAudit(tx, {
    organisationId: session.organisationId,
    actorId: session.userId,
    action: "rollout_template.saved",
    entityType: "rollout_template",
    entityId: saved.id,
    after: { ...from, filename, classes: content.rows.length, gaps: gaps.length },
  });
  return { gaps };
}

/** Keeps a roll-out read on this cohort as its programme's template, replacing any earlier one. */
export async function saveTemplateFromCohort(session: AuthenticatedSession, cohortId: string, parsed: ParsedRollout, filename: string): Promise<{ gaps: string[] }> {
  assertSessionCan(session, "enrolment:manage");
  return withTenant(session.organisationId, async (tx) =>
    storeTemplate(tx, session, await programmeOf(tx, cohortId), parsed, filename, { cohortId }),
  );
}

/**
 * Keeps a roll-out schedule as the qualification's template, uploaded on the
 * qualification itself (Roland, 3 December 2026: "uploaded with the
 * qualification"). Whoever builds qualifications or runs cohorts may.
 */
export async function saveTemplateForQualification(session: AuthenticatedSession, qualificationId: string, parsed: ParsedRollout, filename: string): Promise<{ gaps: string[] }> {
  if (!session.permissions.includes("qualification:manage")) assertSessionCan(session, "enrolment:manage");
  return withTenant(session.organisationId, async (tx) => {
    const [found] = await tx.select({ id: qualifications.id }).from(qualifications).where(eq(qualifications.id, qualificationId));
    if (!found) throw new Error("No such qualification.");
    return storeTemplate(tx, session, { qualificationId, courseId: null }, parsed, filename, { qualificationId });
  });
}

/** The qualification's template, if it has one. */
export async function templateForQualification(session: AuthenticatedSession, qualificationId: string): Promise<RolloutTemplate | null> {
  return withTenant(session.organisationId, async (tx) => {
    const row = await findTemplate(tx, { qualificationId, courseId: null });
    if (!row) return null;
    const content = row.content as RolloutContent;
    return { id: row.id, programme: "", filename: row.filename, firstDate: anchorOf(content), classes: content.rows.length, gaps: row.gaps, createdAt: row.createdAt };
  });
}

/** The template this cohort's programme has, if any. */
export async function templateForCohort(session: AuthenticatedSession, cohortId: string): Promise<RolloutTemplate | null> {
  assertSessionCan(session, "enrolment:read_all");
  return withTenant(session.organisationId, async (tx) => {
    const programme = await programmeOf(tx, cohortId);
    const row = await findTemplate(tx, programme);
    if (!row) return null;
    const [named] = row.qualificationId
      ? await tx.select({ title: qualifications.title }).from(qualifications).where(eq(qualifications.id, row.qualificationId))
      : await tx.select({ title: courses.title }).from(courses).where(eq(courses.id, row.courseId!));
    const content = row.content as RolloutContent;
    return {
      id: row.id,
      programme: named?.title ?? "",
      filename: row.filename,
      firstDate: anchorOf(content),
      classes: content.rows.length,
      gaps: row.gaps,
      createdAt: row.createdAt,
    };
  });
}

/** The programme's template moved to this cohort's start date, off the tenant's holidays. Saves nothing. */
export async function draftFromTemplate(session: AuthenticatedSession, cohortId: string): Promise<ParsedRollout> {
  assertSessionCan(session, "enrolment:manage");
  const { startDate, content } = await withTenant(session.organisationId, async (tx) => {
    const programme = await programmeOf(tx, cohortId);
    const row = await findTemplate(tx, programme);
    if (!row) throw new Error("This cohort's programme has no roll-out template yet. Read a roll-out schedule on a cohort of it and keep it as the template.");
    return { startDate: programme.startDate, content: row.content as RolloutContent };
  });
  const holidays = [
    ...(await holidaysForTenant(session.organisationId, startDate)),
    // A programme runs for months: take in the years after it starts too.
    ...(await holidaysForTenant(session.organisationId, `${Number(startDate.slice(0, 4)) + 2}${startDate.slice(4)}`)),
  ];
  return parsedOf(shiftContent(content, startDate, holidays));
}
