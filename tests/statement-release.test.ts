/**
 * A quality check and a signature before a Statement of Results is released
 * (job sheet D108), and each staff member's own signature (D109).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { withPlatformScope } from "@/db/client";
import { organisations, qualifications, statementsOfResults, userRoles, users } from "@/db/schema";
import {
  getStatementOfResults,
  listStatementsFor,
  releaseDifferences,
  releaseStatementOfResults,
  statementSignature,
  statementsAwaitingRelease,
  verifyStatement,
} from "@/lib/statement-of-results";
import { mySignature, saveSignature, signatureImageType } from "@/lib/signatures";
import { generateVerificationReference } from "@/lib/certificates";
import { permissionsFor, type Role } from "@/lib/rbac";
import type { AuthenticatedSession } from "@/lib/session";

// The smallest valid PNG: one transparent pixel.
const PNG = Uint8Array.from(
  Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64"),
);

let organisationId: string;
let admin: AuthenticatedSession;
let learner: AuthenticatedSession;
let statementId: string;
const REFERENCE = generateVerificationReference();

function sessionFor(userId: string, roles: Role[], email: string): AuthenticatedSession {
  return {
    sessionId: "00000000-0000-0000-0000-000000000000",
    userId,
    organisationId,
    email,
    firstName: "Test",
    lastName: "Person",
    roles,
    permissions: permissionsFor({ roles }),
    mustChangePassword: false,
    aiOn: false,
  };
}

beforeAll(async () => {
  const slug = `release-${Date.now()}`;
  const made = await withPlatformScope("statement release fixture", async (tx) => {
    const [organisation] = await tx
      .insert(organisations)
      .values({ slug, legalName: `${slug} Ltd`, displayName: "Release Test Provider", status: "active" })
      .returning({ id: organisations.id });
    const org = organisation.id;
    const [staff] = await tx
      .insert(users)
      .values({ organisationId: org, email: `admin@${slug}.test`, firstName: "Heidi", lastName: "Signer", status: "active" })
      .returning({ id: users.id });
    await tx.insert(userRoles).values({ organisationId: org, userId: staff.id, role: "tenant_admin" });
    const [person] = await tx
      .insert(users)
      .values({ organisationId: org, email: `learner@${slug}.test`, firstName: "Lerato", lastName: "Learner", nationalId: "9001015009087", status: "active" })
      .returning({ id: users.id });
    await tx.insert(userRoles).values({ organisationId: org, userId: person.id, role: "learner" });
    const [qualification] = await tx
      .insert(qualifications)
      .values({ organisationId: org, title: "Test Qualification", saqaId: "999999", nqfLevel: 2 })
      .returning({ id: qualifications.id });
    const [statement] = await tx
      .insert(statementsOfResults)
      .values({
        organisationId: org,
        userId: person.id,
        qualificationId: qualification.id,
        verificationReference: REFERENCE,
        pendingRelease: true,
        statement: {
          learner: { firstName: "Lerato", lastName: "Learner", nationalId: "9001015009087" },
          qualification: { title: "Test Qualification", saqaId: "999999", curriculumCode: null, nqfLevel: 2, totalCredits: null, assessmentQualityPartner: null },
          provider: { legalName: `${slug} Ltd`, accreditationNumber: null },
          modules: [],
        } as never,
      })
      .returning({ id: statementsOfResults.id });
    return { org, staff: staff.id, learner: person.id, statement: statement.id };
  });
  organisationId = made.org;
  statementId = made.statement;
  admin = sessionFor(made.staff, ["tenant_admin"], "admin@release.test");
  learner = sessionFor(made.learner, ["learner"], "learner@release.test");
});

afterAll(async () => {
  await withPlatformScope("statement release teardown", (tx) => tx.delete(organisations).where(eq(organisations.id, organisationId)));
});

describe("comparing the statement with the record", () => {
  const lerato = { firstName: "Lerato", lastName: "Learner", nationalId: "9001015009087" };

  it("ignores case and spacing", () => {
    expect(releaseDifferences(lerato, { firstName: " lerato", lastName: "LEARNER ", nationalId: "9001015009087" })).toEqual([]);
  });

  it("names a different ID number, a different name and a missing ID number", () => {
    expect(releaseDifferences(lerato, { ...lerato, nationalId: "9001015009088" })[0]).toMatch(/ID number 9001015009087 on the statement, 9001015009088 on the record/);
    expect(releaseDifferences(lerato, { ...lerato, lastName: "Leaner" })[0]).toMatch(/name/);
    expect(releaseDifferences(lerato, { ...lerato, nationalId: null })).toEqual(["the record has no ID number"]);
  });
});

describe("a statement awaiting release", () => {
  it("is not the learner's yet and cannot be verified", async () => {
    expect(await listStatementsFor(learner, learner.userId)).toEqual([]);
    await expect(getStatementOfResults(learner, statementId)).rejects.toThrow(/not found/);
    expect(await verifyStatement(REFERENCE)).toMatchObject({ found: false });
    const waiting = await statementsAwaitingRelease(admin);
    expect(waiting.map((row) => row.id)).toContain(statementId);
  });

  it("is not released without the check being confirmed", async () => {
    await expect(releaseStatementOfResults(admin, statementId, false)).rejects.toThrow(/Confirm that you checked/);
  });

  it("is not released without the releaser's signature", async () => {
    await expect(releaseStatementOfResults(admin, statementId, true)).rejects.toMatchObject({ code: "no_signature" });
  });
});

describe("a signature", () => {
  it("must be a PNG or JPEG, read from its bytes", async () => {
    expect(signatureImageType(PNG)).toBe("image/png");
    expect(signatureImageType(new TextEncoder().encode("<svg></svg>"))).toBeNull();
    await expect(saveSignature(admin, { bytes: new TextEncoder().encode("not an image"), designation: "Academic Manager" })).rejects.toThrow(/PNG or JPEG/);
  });

  it("is not for learners", async () => {
    await expect(saveSignature(learner, { bytes: PNG, designation: "Learner" })).rejects.toThrow(/Only staff/);
  });

  it("is saved with a designation", async () => {
    await saveSignature(admin, { bytes: PNG, designation: "Academic Manager" });
    expect(await mySignature(admin)).toMatchObject({ has: true, designation: "Academic Manager" });
  });
});

describe("releasing", () => {
  it("refuses when the record and the statement disagree", async () => {
    await withPlatformScope("changing the record", (tx) =>
      tx.update(users).set({ nationalId: "9001015009088" }).where(eq(users.id, learner.userId)),
    );
    await expect(releaseStatementOfResults(admin, statementId, true)).rejects.toThrow(/does not match the learner's record/);
    await withPlatformScope("restoring the record", (tx) =>
      tx.update(users).set({ nationalId: "9001015009087" }).where(eq(users.id, learner.userId)),
    );
  });

  it("signs it, gives it to the learner and makes it verifiable", async () => {
    await releaseStatementOfResults(admin, statementId, true);

    const record = await getStatementOfResults(learner, statementId);
    expect(record.pendingRelease).toBe(false);
    expect(record.signedName).toBe("Heidi Signer");
    expect(record.signedDesignation).toBe("Academic Manager");
    expect(record.releasedById).toBe(admin.userId);

    expect((await listStatementsFor(learner, learner.userId)).map((row) => row.id)).toEqual([statementId]);
    expect(await verifyStatement(REFERENCE)).toMatchObject({ found: true, valid: true });

    const image = await statementSignature(learner, statementId);
    expect(image.mimeType).toBe("image/png");
    expect(image.bytes.byteLength).toBe(PNG.byteLength);

    await expect(releaseStatementOfResults(admin, statementId, true)).rejects.toThrow(/already released/);
  });

  it("keeps the signature it was released with when the signer replaces theirs", async () => {
    const before = await getStatementOfResults(admin, statementId);
    await saveSignature(admin, { bytes: PNG, designation: "Principal" });
    const after = await getStatementOfResults(admin, statementId);
    expect(after.signatureStorageKey).toBe(before.signatureStorageKey);
    expect(after.signedDesignation).toBe("Academic Manager");
  });
});
