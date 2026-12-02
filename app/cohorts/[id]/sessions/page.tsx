import { CohortView } from "../cohort-view";

/** A cohort's class sessions (job sheet D74). */
export default async function CohortSessionsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <CohortView id={id} part="sessions" />;
}
