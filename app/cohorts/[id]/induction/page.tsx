import { CohortView } from "../cohort-view";

/** A cohort's induction and the welcome that gives its learners access (job sheet D99). */
export default async function CohortInductionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <CohortView id={id} part="induction" />;
}
