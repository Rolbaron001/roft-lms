"use server";

import { revalidatePath } from "next/cache";
import { requireSession, said } from "@/lib/request";
import { PermissionDeniedError } from "@/lib/rbac";
import { MonitoringRecordError, recordMonitoringVisit, respondToMonitoringVisit } from "@/lib/monitoring-records";
import { MONITORING_AREAS } from "@/lib/monitoring-areas";

export type VisitState = { error?: string; notice?: string };

function problem(error: unknown): string {
  if (error instanceof MonitoringRecordError) return error.message;
  if (error instanceof PermissionDeniedError) return "Recording a monitoring visit is limited to staff who manage enrolments.";
  throw error;
}

const score = (value: FormDataEntryValue | null) => (value ? Number(value) : null);

/** A monitoring visit, recorded after it took place (D122). */
export async function recordVisitAction(_previous: VisitState, formData: FormData): Promise<VisitState> {
  const session = await requireSession();
  const cohortId = String(formData.get("cohortId") ?? "");
  try {
    await recordMonitoringVisit(session, cohortId, {
      visitedOn: String(formData.get("visitedOn") ?? ""),
      monitorName: String(formData.get("monitorName") ?? "") || undefined,
      ratings: Object.fromEntries(MONITORING_AREAS.map((area) => [area, score(formData.get(`rating.${area}`))])),
      overall: score(formData.get("overall")),
      recommendations: String(formData.get("recommendations") ?? "") || undefined,
    });
  } catch (error) {
    return said({ error: problem(error) });
  }
  revalidatePath(`/cohorts/${cohortId}/monitoring`);
  return said({ notice: "Visit recorded." });
}

/** What was done about a visit's recommendations (instrument item 6.1). */
export async function respondAction(_previous: VisitState, formData: FormData): Promise<VisitState> {
  const session = await requireSession();
  const cohortId = String(formData.get("cohortId") ?? "");
  try {
    await respondToMonitoringVisit(session, cohortId, String(formData.get("visitId") ?? ""), String(formData.get("response") ?? ""));
  } catch (error) {
    return said({ error: problem(error) });
  }
  revalidatePath(`/cohorts/${cohortId}/monitoring`);
  return said({ notice: "Saved." });
}
