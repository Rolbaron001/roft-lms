/**
 * The key monitoring areas the QCTO's monitor rates, in the instrument's
 * order (Monitoring of Curriculum Implementation, job sheet D122), and its
 * four-point scale. Imports nothing, so the form in the browser can use it.
 */
export const MONITORING_AREAS = [
  "implementation",
  "people",
  "assessment",
  "progress",
  "responsiveness",
  "elearning",
] as const;
export type MonitoringArea = (typeof MONITORING_AREAS)[number];

/** 1 poor, 2 fair, 3 good, 4 very good. */
export const MONITORING_RATINGS = [1, 2, 3, 4] as const;
