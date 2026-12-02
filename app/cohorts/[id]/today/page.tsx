import { CohortView } from "../cohort-view";

/** Running a cohort day to day (job sheet D74). */
export default async function CohortTodayPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <CohortView id={id} part="today" />;
}
