import { CohortView } from "../cohort-view";

/** A cohort's external assessment: dates, registration, mock and readiness (job sheet D99). */
export default async function CohortEisaPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <CohortView id={id} part="eisa" />;
}
