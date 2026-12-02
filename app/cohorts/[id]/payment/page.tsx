import { CohortView } from "../cohort-view";

/** A cohort's invoice and payment, the last step of setting it up (job sheet D73, D74). */
export default async function CohortPaymentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <CohortView id={id} part="payment" />;
}
