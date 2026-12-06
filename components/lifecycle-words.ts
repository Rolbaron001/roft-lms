import type { MessageKey } from "@/lib/i18n/en";
import type { Milestone } from "@/lib/cohort-lifecycle";
import { addLearnersHref, addSessionHref, calendarHref, leisaHref, paymentHref } from "./where-to-fix";

type T = (key: MessageKey, values?: Record<string, string | number>) => string;

/** A cohort's stage in words (job sheet D99). */
export const stageWords = (t: T, stage: string) => t(`life.stage.${stage}` as MessageKey);

/** A learner's flag in words. */
export const flagWords = (t: T, flag: string) => t(`life.flag.${flag}` as MessageKey);

/** The one next thing for a cohort, in words. */
export function milestoneWords(t: T, next: Milestone, day: (iso: string) => string) {
  if (next.key === "eisa") return t("life.next.eisa", { days: next.days, date: day(next.date) });
  return t(`life.next.${next.key}` as MessageKey);
}

/** Where the next thing is done. */
export function milestoneHref(cohortId: string, next: Milestone) {
  switch (next.key) {
    case "payment":
      return `/payments?cohort=${cohortId}`;
    case "learners":
    case "qcto":
      return `/cohorts/${cohortId}/learners`;
    case "plan":
      return `/cohorts/${cohortId}/plan`;
    case "sessions":
      return `/cohorts/${cohortId}/sessions`;
    case "activate":
    case "induction":
      return `/cohorts/${cohortId}/induction`;
    case "eisaDates":
    case "register":
    case "mock":
    case "outcomes":
    case "eisa":
      return `/cohorts/${cohortId}/eisa`;
    case "archive":
      return `/cohorts/${cohortId}/archive`;
    default:
      return `/cohorts/${cohortId}`;
  }
}

/** Where each activation gate is put right. */
export function gateHref(cohortId: string, key: string) {
  // Straight to the form that closes the gap (D102), not to the page near it.
  return key === "payment"
    ? paymentHref(cohortId)
    : key === "plan"
      ? calendarHref(cohortId)
      : key === "sessions"
        ? addSessionHref(cohortId, "lecture")
        : key === "qcto"
          ? leisaHref(cohortId)
          : addLearnersHref(cohortId);
}
