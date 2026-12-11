/**
 * The LEISA's second submission, columns AK to AP: readiness for the EISA
 * (job sheet D114, meeting of 8 December 2026).
 *
 * Until now these columns came only from a LEISA file somebody had imported,
 * although the platform issues the Statement of Results and holds the RPL
 * record. Each rule below is the QCTO's, from the *Learner Enrolments
 * Guideline* (July 2022), pages 23 to 26:
 *
 * - AK, Statement of Results status: `01` issued, `02` not yet issued.
 * - AL, issue date: `yyyymmdd`, given when AK is `01` and blank when `02`;
 *   never later than the EISA date.
 * - AM, assessment centre code: the accreditation number of the centre where
 *   the learner sits the EISA. Required "at the point when QCTO uploads the
 *   SOR information", so a gap is reported only once the statement is issued.
 * - AN, readiness type: `1` enrolled, `2` RPL determined by the provider,
 *   `3` mixed mode, `4` training and assessment, `5` e-learning, `6` RPL
 *   determined by the assessment partner. "If the learner is in enrolled
 *   status (01) the SOR status will reflect code (02) ... If any other code
 *   is used ... the SOR issue status should reflect (01)." So the type follows
 *   the statement: `1` until it is issued, then the route.
 * - AO, FLC: one of eight codes, and the field "must contain data".
 * - AP, FLC statement number: the NSC, NCV or N3 certificate number, the FLC
 *   statement number, or `RPLyyyymmdd` where the FLC was recognised by RPL.
 *
 * Which learners need the FLC is from the QCTO's *FLC Framework*: compulsory
 * for occupational certificates at NQF 3 and 4, at level 2 only where the
 * qualification asks for it, and code `06` for NQF 5 and above. This module
 * imports nothing, so a form can use the lists below.
 */

export const FLC_CODES = ["01", "02", "03", "04", "05", "06", "07", "08"] as const;
export type FlcCode = (typeof FLC_CODES)[number];

/** The QCTO's own wording for each FLC code, as the guideline lists them. */
export const FLC_LABELS: Record<FlcCode, string> = {
  "01": "FLC certificate (competent)",
  "02": "RPL",
  "03": "Grade 12 or NCV Level 4 with Mathematics or Mathematical Literacy and English",
  "04": "Not yet competent",
  "05": "FLC not completed yet",
  "06": "Not applicable (qualification on NQF 5 and above)",
  "07": "Enrolled for FLC",
  "08": "N3 Mathematics and Business Language",
};

/** Codes that are evidence of something, and so need its number in column AP. */
const NEEDS_NUMBER: readonly FlcCode[] = ["01", "02", "03", "08"];

export const EISA_PREPARATION = ["4", "5"] as const;
export type EisaPreparation = (typeof EISA_PREPARATION)[number];

export type ReadinessInput = {
  /** The whole-qualification Statement of Results, if issued and not revoked. */
  statementIssuedOn: Date | null;
  /** The cohort's EISA date, `yyyy-mm-dd`, if known. */
  eisaDate: string | null;
  assessmentCentreCode: string | null;
  /** The cohort's preparation: "4" or "5"; null is "4". */
  preparation: string | null;
  /** The learner's RPL outcome on this qualification, if any. */
  rplOutcome: "granted" | "partial" | "refused" | "withdrawn" | null;
  /** Who determined that RPL: the provider (code 2) or the assessment partner (code 6). */
  rplAssessedBy?: string | null;
  nqfLevel: number | null;
  flc: string | null;
  flcNumber: string | null;
  /**
   * What an imported LEISA said, for a learner whose statement was issued
   * before the platform held it. Used only where the platform has nothing.
   */
  imported: {
    status: string;
    issueDate: string;
    centre: string;
    readiness: string;
  };
};

export type ReadinessColumns = {
  StatementofResultsStatus: string;
  StatementofResultsIssueDate: string;
  AssessmentCentreCode: string;
  LearnerReadinessforEISATypeId: string;
  FLC: string;
  FLCStatementofresultnumber: string;
};

export type ReadinessProblem = { field: string; why: string };

function ymd(date: Date): string {
  return date.toISOString().slice(0, 10).replace(/-/g, "");
}

/** `01` stays `01`; `1` becomes `01`. Anything else is returned as given. */
function twoDigit(value: string): string {
  return /^\d$/.test(value) ? `0${value}` : value;
}

/** The six columns for one learner, and what the QCTO would reject. */
export function readinessColumns(input: ReadinessInput): { columns: ReadinessColumns; problems: ReadinessProblem[] } {
  const problems: ReadinessProblem[] = [];

  // AK and AL. The platform's statement first; an imported one only where
  // the platform has none, and only if it says issued with a date.
  const importedIssued = twoDigit(input.imported.status.trim()) === "01" && /^\d{8}$/.test(input.imported.issueDate.replace(/\D/g, ""));
  const issuedOn = input.statementIssuedOn ? ymd(input.statementIssuedOn) : importedIssued ? input.imported.issueDate.replace(/\D/g, "") : null;
  const status = issuedOn ? "01" : "02";

  if (issuedOn && input.eisaDate && issuedOn > input.eisaDate.replace(/-/g, "")) {
    problems.push({
      field: "Statement of Results issue date",
      why: "The QCTO does not accept a statement issued after the EISA date. Check the cohort's EISA date.",
    });
  }

  // AM. Required once the statement is issued.
  const centre = input.assessmentCentreCode?.trim() || input.imported.centre.trim();
  if (issuedOn && !centre) {
    problems.push({
      field: "Assessment centre code",
      why: "Required once the Statement of Results is issued: the accreditation number of the centre where the learner sits the EISA. Set it on the cohort's EISA page.",
    });
  }

  // AN. Follows the statement: enrolled until it is issued, then the route.
  let readiness = "1";
  if (issuedOn) {
    if (input.rplOutcome === "granted") readiness = input.rplAssessedBy === "assessment_partner" ? "6" : "2";
    else if (input.rplOutcome === "partial") readiness = "3";
    else if (input.preparation === "5") readiness = "5";
    else if (!input.statementIssuedOn && /^[1-6]$/.test(input.imported.readiness.trim())) readiness = input.imported.readiness.trim();
    else readiness = "4";
  }

  // AO and AP. Part of the second submission, so a gap is reported once the
  // statement is issued, not while the learner is still being enrolled.
  const flcProblems: ReadinessProblem[] = [];
  const level = input.nqfLevel;
  let flc = input.flc?.trim() ? twoDigit(input.flc.trim()) : "";
  const number = input.flcNumber?.trim() ?? "";
  if (level !== null && level >= 5) {
    flc = "06";
  } else if (!flc) {
    flcProblems.push({
      field: "FLC",
      why:
        level === 2
          ? "The QCTO requires a value. At NQF 2 the FLC applies only where the qualification asks for it; ask the learner on the enrolment form."
          : "The QCTO requires a value; the FLC is compulsory at NQF 3 and 4. Ask the learner on the enrolment form.",
    });
  } else if (!(FLC_CODES as readonly string[]).includes(flc)) {
    flcProblems.push({ field: "FLC", why: `"${flc}" is not one of the QCTO's eight FLC codes. Correct it on the learner's enrolment form.` });
  } else if (NEEDS_NUMBER.includes(flc as FlcCode)) {
    if (!number) {
      flcProblems.push({
        field: "FLC statement number",
        why:
          flc === "02"
            ? "Recognised by RPL: the QCTO wants RPL and the date of the RPL assessment, as RPLyyyymmdd."
            : "The certificate or statement number the FLC code rests on. Ask the learner on the enrolment form.",
      });
    } else if (flc === "02" && !/^RPL\d{8}$/i.test(number)) {
      flcProblems.push({ field: "FLC statement number", why: "Recognised by RPL: write it as RPL and the date of the RPL assessment, RPLyyyymmdd." });
    }
  }
  if (issuedOn) problems.push(...flcProblems);

  return {
    columns: {
      StatementofResultsStatus: status,
      StatementofResultsIssueDate: issuedOn ?? "",
      AssessmentCentreCode: centre,
      LearnerReadinessforEISATypeId: readiness,
      FLC: flc,
      FLCStatementofresultnumber: flc === "06" ? "" : flc === "02" ? number.toUpperCase() : number,
    },
    problems,
  };
}
