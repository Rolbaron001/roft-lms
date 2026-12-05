import { pageLocale, requirePermission } from "@/lib/request";
import { cohortLifecycle } from "@/lib/cohort-lifecycle";
import { toCsv } from "@/lib/reporting";
import { flagWords } from "@/components/lifecycle-words";

/**
 * The cohort's roster with each learner's life-cycle flags, QCTO status
 * included (job sheet D99, Heidi's section 4.2). Built when downloaded, so it
 * matches the records at that moment.
 */
export async function GET(_request: Request, context: { params: Promise<{ cohortId: string }> }) {
  const { cohortId } = await context.params;
  const session = await requirePermission("enrolment:read_all");
  const { t } = await pageLocale();
  const life = await cohortLifecycle(session, cohortId);

  const csv = toCsv(
    [
      t("life.col.learner"),
      t("life.col.enrolment"),
      t("life.col.induction"),
      t("life.col.standing"),
      t("life.col.eligibility"),
      t("life.col.mock"),
      t("life.score"),
      t("life.col.outcome"),
    ],
    life.learners.map((learner) => [
      learner.name,
      flagWords(t, learner.flags.enrolment),
      flagWords(t, learner.flags.induction),
      flagWords(t, learner.flags.standing),
      flagWords(t, learner.flags.eligibility),
      flagWords(t, learner.flags.mock),
      learner.mockScore,
      flagWords(t, learner.flags.outcome),
    ]),
  );

  const filename = `Learners - ${life.cohort.name}.csv`.replace(/[^\w \-.]/g, "");
  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${filename}"`,
    },
  });
}
