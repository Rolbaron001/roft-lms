import { CohortView } from "./cohort-view";

/**
 * A cohort's overview: the guide, and one line per step with a way in (job
 * sheet D74). Each step is its own page; see cohort-view.tsx.
 */
export default async function CohortPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <CohortView id={id} part="overview" />;
}
