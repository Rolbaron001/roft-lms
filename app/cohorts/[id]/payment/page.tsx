import { redirect } from "next/navigation";

/**
 * The payment used to be a step of the cohort (D73, D96). Since 4 December
 * 2026 it is a finance record on its own page (Heidi), so an old link lands
 * there with this cohort chosen.
 */
export default async function CohortPaymentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/payments?cohort=${id}`);
}
