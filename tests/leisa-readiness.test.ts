/**
 * The LEISA's second submission, columns AK to AP (job sheet D114), against
 * the QCTO's *Learner Enrolments Guideline* (July 2022), pages 23 to 26.
 */
import { describe, expect, it } from "vitest";
import { readinessColumns, type ReadinessInput } from "@/lib/leisa-readiness";

const base: ReadinessInput = {
  statementIssuedOn: null,
  eisaDate: "2027-03-10",
  assessmentCentreCode: "AC-0042",
  preparation: null,
  rplOutcome: null,
  nqfLevel: 4,
  flc: "03",
  flcNumber: "NSC1234567",
  imported: { status: "", issueDate: "", centre: "", readiness: "" },
};

describe("LEISA columns AK to AP", () => {
  it("is enrolled, statement not yet issued and no date, until the statement exists", () => {
    const { columns, problems } = readinessColumns(base);
    expect(columns.StatementofResultsStatus).toBe("02");
    expect(columns.StatementofResultsIssueDate).toBe("");
    expect(columns.LearnerReadinessforEISATypeId).toBe("1");
    expect(problems).toEqual([]);
  });

  it("once issued: 01, the date as yyyymmdd, and training as the route", () => {
    const { columns } = readinessColumns({ ...base, statementIssuedOn: new Date("2027-01-20T09:00:00Z") });
    expect(columns.StatementofResultsStatus).toBe("01");
    expect(columns.StatementofResultsIssueDate).toBe("20270120");
    expect(columns.LearnerReadinessforEISATypeId).toBe("4");
    expect(columns.AssessmentCentreCode).toBe("AC-0042");
  });

  it("takes e-learning from the cohort and RPL from the learner's record", () => {
    const issued = { ...base, statementIssuedOn: new Date("2027-01-20T09:00:00Z") };
    expect(readinessColumns({ ...issued, preparation: "5" }).columns.LearnerReadinessforEISATypeId).toBe("5");
    expect(readinessColumns({ ...issued, rplOutcome: "granted" }).columns.LearnerReadinessforEISATypeId).toBe("2");
    // RPL determined by the assessment partner is code 6 (D128).
    expect(
      readinessColumns({ ...issued, rplOutcome: "granted", rplAssessedBy: "assessment_partner" }).columns.LearnerReadinessforEISATypeId,
    ).toBe("6");
    expect(readinessColumns({ ...issued, rplOutcome: "partial" }).columns.LearnerReadinessforEISATypeId).toBe("3");
    expect(readinessColumns({ ...issued, rplOutcome: "refused" }).columns.LearnerReadinessforEISATypeId).toBe("4");
  });

  it("asks for the assessment centre only once the statement is issued", () => {
    expect(readinessColumns({ ...base, assessmentCentreCode: null }).problems).toEqual([]);
    const issued = readinessColumns({ ...base, assessmentCentreCode: null, statementIssuedOn: new Date("2027-01-20T09:00:00Z") });
    expect(issued.problems.map((p) => p.field)).toEqual(["Assessment centre code"]);
  });

  it("refuses a statement dated after the EISA", () => {
    const late = readinessColumns({ ...base, statementIssuedOn: new Date("2027-04-01T09:00:00Z") });
    expect(late.problems.map((p) => p.field)).toContain("Statement of Results issue date");
  });

  it("uses an imported statement only where the platform has none", () => {
    const imported = { status: "1", issueDate: "20261130", centre: "AC-9", readiness: "6" };
    const { columns } = readinessColumns({ ...base, assessmentCentreCode: null, imported });
    expect(columns.StatementofResultsStatus).toBe("01");
    expect(columns.StatementofResultsIssueDate).toBe("20261130");
    expect(columns.AssessmentCentreCode).toBe("AC-9");
    expect(columns.LearnerReadinessforEISATypeId).toBe("6");
    // An import that says issued but gives no date is not taken as issued.
    expect(readinessColumns({ ...base, imported: { ...imported, issueDate: "" } }).columns.StatementofResultsStatus).toBe("02");
  });

  it("codes NQF 5 and above as not applicable, with no number", () => {
    const { columns, problems } = readinessColumns({ ...base, nqfLevel: 5, flc: null, flcNumber: null, statementIssuedOn: new Date("2027-01-20T09:00:00Z") });
    expect(columns.FLC).toBe("06");
    expect(columns.FLCStatementofresultnumber).toBe("");
    expect(problems).toEqual([]);
  });

  it("at NQF 3 and 4 asks for the FLC and the number it rests on, once the statement is issued", () => {
    const issued = { ...base, statementIssuedOn: new Date("2027-01-20T09:00:00Z") };
    expect(readinessColumns({ ...issued, flc: null }).problems.map((p) => p.field)).toEqual(["FLC"]);
    expect(readinessColumns({ ...issued, flcNumber: null }).problems.map((p) => p.field)).toEqual(["FLC statement number"]);
    expect(readinessColumns({ ...issued, flc: "9" }).problems.map((p) => p.field)).toEqual(["FLC"]);
    // Not yet issued: nothing reported, because AO is the second submission's.
    expect(readinessColumns({ ...base, flc: null }).problems).toEqual([]);
  });

  it("writes a one-digit FLC code with its zero, and RPL as RPLyyyymmdd", () => {
    const issued = { ...base, statementIssuedOn: new Date("2027-01-20T09:00:00Z") };
    expect(readinessColumns({ ...issued, flc: "3" }).columns.FLC).toBe("03");
    const rpl = readinessColumns({ ...issued, flc: "02", flcNumber: "rpl20260315" });
    expect(rpl.columns.FLCStatementofresultnumber).toBe("RPL20260315");
    expect(rpl.problems).toEqual([]);
    expect(readinessColumns({ ...issued, flc: "02", flcNumber: "15 March 2026" }).problems.map((p) => p.field)).toEqual(["FLC statement number"]);
  });

  it("needs no number for codes that are not evidence", () => {
    const issued = { ...base, statementIssuedOn: new Date("2027-01-20T09:00:00Z") };
    expect(readinessColumns({ ...issued, flc: "07", flcNumber: null }).problems).toEqual([]);
  });
});
