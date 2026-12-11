import { and, eq, inArray } from "drizzle-orm";
import { withTenant } from "@/db/client";
import {
  cohortMembers,
  cohorts,
  enrolments,
  organisations,
  qualifications,
  statutoryNotificationLearners,
  statutoryNotifications,
  users,
} from "@/db/schema";
import { assertSessionCan, type AuthenticatedSession } from "./session";
import { buildLeisa, leisaYmd, type LeisaRow, type LeisaWorkbook } from "./statutory-notification";
import { writeXlsx } from "./xlsx-write";

/**
 * The QCTO's Skills Programme Enrolment Form (job sheet D125, 9 December
 * 2026): the workbook a skills programme's learners go to the QCTO in, which
 * is not the LEISA. Three sheets, in the template's own names: the
 * instructions with the Head of Institution's confirmation, the
 * Implementation Plan (one line for the batch) and the Learner Data &
 * Achievement sheet (one row per learner, forty columns).
 *
 * It goes twice. Stage 1, columns A to AK, within five days of the start of
 * training, to SPLearnerEnrolments@qcto.org.za. Stage 2 adds the FISA results
 * (AL to AN) within 21 working days of the FISA, to Assessments@qcto.org.za.
 *
 * The learner columns are the LEISA's under the skills programme's names, so
 * every check the LEISA makes holds here too (lib/statutory-notification.ts).
 */

export const SP_SHEETS = {
  instructions: "1 - Instructions",
  plan: "2 - Implementation Plan",
  learners: "3 - Learner Data & Achievement",
} as const;

export const SP_PLAN_COLUMNS = [
  "Name of SDP",
  "Full Address",
  "Contact Person Name",
  "Contact Person Telephone Number",
  "Contact Person Email Address",
  "Name of Skills Programme",
  "Skills Programme ID",
  "No of learners in cohort",
  "No. of learners enrolled for Training",
  "No. of leaners enrolled via RPL",
  "Start date of Training",
  "Expected End Date of Training",
  "Expected Date of FISA",
] as const;

/**
 * The learner sheet's forty columns in the template's order and spelling,
 * each with the LEISA column it is taken from, or null where the skills
 * programme asks for something the LEISA does not.
 */
export const SP_LEARNER_COLUMNS: readonly (readonly [string, keyof LeisaRow | null])[] = [
  ["SDP Accreditation Number", "SDPCode"],
  ["National ID", "NationalId"],
  ["LearnerAlternateID", "LearnerAlternateID"],
  ["AlternateIDType", "AlternativeIdType"],
  ["LearnerLastName", "LearnerLastName"],
  ["LearnerFirstName", "LearnerFirstName"],
  ["LearnerMiddleName", "LearnerMiddleName"],
  ["LearnerTitle", "LearnerTitle"],
  ["LearnerBirthDate", "LearnerBirthDate"],
  ["EquityCode", "EquityCode"],
  ["NationalityCode", "NationalityCode"],
  ["HomeLanguageCode", "HomeLanguageCode"],
  ["GenderCode", "GenderCode"],
  ["CitizenStatusCode", "CitizenResidentStatusCode"],
  ["SocioeconomicCode", "SocioeconomicStatusCode"],
  ["DisabilityCode", "DisabilityStatusCode"],
  ["DisabilityRating", "DisabilityRating"],
  ["ImmigrantStatus", "ImmigrantStatus"],
  ["HomeAddress1", "LearnerHomeAddress1"],
  ["HomeAddress2", "LearnerHomeAddress2"],
  ["HomeAddress3", "LearnerHomeAddress3"],
  ["PostalAddress1", "LearnerPostalAddress1"],
  ["PostalAddress2", "LearnerPostalAddress2"],
  ["PostalAddress3", "LearnerPostalAddress3"],
  // The template names its two codes differently from the LEISA. South Africa
  // gives a street code to a physical address and a box code to a postal
  // one, so "PhysicalCode" is the home address's code and "PostalCode" the
  // postal address's. Settled 11 December 2026: the QCTO's form as it is.
  ["LearnerHomeAddressPostalCode", "LearnerPostalAddressPostCode"],
  ["LearnerHomeAddressPhysicalCode", "LearnerHomeAddressPostalCode"],
  ["LearnerPhoneNumber", "LearnerPhoneNumber"],
  ["LearnerCellPhoneNumber", "LearnerCellPhoneNumber"],
  ["LearnerFaxNumber", "LearnerFaxNumber"],
  ["LearnerEmailAddress", "LearnerEmailAddress"],
  ["ProvinceCode", "ProvinceCode"],
  ["STATSSAAreaCode", "STATSSAAreaCode"],
  ["POPIActAgree", "POPIActAgree"],
  ["POPIActDate", "POPIActDate"],
  ["SkillsProgramme ID", "QualificationId"],
  // The LEISA's socio-economic code is the learner's employment status.
  ["EmploymentStatus", "SocioeconomicStatusCode"],
  ["LearnerEnrolledDate", null],
  ["DATE OF FISA", null],
  ["FINAL FISA RESULT", null],
  ["Date Submitted to QCTO", null],
] as const;

export type SkillsProgrammeStage = 1 | 2;

export type SkillsProgrammeWorkbook = {
  stage: SkillsProgrammeStage;
  providerName: string;
  plan: Record<(typeof SP_PLAN_COLUMNS)[number], string>;
  rows: string[][];
  problems: LeisaWorkbook["problems"];
};

const ymd = (value: Date | string | null | undefined) =>
  value ? leisaYmd(typeof value === "string" ? new Date(`${value}T00:00:00Z`) : value) : "";

/** The QCTO's words for a FISA outcome. */
export function fisaResult(outcome: string | null): string {
  if (outcome === "competent") return "Competent";
  if (outcome === "not_yet_competent") return "Not Yet Competent";
  return "";
}

/**
 * The workbook for one submission. Stage 2 fills the FISA columns from each
 * learner's final outcome on the cohort and dates the submission today.
 */
export async function buildSkillsProgrammeWorkbook(
  session: AuthenticatedSession,
  notificationId: string,
  stage: SkillsProgrammeStage,
  today = new Date(),
): Promise<SkillsProgrammeWorkbook> {
  assertSessionCan(session, "report:statutory");
  const leisa = await buildLeisa(session, notificationId);
  const problems = [...leisa.problems];

  const facts = await withTenant(session.organisationId, async (tx) => {
    const [notification] = await tx
      .select({ cohortId: statutoryNotifications.cohortId, inductionOn: statutoryNotifications.inductionOn })
      .from(statutoryNotifications)
      .where(eq(statutoryNotifications.id, notificationId));
    const [provider] = await tx
      .select({ name: organisations.legalName, address: organisations.physicalAddress, telephone: organisations.telephone })
      .from(organisations)
      .where(eq(organisations.id, session.organisationId));
    const [contact] = await tx
      .select({ firstName: users.firstName, lastName: users.lastName, email: users.email })
      .from(users)
      .where(eq(users.id, session.userId));
    const [cohort] = notification?.cohortId
      ? await tx
          .select({
            id: cohorts.id,
            qualificationId: cohorts.qualificationId,
            startDate: cohorts.startDate,
            endDate: cohorts.endDate,
            eisaDate: cohorts.eisaDate,
          })
          .from(cohorts)
          .where(eq(cohorts.id, notification.cohortId))
      : [];
    const members = cohort
      ? await tx
          .select({ userId: cohortMembers.userId, outcome: cohortMembers.finalOutcome, outcomeOn: cohortMembers.finalOutcomeOn, leftAt: cohortMembers.leftAt })
          .from(cohortMembers)
          .where(eq(cohortMembers.cohortId, cohort.id))
      : [];
    const [programme] = cohort?.qualificationId
      ? await tx
          .select({ title: qualifications.title, saqaId: qualifications.saqaId })
          .from(qualifications)
          .where(eq(qualifications.id, cohort.qualificationId))
      : [];
    const emails = leisa.rows.map((row) => row.LearnerEmailAddress);
    const learners = emails.length ? await tx.select({ id: users.id, email: users.email }).from(users).where(inArray(users.email, emails)) : [];
    const ids = learners.map((one) => one.id);
    const enrolled = ids.length
      ? await tx
          .select({ userId: enrolments.userId, route: enrolments.route, createdAt: enrolments.createdAt })
          .from(enrolments)
          .where(
            cohort?.qualificationId
              ? and(inArray(enrolments.userId, ids), eq(enrolments.qualificationId, cohort.qualificationId))
              : inArray(enrolments.userId, ids),
          )
      : [];
    return { notification, provider, contact, cohort, members, programme, learners, enrolled };
  });

  const address = facts.provider?.address;
  const fullAddress = address ? [address.line1, address.line2, address.city, address.province, address.postalCode].filter(Boolean).join(", ") : "";
  const need = (value: string, field: string, why: string) => {
    if (!value.trim()) problems.push({ learner: "Implementation Plan", field, why });
    return value;
  };
  const current = facts.members.filter((member) => !member.leftAt);
  const rpl = facts.enrolled.filter((row) => row.route === "rpl").length;
  const contactName = facts.contact ? `${facts.contact.firstName} ${facts.contact.lastName}` : "";

  const plan = {
    "Name of SDP": facts.provider?.name ?? "",
    "Full Address": need(fullAddress, "Full Address", "The provider's physical address, from the provider's settings."),
    "Contact Person Name": contactName,
    "Contact Person Telephone Number": need(facts.provider?.telephone ?? "", "Contact telephone", "The provider's telephone number, under Settings, Provider details."),
    "Contact Person Email Address": facts.contact?.email ?? "",
    "Name of Skills Programme": need(facts.programme?.title ?? "", "Name of Skills Programme", "The cohort's skills programme."),
    "Skills Programme ID": need(facts.programme?.saqaId ?? "", "Skills Programme ID", "The skills programme's identifier, on its page."),
    "No of learners in cohort": String(current.length || leisa.rows.length),
    "No. of learners enrolled for Training": String(Math.max(0, (current.length || leisa.rows.length) - rpl)),
    "No. of leaners enrolled via RPL": String(rpl),
    "Start date of Training": need(ymd(facts.cohort?.startDate ?? facts.notification?.inductionOn), "Start date of Training", "The cohort's start date."),
    "Expected End Date of Training": need(ymd(facts.cohort?.endDate), "Expected End Date of Training", "The cohort's expected end, under Start and expected end on its plan."),
    "Expected Date of FISA": need(ymd(facts.cohort?.eisaDate), "Expected Date of FISA", "The cohort's final assessment date, on its EISA page."),
  } satisfies SkillsProgrammeWorkbook["plan"];

  const submitted = ymd(today);
  const rows = leisa.rows.map((row) => {
    const who = `${row.LearnerFirstName} ${row.LearnerLastName}`;
    const id = facts.learners.find((one) => one.email === row.LearnerEmailAddress)?.id;
    const enrolment = facts.enrolled.find((one) => one.userId === id);
    const member = facts.members.find((one) => one.userId === id);
    return SP_LEARNER_COLUMNS.map(([column, from]) => {
      if (from) return row[from] ?? "";
      if (column === "LearnerEnrolledDate") {
        if (!enrolment) problems.push({ learner: who, field: column, why: "No enrolment on the skills programme." });
        return ymd(enrolment?.createdAt);
      }
      if (stage === 1) return "";
      if (column === "DATE OF FISA" || column === "FINAL FISA RESULT") {
        if (!member?.outcome) {
          if (column === "FINAL FISA RESULT") problems.push({ learner: who, field: "FISA result", why: "No final result is recorded on the cohort's EISA page." });
          return "";
        }
        return column === "DATE OF FISA" ? ymd(member.outcomeOn) : fisaResult(member.outcome);
      }
      return submitted;
    });
  });

  return { stage, providerName: leisa.providerName, plan, rows, problems };
}

/**
 * Whether a submission's learners are all on skills programmes, which is when
 * it goes in this form rather than the LEISA. The page names the address by
 * the same rule (lib/qcto-recipients.ts); a mixed submission is split there.
 */
export async function isSkillsProgrammeSubmission(session: AuthenticatedSession, notificationId: string): Promise<boolean> {
  assertSessionCan(session, "report:statutory");
  const kinds = await withTenant(session.organisationId, (tx) =>
    tx
      .selectDistinct({ kind: qualifications.kind })
      .from(statutoryNotificationLearners)
      .innerJoin(enrolments, eq(enrolments.userId, statutoryNotificationLearners.userId))
      .innerJoin(qualifications, eq(qualifications.id, enrolments.qualificationId))
      .where(eq(statutoryNotificationLearners.notificationId, notificationId)),
  );
  return kinds.length > 0 && kinds.every((row) => row.kind === "skills_programme");
}

/** The QCTO's folder name for the file: `YYYYMMDD Name of SDP Stage 1`. */
export function skillsProgrammeFilename(providerName: string, stage: SkillsProgrammeStage, on = new Date()): string {
  const name = providerName.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim();
  return `${leisaYmd(on)} ${name} Stage ${stage}.xlsx`;
}

/** The workbook, every cell held as text as the LEISA's is. */
export async function skillsProgrammeXlsx(workbook: SkillsProgrammeWorkbook): Promise<Uint8Array> {
  const headOfInstitution = (title: string) => [
    [title],
    ["Name of Head of Institution:"],
    ["Date Checked:"],
    ["All required attachments included: (Y/N)"],
    [],
  ];
  return writeXlsx([
    {
      name: SP_SHEETS.instructions,
      asText: true,
      rows: [
        ["QCTO Skills Programme Enrolment Form"],
        [`Stage ${workbook.stage} of 2.`],
        [
          workbook.stage === 1
            ? "Stage 1: send within five days of the start of training to SPLearnerEnrolments@qcto.org.za, with sheets 2 and 3 (columns A to AK)."
            : "Stage 2: send within 21 working days of the FISA to Assessments@qcto.org.za, with the FISA results (columns AL to AN).",
        ],
        ["The Head of Institution checks each submission and completes the block below before it is sent."],
        [],
        ...headOfInstitution("SUBMISSION 1: (within 5 days of starting)"),
        ...headOfInstitution("SUBMISSION 2: (within 21 days of final assessment)"),
      ],
      widths: [70],
    },
    {
      name: SP_SHEETS.plan,
      asText: true,
      rows: [[...SP_PLAN_COLUMNS], SP_PLAN_COLUMNS.map((column) => workbook.plan[column])],
      widths: SP_PLAN_COLUMNS.map((column) => Math.max(14, Math.min(column.length + 2, 34))),
    },
    {
      name: SP_SHEETS.learners,
      asText: true,
      rows: [SP_LEARNER_COLUMNS.map(([column]) => column), ...workbook.rows],
      widths: SP_LEARNER_COLUMNS.map(([column]) => Math.max(12, Math.min(column.length + 2, 34))),
    },
  ]);
}
