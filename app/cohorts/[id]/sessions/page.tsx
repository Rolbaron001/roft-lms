import { CohortView } from "../cohort-view";

/**
 * A cohort's class sessions (job sheet D74). `?kind=induction` opens the add
 * form on that kind, for the links that send someone here to add one (D103).
 */
export default async function CohortSessionsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ kind?: string }>;
}) {
  const { id } = await params;
  const { kind } = await searchParams;
  return <CohortView id={id} part="sessions" addKind={kind} />;
}
