import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { withTenant } from "@/db/client";
import { cohorts, monitoringVisits, users } from "@/db/schema";
import { recordAudit } from "./audit";
import { assertSessionCan, type AuthenticatedSession } from "./session";
import { MONITORING_AREAS, type MonitoringArea } from "./monitoring-areas";

/**
 * What the QCTO's monitor found, recorded after the visit (job sheet D122).
 *
 * The instrument ends with a four-point judgement on six key monitoring
 * areas and an overall judgement that is not their average, then the
 * monitor's recommendations. The next monitor asks what was done about the
 * last one's recommendations (item 6.1), so the provider's response is kept
 * with them.
 */

export class MonitoringRecordError extends Error {
  constructor(
    message: string,
    readonly reason: "not_found" | "invalid",
  ) {
    super(message);
    this.name = "MonitoringRecordError";
  }
}

const rating = z.coerce.number().int().min(1).max(4).nullable().optional();
const ISO = /^\d{4}-\d{2}-\d{2}$/;

const visitInput = z.object({
  visitedOn: z.string().regex(ISO, "Give the date of the visit."),
  monitorName: z.string().trim().max(200).optional(),
  ratings: z.object(Object.fromEntries(MONITORING_AREAS.map((area) => [area, rating])) as Record<MonitoringArea, typeof rating>).default({}),
  overall: rating,
  recommendations: z.string().trim().max(8000).optional(),
});

export type MonitoringVisitRecord = {
  id: string;
  visitedOn: string;
  monitorName: string | null;
  ratings: Partial<Record<MonitoringArea, number>>;
  overall: number | null;
  recommendations: string | null;
  response: string | null;
  respondedOn: string | null;
  recordedBy: string | null;
};

async function cohortExists(session: AuthenticatedSession, cohortId: string) {
  const found = await withTenant(session.organisationId, (tx) =>
    tx.select({ id: cohorts.id }).from(cohorts).where(eq(cohorts.id, cohortId)),
  );
  if (found.length === 0) throw new MonitoringRecordError("That cohort was not found.", "not_found");
}

/** Records a visit: its date, the monitor, the ratings and the recommendations. */
export async function recordMonitoringVisit(
  session: AuthenticatedSession,
  cohortId: string,
  input: z.input<typeof visitInput>,
  today = new Date().toISOString().slice(0, 10),
) {
  assertSessionCan(session, "enrolment:manage");
  const parsed = visitInput.safeParse(input);
  if (!parsed.success) throw new MonitoringRecordError(parsed.error.issues[0]?.message ?? "Check the visit's details.", "invalid");
  const visit = parsed.data;
  if (visit.visitedOn > today) throw new MonitoringRecordError("Record a visit once it has taken place.", "invalid");
  await cohortExists(session, cohortId);

  const ratings = Object.fromEntries(
    Object.entries(visit.ratings).filter((entry): entry is [string, number] => typeof entry[1] === "number"),
  );
  return withTenant(session.organisationId, async (tx) => {
    const [row] = await tx
      .insert(monitoringVisits)
      .values({
        organisationId: session.organisationId,
        cohortId,
        visitedOn: visit.visitedOn,
        monitorName: visit.monitorName || null,
        ratings,
        overall: visit.overall ?? null,
        recommendations: visit.recommendations || null,
        recordedById: session.userId,
      })
      .returning({ id: monitoringVisits.id });
    await recordAudit(tx, {
      organisationId: session.organisationId,
      actorId: session.userId,
      action: "monitoring_visit.recorded",
      entityType: "monitoring_visit",
      entityId: row.id,
      after: { cohortId, visitedOn: visit.visitedOn, ratings, overall: visit.overall ?? null },
    });
    return row;
  });
}

/** What the provider did about a visit's recommendations (instrument item 6.1). */
export async function respondToMonitoringVisit(
  session: AuthenticatedSession,
  cohortId: string,
  visitId: string,
  response: string,
  today = new Date().toISOString().slice(0, 10),
) {
  assertSessionCan(session, "enrolment:manage");
  const text = response.trim();
  if (!text) throw new MonitoringRecordError("Say what was done about the recommendations.", "invalid");
  if (text.length > 8000) throw new MonitoringRecordError("Keep the response under 8,000 characters.", "invalid");
  return withTenant(session.organisationId, async (tx) => {
    const updated = await tx
      .update(monitoringVisits)
      .set({ response: text, respondedOn: today, respondedById: session.userId })
      .where(and(eq(monitoringVisits.id, visitId), eq(monitoringVisits.cohortId, cohortId)))
      .returning({ id: monitoringVisits.id });
    if (updated.length === 0) throw new MonitoringRecordError("That visit was not found.", "not_found");
    await recordAudit(tx, {
      organisationId: session.organisationId,
      actorId: session.userId,
      action: "monitoring_visit.responded",
      entityType: "monitoring_visit",
      entityId: visitId,
      after: { cohortId, respondedOn: today },
    });
  });
}

/** Every recorded visit to a cohort, the latest first. */
export async function monitoringVisitsFor(session: AuthenticatedSession, cohortId: string): Promise<MonitoringVisitRecord[]> {
  assertSessionCan(session, "enrolment:read_all");
  const rows = await withTenant(session.organisationId, (tx) =>
    tx
      .select({
        id: monitoringVisits.id,
        visitedOn: monitoringVisits.visitedOn,
        monitorName: monitoringVisits.monitorName,
        ratings: monitoringVisits.ratings,
        overall: monitoringVisits.overall,
        recommendations: monitoringVisits.recommendations,
        response: monitoringVisits.response,
        respondedOn: monitoringVisits.respondedOn,
        recordedByFirst: users.firstName,
        recordedByLast: users.lastName,
      })
      .from(monitoringVisits)
      .leftJoin(users, eq(users.id, monitoringVisits.recordedById))
      .where(eq(monitoringVisits.cohortId, cohortId))
      .orderBy(desc(monitoringVisits.visitedOn), desc(monitoringVisits.createdAt)),
  );
  return rows.map(({ recordedByFirst, recordedByLast, ...row }) => ({
    ...row,
    ratings: (row.ratings ?? {}) as Partial<Record<MonitoringArea, number>>,
    recordedBy: recordedByFirst ? `${recordedByFirst} ${recordedByLast ?? ""}`.trim() : null,
  }));
}
