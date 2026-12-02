import { eq } from "drizzle-orm";
import { withTenant } from "@/db/client";
import { learnerProfiles, users } from "@/db/schema";
import { recordAudit } from "./audit";
import { LEISA_COLUMNS } from "./statutory-notification";
import type { AuthenticatedSession } from "./session";

/**
 * A LEISA read in as a list of learners keeps everything it says (Heidi,
 * 1 December 2026, job sheet D72).
 *
 * The LEISA is the QCTO's prescribed template: 43 columns, submitted in two
 * stages per batch of learners. Its own instructions name them: the first
 * submission is columns A to AJ with the date stamp in AQ (enrolment); the
 * second is AK to AP with AQ again (readiness for the EISA). The QCTO's
 * monitors check what is recorded on the learner against it, so a provider
 * reading its LEISA into the platform must find every column on the learner
 * afterwards, not eight of them.
 *
 * Two things happen with each learner's row. The fields the platform already
 * keeps on the learner (home language, addresses, citizenship, province and
 * the rest, normally from the enrolment form) are filled from it where they
 * are empty; a value somebody has already confirmed is never overwritten. The
 * row itself is kept as received, all 43 columns, under its qualification, so
 * it can be shown and checked as the provider submitted it.
 */

export type LeisaColumn = (typeof LEISA_COLUMNS)[number];

/** Enrolment (first submission) and EISA readiness (second), as the template's instructions split them. */
export const LEISA_PHASE_2: readonly LeisaColumn[] = [
  "StatementofResultsStatus",
  "StatementofResultsIssueDate",
  "AssessmentCentreCode",
  "LearnerReadinessforEISATypeId",
  "FLC",
  "FLCStatementofresultnumber",
];
export const LEISA_PHASE_1: readonly LeisaColumn[] = LEISA_COLUMNS.filter(
  (column) => !LEISA_PHASE_2.includes(column) && column !== "DateStamp",
);

/** Headings normalised for comparison: case, spaces and punctuation ignored. */
const flat = (heading: string) => heading.toLowerCase().replace(/[^a-z0-9]/g, "");
const FLAT_COLUMNS = new Map(LEISA_COLUMNS.map((column) => [flat(column), column] as const));

/**
 * Which column of the sheet holds which LEISA column, if the sheet is a LEISA.
 * A sheet is taken as one when most of the template's headings are there; a
 * provider's own list that happens to say "LearnerFirstName" is not.
 */
export function leisaLayout(headings: string[]): Map<LeisaColumn, number> | null {
  const layout = new Map<LeisaColumn, number>();
  headings.forEach((heading, index) => {
    const column = FLAT_COLUMNS.get(flat(heading));
    if (column && !layout.has(column)) layout.set(column, index);
  });
  return layout.size >= 30 ? layout : null;
}

/** One learner's row, every LEISA column, empty where the sheet left it empty. */
export function leisaRow(layout: Map<LeisaColumn, number>, cells: string[]): Record<LeisaColumn, string> {
  return Object.fromEntries(
    LEISA_COLUMNS.map((column) => {
      const index = layout.get(column);
      return [column, index === undefined ? "" : String(cells[index] ?? "").trim()];
    }),
  ) as Record<LeisaColumn, string>;
}

/** The learner-record fields a LEISA column fills, where the record is empty. */
const PROFILE_FIELDS = {
  LearnerAlternateID: "alternateId",
  LearnerTitle: "title",
  LearnerMiddleName: "middleName",
  HomeLanguageCode: "homeLanguageCode",
  CitizenResidentStatusCode: "citizenResidentStatusCode",
  SocioeconomicStatusCode: "socioeconomicStatusCode",
  DisabilityRating: "disabilityRating",
  ImmigrantStatus: "immigrantStatus",
  LearnerHomeAddress1: "homeAddress1",
  LearnerHomeAddress2: "homeAddress2",
  LearnerHomeAddress3: "homeAddress3",
  LearnerHomeAddressPostalCode: "homeAddressPostalCode",
  LearnerPostalAddress1: "postalAddress1",
  LearnerPostalAddress2: "postalAddress2",
  LearnerPostalAddress3: "postalAddress3",
  LearnerPostalAddressPostCode: "postalAddressPostalCode",
  LearnerPhoneNumber: "phoneNumber",
  LearnerCellPhoneNumber: "cellPhoneNumber",
  LearnerFaxNumber: "faxNumber",
  ProvinceCode: "provinceCode",
  STATSSAAreaCode: "statssaAreaCode",
  FLC: "flc",
  FLCStatementofresultnumber: "flcStatementNumber",
} as const satisfies Partial<Record<LeisaColumn, keyof typeof learnerProfiles.$inferInsert>>;

/** The LEISA rows kept with a learner, for their page. */
export async function leisaRecordsFor(session: AuthenticatedSession, userId: string) {
  const [profile] = await withTenant(session.organisationId, (tx) =>
    tx.select({ records: learnerProfiles.leisaRecords }).from(learnerProfiles).where(eq(learnerProfiles.userId, userId)),
  );
  return Object.entries(profile?.records ?? {}).map(([qualification, record]) => ({ qualification, ...record }));
}

/** A LEISA date, written CCYYMMDD by the specification, or a date a spreadsheet turned into ISO. */
export function leisaDate(value: string): Date | null {
  const digits = value.replace(/[^0-9]/g, "");
  if (digits.length < 8) return null;
  const [year, month, day] = [digits.slice(0, 4), digits.slice(4, 6), digits.slice(6, 8)].map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date : null;
}

/**
 * Records one learner's LEISA row: fills their empty fields and keeps the row.
 * Returns the fields filled, so the import can say what it did.
 */
export async function recordLeisaRow(
  session: AuthenticatedSession,
  userId: string,
  row: Record<LeisaColumn, string>,
  filename: string,
): Promise<string[]> {
  return withTenant(session.organisationId, async (tx) => {
    const [person] = await tx
      .select({ dateOfBirth: users.dateOfBirth, consentGivenAt: users.consentGivenAt })
      .from(users)
      .where(eq(users.id, userId));
    if (!person) return [];

    const [profile] = await tx.select().from(learnerProfiles).where(eq(learnerProfiles.userId, userId));

    const filled: string[] = [];
    const profileUpdate: Partial<typeof learnerProfiles.$inferInsert> = {};
    type ProfileField = (typeof PROFILE_FIELDS)[keyof typeof PROFILE_FIELDS];
    for (const [column, field] of Object.entries(PROFILE_FIELDS) as [LeisaColumn, ProfileField][]) {
      const value = row[column];
      if (!value) continue;
      const current = profile ? (profile[field] as string | null) : null;
      if (current && current.trim()) continue;
      (profileUpdate as Record<string, string>)[field] = value;
      filled.push(column);
    }

    const qualification = row.QualificationId || "unknown";
    const records = { ...(profile?.leisaRecords ?? {}) };
    records[qualification] = { columns: row, filename, importedAt: new Date().toISOString() };
    profileUpdate.leisaRecords = records;
    profileUpdate.updatedAt = new Date();

    if (profile) {
      await tx.update(learnerProfiles).set(profileUpdate).where(eq(learnerProfiles.id, profile.id));
    } else {
      await tx.insert(learnerProfiles).values({ organisationId: session.organisationId, userId, ...profileUpdate });
    }

    // Two that live on the person: the date of birth, and the POPIA agreement
    // with its date (the return asks for both, and an agreement without a
    // date is not evidence of anything).
    const personUpdate: Partial<typeof users.$inferInsert> = {};
    const born = leisaDate(row.LearnerBirthDate);
    if (!person.dateOfBirth && born) {
      personUpdate.dateOfBirth = born;
      filled.push("LearnerBirthDate");
    }
    const agreed = /^(y|yes)$/i.test(row.POPIActAgree) ? leisaDate(row.POPIActDate) : null;
    if (!person.consentGivenAt && agreed) {
      personUpdate.consentGivenAt = agreed;
      filled.push("POPIActDate");
    }
    if (Object.keys(personUpdate).length > 0) {
      await tx.update(users).set(personUpdate).where(eq(users.id, userId));
    }

    await recordAudit(tx, {
      organisationId: session.organisationId,
      actorId: session.userId,
      action: "learner.leisa_recorded",
      entityType: "user",
      entityId: userId,
      after: { qualification, filename, filled },
    });

    return filled;
  });
}
