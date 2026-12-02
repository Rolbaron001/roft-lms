import { CohortView } from "../cohort-view";

/** A cohort's learners, and its LEISA (job sheet D74). */
export default async function CohortLearnersPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <CohortView id={id} part="learners" />;
}
