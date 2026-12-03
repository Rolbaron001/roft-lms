/**
 * A programme's steps, from its curriculum to its learners: one list for the
 * Overview's step map and for the guide on every other programme page.
 *
 * Moved out of app/qualifications/[id]/page.tsx on 1 December 2026 (job
 * sheet D66): Heidi and Roland found the guide "was not traveling across
 * pages", because only the Overview could work the steps out. Each step now
 * also carries a hint saying where it goes and what happens there (D70).
 */
import type { Translate } from "@/lib/i18n";
import type { Step } from "@/components/progress-map";
import type { Verification } from "./qualification-build";
import type { DeliveryReadiness } from "./delivery-readiness";
import { TEACHING_KINDS, listProgrammeDocuments, type DocumentKind } from "./programme-documents";
import { curriculumOutline } from "./authoring";
import { capturableDocuments } from "./capture-from-documents";
import { verificationOf } from "./qualification-build";
import { deliveryReadiness } from "./delivery-readiness";
import type { AuthenticatedSession } from "./session";

export type StepInput = {
  id: string;
  modules: number;
  criteria: number;
  studyUnits: number;
  unplacedModules: number;
  teachingMaterial: number;
  capture: { total: number; captured: number } | null;
  verification: Verification | null;
  delivery: DeliveryReadiness | null;
};

export function buildProgrammeSteps(input: StepInput, t: Translate, day: (date: Date | string) => string): Step[] {
  const { id, verification, capture, delivery } = input;
  const studyUnitsPlaced = input.studyUnits > 0 && input.unplacedModules === 0;
  const built = Boolean(verification && (verification.live || (verification.built && (!capture || capture.captured === capture.total))));
  const holding = verification
    ? verification.programme.blocking.length + verification.units.reduce((sum, unit) => sum + unit.blocking.length, 0)
    : 0;

  const steps: Step[] = [
    {
      title: t("qualPage.step.curriculum"),
      done: input.modules > 0,
      state:
        input.modules > 0
          ? t("qualPage.step.curriculumDone", { modules: input.modules, criteria: input.criteria })
          : t("qualPage.step.curriculumTodo"),
      href: `/qualifications/${id}#curriculum`,
      action: t("qualPage.step.curriculumAction"),
      hint: t("qualPage.hint.curriculum"),
    },
    {
      title: t("qualPage.step.units"),
      done: studyUnitsPlaced,
      state: studyUnitsPlaced
        ? t("qualPage.step.unitsDone", { count: input.studyUnits })
        : input.studyUnits === 0
          ? t("qualPage.step.unitsNone")
          : input.unplacedModules === 1
            ? t("qualPage.step.unitsSomeOne")
            : t("qualPage.step.unitsSome", { count: input.unplacedModules }),
      href: `/qualifications/${id}?view=build#add-document`,
      action: t("qualPage.step.unitsAction"),
      hint: t("qualPage.hint.units"),
    },
    {
      title: t("qualPage.step.material"),
      done: input.teachingMaterial > 0,
      state: input.teachingMaterial > 0 ? t("qualPage.step.materialDone", { count: input.teachingMaterial }) : t("qualPage.step.materialTodo"),
      href: `/qualifications/${id}?view=build#material`,
      action: t("qualPage.step.materialAction"),
      hint: t("qualPage.hint.material"),
    },
    ...(verification
      ? [
          {
            title: t("qualPage.step.built"),
            // Done once built and every paper captured, and in any case once it
            // is live: a live qualification was built (Roland, 19 November 2026).
            done: built,
            state: built
              ? t("qualPage.step.builtDone", { units: verification.units.length, papers: capture?.captured ?? 0 })
              : t("qualPage.step.builtTodo"),
            href: `/qualifications/${id}/verify`,
            action: t("qualPage.step.builtAction"),
            hint: t("qualPage.hint.built"),
          },
          // Two steps, not one (Roland, 3 December 2026): the guide moves to
          // "Checked", then to "Make it live", each with its own button.
          {
            title: t("qualPage.step.checked"),
            done: verification.live || verification.checked,
            state:
              verification.live || verification.checked
                ? t("qualPage.step.checkedDone")
                : verification.ready
                  ? t("qualPage.step.liveReady")
                  : t("qualPage.step.liveTodo", { count: holding }),
            // While something holds it back, the button goes to that list:
            // "I have checked it" cannot be pressed yet.
            href: verification.ready || verification.live ? `/qualifications/${id}/verify#check` : `/qualifications/${id}/verify#holds`,
            action: verification.ready || verification.live ? t("qualPage.step.checkedAction") : t("qualPage.step.holdsAction"),
            hint: t("qualPage.hint.checked"),
          },
          {
            title: t("qualPage.step.live"),
            done: verification.live,
            state: verification.live ? t("qualPage.step.liveDone") : t("qualPage.step.liveAfterCheck"),
            href: `/qualifications/${id}/verify#make-live`,
            action: t("qualPage.step.liveAction"),
            hint: t("qualPage.hint.live"),
          },
        ]
      : capture && capture.total > 0
        ? [
            {
              title: t("qualPage.step.capture"),
              done: capture.captured === capture.total,
              state:
                capture.captured === capture.total
                  ? t("qualPage.step.captureDone", { count: capture.total })
                  : t("qualPage.step.captureTodo", { captured: capture.captured, total: capture.total }),
              href: `/qualifications/${id}?view=build#capture`,
              action: t("qualPage.step.captureAction"),
              hint: t("qualPage.hint.capture"),
            },
          ]
        : []),
  ];

  // After it is live: its people, a cohort, and learners in the cohort (17 November 2026).
  if (delivery && input.studyUnits > 0) {
    const missing = [
      delivery.staff.facilitator ? null : t("qualPage.step.facilitator"),
      delivery.staff.assessor ? null : t("qualPage.step.assessor"),
      delivery.staff.moderator ? null : t("qualPage.step.moderator"),
    ].filter(Boolean);
    const first = delivery.cohorts[0];
    steps.push(
      {
        title: t("qualPage.step.people"),
        done: missing.length === 0,
        state:
          missing.length === 0
            ? t("qualPage.step.peopleDone", {
                facilitators: delivery.staff.facilitator,
                assessors: delivery.staff.assessor,
                moderators: delivery.staff.moderator,
              })
            : t("qualPage.step.peopleTodo", { missing: missing.join(", ") }),
        href: `/qualifications/${id}#people`,
        action: t("qualPage.step.peopleAction"),
        hint: t("qualPage.hint.people"),
      },
      {
        title: t("qualPage.step.cohort"),
        done: delivery.cohorts.length > 0,
        state: first
          ? t("qualPage.step.cohortDone", { count: delivery.cohorts.length, date: day(first.startDate) })
          : delivery.rolloutScheduleFiled
            ? t("qualPage.step.cohortSchedule")
            : t("qualPage.step.cohortTodo"),
        href: first ? `/cohorts/${first.id}` : `/cohorts?for=qualification:${id}`,
        action: t("qualPage.step.cohortAction"),
        hint: t("qualPage.hint.cohort"),
      },
      {
        title: t("qualPage.step.learners"),
        done: delivery.learners > 0,
        state: delivery.learners > 0 ? t("qualPage.step.learnersDone", { count: delivery.learners }) : t("qualPage.step.learnersTodo"),
        href: first ? `/cohorts/${first.id}` : `/cohorts?for=qualification:${id}`,
        action: t("qualPage.step.learnersAction"),
        hint: t("qualPage.hint.learners"),
      },
    );
  }
  return steps;
}

/**
 * The steps for a programme page other than its Overview, loading what they
 * need. Only for whoever manages programmes, as on the Overview; null for
 * anyone else, who sees no guide.
 */
export async function loadProgrammeSteps(
  session: AuthenticatedSession,
  id: string,
  t: Translate,
  day: (date: Date | string) => string,
): Promise<Step[] | null> {
  const can = (permission: string) => session.permissions.includes(permission as never);
  if (!can("qualification:manage")) return null;
  const outline = await curriculumOutline(session, id);
  const documents = await listProgrammeDocuments(session, id);
  const capturable = can("assessment:author") ? await capturableDocuments(session, id) : [];
  const verification = can("course:author") && can("assessment:author") ? await verificationOf(session, id) : null;
  const delivery = await deliveryReadiness(session, id);
  return buildProgrammeSteps(
    {
      id,
      modules: outline.modules.length,
      criteria: outline.modules.reduce(
        (sum, m) => sum + m.topics.reduce((total, topic) => total + topic.criteria.length, 0) + m.looseCriteria.length,
        0,
      ),
      studyUnits: outline.studyUnits.length,
      unplacedModules: outline.unplacedModules.length,
      teachingMaterial: documents.filter((document) => TEACHING_KINDS.has(document.kind as DocumentKind)).length,
      capture: capturable.length ? { total: capturable.length, captured: capturable.filter((one) => one.captured).length } : null,
      verification,
      delivery,
    },
    t,
    day,
  );
}
