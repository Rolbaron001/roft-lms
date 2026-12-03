import { Card } from "@/components/ui";
import { StaffForm } from "@/components/staff-form";
import { eligibleStaff, programmeStaffFor, unitStaffOf, type StaffScope } from "@/lib/programme-staff";
import { withTenant } from "@/db/client";
import { studyUnits } from "@/db/schema";
import { asc, eq } from "drizzle-orm";
import type { Translate } from "@/lib/i18n";
import type { AuthenticatedSession } from "@/lib/session";

/**
 * "People on this programme" (job sheet D27): its facilitators, assessors and
 * moderators, for any kind of programme. A study unit's course names people
 * for the study unit; where it names none, the qualification's hold.
 *
 * On a qualification it also lists the people named for one study unit, with
 * the unit's code, and names people for a unit through "For" (D89, Roland,
 * 3 December 2026): this is managed on the Overview, not on each unit's page.
 */
export async function StaffCard({ session, scope, path, t, intro }: { session: AuthenticatedSession; scope: StaffScope; path: string; t: Translate; intro: string }) {
  const canManage = session.permissions.includes("user:manage_roles");
  const qualificationId = "qualificationId" in scope ? scope.qualificationId : null;
  const [rows, eligible, unitRows, units] = await Promise.all([
    programmeStaffFor(session, scope),
    canManage ? eligibleStaff(session) : Promise.resolve({ facilitator: [], assessor: [], moderator: [] }),
    qualificationId ? unitStaffOf(session, qualificationId) : Promise.resolve([]),
    qualificationId
      ? withTenant(session.organisationId, (tx) =>
          tx.select({ id: studyUnits.id, code: studyUnits.code }).from(studyUnits).where(eq(studyUnits.qualificationId, qualificationId)).orderBy(asc(studyUnits.sortOrder)),
        )
      : Promise.resolve([]),
  ]);
  const [name, id] = Object.entries(scope)[0] as ["qualificationId" | "studyUnitId" | "courseId" | "learningPathId", string];
  return (
    <Card section={{ id: "people", label: t("staff.title") }} title={t("staff.title")} description={intro}>
      <StaffForm scope={{ name, id }} path={path} rows={[...rows, ...unitRows]} eligible={eligible} canManage={canManage} units={units} />
    </Card>
  );
}
