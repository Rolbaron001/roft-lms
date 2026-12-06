/**
 * Where each missing thing is put right (Roland, 6 December 2026, job sheet
 * D102 and D103: "If something is missing the user must be directed to how and
 * where to fill it ... Do it everywhere"). One place for the addresses, so a
 * message that names a gap can always carry the link to close it, and the
 * link lands on the form rather than near it.
 *
 * Imports nothing, so a component in the browser can use it.
 */

/** The class-session form, opened on the given kind. */
export const addSessionHref = (cohortId: string, kind: string) => `/cohorts/${cohortId}/sessions?kind=${kind}#add-session`;

/** Adding learners to a cohort. */
export const addLearnersHref = (cohortId: string) => `/cohorts/${cohortId}/learners#add-learners`;

/** The cohort's LEISA: what each learner's record still lacks, and the submission. */
export const leisaHref = (cohortId: string) => `/cohorts/${cohortId}/learners#leisa`;

/** Drafting the QCTO submission for the learners due. */
export const submitLeisaHref = () => `/statutory/notify#draft`;

/** The places booked on a cohort. */
export const placesHref = (cohortId: string) => `/cohorts/${cohortId}/learners#places`;

/** The payment for a cohort. */
export const paymentHref = (cohortId: string) => `/payments?cohort=${cohortId}`;

/** The cohort's calendar. */
export const calendarHref = (cohortId: string) => `/cohorts/${cohortId}/plan`;

/** The cohort's facilitator, chosen on its overview. */
export const facilitatorHref = (cohortId: string) => `/cohorts/${cohortId}#facilitator`;

/** Filing a document in the cohort file. */
export const cohortFileHref = (cohortId: string) => `/cohorts/${cohortId}/file`;

/** The EISA dates and entries. */
export const eisaHref = (cohortId: string, anchor = "") => `/cohorts/${cohortId}/eisa${anchor ? `#${anchor}` : ""}`;
