import { redirect } from "next/navigation";

/** Moved under the cohort (D105); the old address still leads there. */
export default async function OldMonitoringVisit({ params }: { params: Promise<{ cohortId: string }> }) {
  const { cohortId } = await params;
  redirect(`/cohorts/${cohortId}/monitoring`);
}
