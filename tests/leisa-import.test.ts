/**
 * A LEISA read in as a list of learners keeps all 43 columns with each
 * learner (job sheet D72, Heidi, 1 December 2026), and the Create step uses
 * what was just read (D71). The headings are the QCTO template's own, in its
 * order; the learners are invented.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { withPlatformScope, withTenant } from "@/db/client";
import { learnerProfiles, organisations, users } from "@/db/schema";
import { commitRoster, proposeRoster } from "@/lib/roster-import";
import { LEISA_PHASE_1, LEISA_PHASE_2, leisaDate, leisaLayout, leisaRecordsFor, recordLeisaRow } from "@/lib/leisa-import";
import { LEISA_COLUMNS } from "@/lib/statutory-notification";
import { permissionsFor, type Role } from "@/lib/rbac";
import type { AuthenticatedSession } from "@/lib/session";

const row = (values: Partial<Record<(typeof LEISA_COLUMNS)[number], string>>) =>
  LEISA_COLUMNS.map((column) => values[column] ?? "").join(",");

const learner = (first: string, email: string) => ({
  SDPCode: "07-QCTO/SDP000000000000",
  QualificationId: "121150",
  AlternativeIdType: "533",
  EquityCode: "BA",
  NationalityCode: "SA",
  HomeLanguageCode: "Eng",
  GenderCode: "F",
  CitizenResidentStatusCode: "SA",
  SocioeconomicStatusCode: "01",
  DisabilityStatusCode: "N",
  ImmigrantStatus: "03",
  LearnerLastName: "Invented",
  LearnerFirstName: first,
  LearnerTitle: "Ms",
  LearnerBirthDate: "19950101",
  LearnerHomeAddress1: "1 Test Street",
  LearnerHomeAddressPostalCode: "0001",
  LearnerCellPhoneNumber: "0800000000",
  LearnerEmailAddress: email,
  ProvinceCode: "7",
  POPIActAgree: "Yes",
  POPIActDate: "20260128",
  ExpectedTrainingCompletionDate: "20270126",
  DateStamp: "20260227",
});

const csv = [
  LEISA_COLUMNS.join(","),
  row(learner("Amahle", "amahle@leisa.test")),
  row({ ...learner("Sipho", "sipho@leisa.test"), StatementofResultsStatus: "1", AssessmentCentreCode: "07-QCTO/AC000" }),
].join("\n");

let organisationId = "";
let userId = "";
const session = (): AuthenticatedSession => ({
  sessionId: "0",
  userId,
  organisationId,
  email: "admin@leisa.test",
  firstName: "Admin",
  lastName: "Test",
  roles: ["tenant_admin"] as Role[],
  permissions: permissionsFor({ roles: ["tenant_admin"] }),
  mustChangePassword: false,
  aiOn: false,
});

beforeAll(async () => {
  await withPlatformScope("LEISA import fixture: one provider", async (tx) => {
    const [org] = await tx
      .insert(organisations)
      .values({ slug: `leisa-${Date.now()}`, legalName: "LEISA test", displayName: "LEISA test", status: "active" })
      .returning({ id: organisations.id });
    organisationId = org.id;
    const [admin] = await tx
      .insert(users)
      .values({ organisationId, email: "admin@leisa.test", passwordHash: "not-used", firstName: "Admin", lastName: "Test", status: "active" })
      .returning({ id: users.id });
    userId = admin.id;
  });
});

afterAll(async () => {
  await withPlatformScope("LEISA import teardown", async (tx) => {
    await tx.delete(organisations).where(eq(organisations.id, organisationId));
  });
});

describe("recognising the LEISA", () => {
  it("knows the template by its headings, and not a list that merely shares a few", () => {
    expect(leisaLayout([...LEISA_COLUMNS])?.size).toBe(43);
    expect(leisaLayout(["LearnerFirstName", "LearnerLastName", "LearnerEmailAddress", "Cohort"])).toBeNull();
  });

  it("splits the columns as the template's instructions do: A to AJ, then AK to AP, with AQ in both", () => {
    expect(LEISA_PHASE_1[0]).toBe("SDPCode");
    expect(LEISA_PHASE_1.at(-1)).toBe("ExpectedTrainingCompletionDate");
    expect(LEISA_PHASE_1).toHaveLength(36);
    expect(LEISA_PHASE_2).toEqual([
      "StatementofResultsStatus",
      "StatementofResultsIssueDate",
      "AssessmentCentreCode",
      "LearnerReadinessforEISATypeId",
      "FLC",
      "FLCStatementofresultnumber",
    ]);
  });

  it("reads the specification's dates, and refuses an impossible one", () => {
    expect(leisaDate("19950101")?.toISOString().slice(0, 10)).toBe("1995-01-01");
    expect(leisaDate("1995-01-01")?.toISOString().slice(0, 10)).toBe("1995-01-01");
    expect(leisaDate("19950231")).toBeNull();
    expect(leisaDate("")).toBeNull();
  });
});

describe("reading a LEISA in as learners", () => {
  it("ignores nothing, creates the learners and keeps every column with each", async () => {
    const proposal = await proposeRoster(session(), { filename: "LEISA-test.csv", bytes: new TextEncoder().encode(csv) });
    expect(proposal.leisa).toBe(true);
    expect(proposal.detection.unmatched).toEqual([]);

    const report = await commitRoster(session(), proposal, { roles: ["learner"] });
    expect(report.created).toBe(2);
    expect(report.leisaRecorded).toBe(2);

    const [sipho] = await withTenant(organisationId, (tx) => tx.select().from(users).where(eq(users.email, "sipho@leisa.test")));
    const records = await leisaRecordsFor(session(), sipho.id);
    expect(records).toHaveLength(1);
    expect(records[0].qualification).toBe("121150");
    expect(Object.keys(records[0].columns)).toHaveLength(43);
    expect(records[0].columns.AssessmentCentreCode).toBe("07-QCTO/AC000");

    // The learner's own record filled from it: profile, birth date, POPIA.
    const [profile] = await withTenant(organisationId, (tx) => tx.select().from(learnerProfiles).where(eq(learnerProfiles.userId, sipho.id)));
    expect(profile.homeLanguageCode).toBe("Eng");
    expect(profile.provinceCode).toBe("7");
    expect(profile.cellPhoneNumber).toBe("0800000000");
    expect(sipho.dateOfBirth?.toISOString().slice(0, 10)).toBe("1995-01-01");
    expect(sipho.consentGivenAt?.toISOString().slice(0, 10)).toBe("2026-01-28");
  });

  it("never overwrites what the learner's record already holds, and keeps the newer row", async () => {
    const [amahle] = await withTenant(organisationId, (tx) => tx.select().from(users).where(eq(users.email, "amahle@leisa.test")));
    await withTenant(organisationId, (tx) =>
      tx.update(learnerProfiles).set({ homeLanguageCode: "Zul" }).where(eq(learnerProfiles.userId, amahle.id)),
    );

    const columns = Object.fromEntries(LEISA_COLUMNS.map((column) => [column, ""])) as Record<(typeof LEISA_COLUMNS)[number], string>;
    Object.assign(columns, learner("Amahle", "amahle@leisa.test"), { HomeLanguageCode: "Eng", StatementofResultsStatus: "1" });
    const filled = await recordLeisaRow(session(), amahle.id, columns, "LEISA-second.csv");
    expect(filled).not.toContain("HomeLanguageCode");

    const [profile] = await withTenant(organisationId, (tx) => tx.select().from(learnerProfiles).where(eq(learnerProfiles.userId, amahle.id)));
    expect(profile.homeLanguageCode).toBe("Zul");
    const records = await leisaRecordsFor(session(), amahle.id);
    expect(records[0].filename).toBe("LEISA-second.csv");
    expect(records[0].columns.StatementofResultsStatus).toBe("1");
  });
});
