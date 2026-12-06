import { redirect } from "next/navigation";

/**
 * The cohort's tracker now lives on the cohort's own overview (Roland,
 * 6 December 2026, D105: "Work the info into the particular cohort's existing
 * tracker"). The old address still leads there, so a bookmark keeps working.
 */
export default async function OldCohortTracker({ params }: { params: Promise<{ cohortId: string }> }) {
  const { cohortId } = await params;
  redirect(`/cohorts/${cohortId}#tracker`);
}
