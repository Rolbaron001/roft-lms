import { CohortView } from "../cohort-view";

/** A cohort's attendance, results, work experience and feedback (job sheet D74). */
export default async function CohortResultsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <CohortView id={id} part="results" />;
}
