import { notFound } from "next/navigation";
import { pageLocale, requirePermission } from "@/lib/request";
import { cohortPlan } from "@/lib/cohort-plan";
import { CohortError } from "@/lib/cohorts";
import { CohortView } from "../cohort-view";
import { Planner } from "./planner";

/**
 * Planning a cohort inside the platform (Roland, 7 October 2026), as designed
 * on the canvas that day: the plan week by week, each item editable where it
 * sits, and what learners see on any day beside it. Since D74 the page also
 * holds the cohort's other date tools: reading a roll-out spreadsheet, moving
 * the whole cohort, and the release schedule.
 */
export default async function CohortPlanPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await requirePermission("enrolment:read_all");
  const { locale } = await pageLocale();

  let plan;
  try {
    plan = await cohortPlan(session, id);
  } catch (error) {
    if (error instanceof CohortError) notFound();
    throw error;
  }

  return (
    <CohortView id={id} part="plan">
      <Planner
        plan={plan}
        canManage={session.permissions.includes("enrolment:manage")}
        canSchedule={session.permissions.includes("session:manage")}
        locale={locale}
      />
    </CohortView>
  );
}
