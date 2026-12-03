import type { Translate } from "./i18n";
import type { RiskReason } from "./risk";

/**
 * Why a learner is at risk, in a line (D93). `detail` is the step for a
 * missed or late step, the comma-separated dates for absence, and the
 * documents for missing enrolment documents.
 */
export function riskWhy(t: Translate, row: { reason: RiskReason; detail: string }, short: (date: string) => string): string {
  switch (row.reason) {
    case "closed":
      return t("dash.why.closed", { step: row.detail });
    case "overdue":
      return t("dash.why.overdue", { step: row.detail });
    case "documents":
      return t("dash.why.documents", { documents: row.detail });
    case "absent":
      return t("dash.why.absent", { dates: row.detail.split(",").map(short).join(", ") });
  }
}
