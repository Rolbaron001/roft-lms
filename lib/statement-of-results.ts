import { and, asc, desc, eq, gte, isNull, or } from "drizzle-orm";
import { withPlatformScope, withTenant } from "@/db/client";
import {
  curriculumModules,
  eisaSittings,
  organisations,
  qualifications,
  statementsOfResults,
  studyUnitModules,
  studyUnits,
  users,
} from "@/db/schema";
import {
  qualificationReadiness,
  readinessWithin,
  type QualificationReadiness,
} from "./eisa";
import type { Role } from "./rbac";
import {
  generateVerificationReference,
  prefixFor,
  referenceBody,
} from "./certificates";
import { recordAudit } from "./audit";
import { assertSessionCan, type AuthenticatedSession } from "./session";
import { holdBlocking, holdMessage } from "./quality";
import { getObject } from "./storage";

/**
 * The Statement of Results.
 *
 * Under the OQSF a learner cannot sit the External Integrated Summative
 * Assessment on the provider's word. They arrive at the assessment centre with
 * this document and their identity document, and the centre checks it.
 *
 * The qualification document sets two conditions, and both are enforced here
 * rather than left to the person clicking the button:
 *
 *   1. It confirms "that all internal assessment criteria for all modules in
 *      the related curriculum document have been achieved". So it cannot be
 *      issued to a learner who is not eligible, and eligibility is the same
 *      calculation the readiness screen shows - not a second, kinder one.
 *
 *   2. It states "the final result and the date on which the competence in
 *      each module, of each component, was achieved". So it carries a date per
 *      module, which for a knowledge or practical module is the date its last
 *      criterion was achieved and for a work experience module is the date an
 *      assessor accepted the signed logbook.
 *
 * Everything is frozen at issue. A curriculum can be reimported, a module
 * renamed, a learner's name corrected; the statement in somebody's hand must
 * keep saying what it said when it was signed.
 *
 * A statement may cover one study unit rather than the whole qualification.
 * Curiosa issues one after each study unit, which was raised against them at a
 * monitoring visit and written into their procedures afterwards. The two forms
 * differ only in scope: a study-unit statement confirms the criteria of the
 * modules that unit delivers, and the whole-qualification statement, which is
 * what the assessment centre wants, still confirms all of them. Both verify.
 */

export class StatementError extends Error {
  constructor(
    message: string,
    public readonly code:
      | "not_eligible"
      | "not_found"
      | "already_issued"
      | "not_permitted"
      // A study unit that belongs elsewhere, or delivers nothing.
      | "invalid_state"
      // Releasing needs the releaser's own signature on the platform (D108).
      | "no_signature",
  ) {
    super(message);
    this.name = "StatementError";
  }
}

export type IssueOutcome =
  | { ok: true; statementId: string; reference: string }
  | { ok: false; reasons: string[] };

/**
 * Issues a Statement of Results, or explains precisely why it cannot be.
 *
 * Refusing rather than warning, for the same reason course publishing refuses:
 * a warning gets clicked past, and the consequence here lands on a learner who
 * travels to an assessment centre and is turned away.
 */
/**
 * The modules one study unit delivers, with the unit's own identity.
 *
 * A study unit is a teaching arrangement over the curriculum, not a division
 * of it: several units can draw on the same module, and a module can be split
 * across units. So the scope is read from the join rather than inferred, and a
 * unit that delivers nothing is refused rather than producing a statement that
 * confirms an empty set.
 */
async function studyUnitScope(
  issuer: { organisationId: string },
  qualificationId: string,
  studyUnitId: string,
): Promise<{ code: string; title: string; moduleCodes: Set<string> }> {
  return withTenant(issuer.organisationId, async (tx) => {
    const [unit] = await tx
      .select({
        code: studyUnits.code,
        title: studyUnits.title,
        qualificationId: studyUnits.qualificationId,
      })
      .from(studyUnits)
      .where(eq(studyUnits.id, studyUnitId));

    if (!unit) {
      throw new StatementError("Study unit not found.", "not_found");
    }

    if (unit.qualificationId !== qualificationId) {
      throw new StatementError(
        `${unit.code} belongs to a different qualification. A statement cannot cover a study unit the learner is not enrolled against.`,
        "invalid_state",
      );
    }

    const rows = await tx
      .select({ code: curriculumModules.code })
      .from(studyUnitModules)
      .innerJoin(
        curriculumModules,
        eq(curriculumModules.id, studyUnitModules.curriculumModuleId),
      )
      .where(eq(studyUnitModules.studyUnitId, studyUnitId));

    if (rows.length === 0) {
      throw new StatementError(
        `${unit.code} delivers no modules, so there is nothing for a statement to confirm. Link its modules first.`,
        "invalid_state",
      );
    }

    return {
      code: unit.code,
      title: unit.title,
      moduleCodes: new Set(rows.map((row) => row.code)),
    };
  });
}

/**
 * How long a Statement of Results stands.
 *
 * "This SoR is valid for a period of two years from date of issue", in the
 * QCTO's own template. It is not decoration: an assessment centre handed a
 * three-year-old statement is being shown a claim about a curriculum that may
 * since have been replaced, and the platform said nothing about it.
 */
export const STATEMENT_VALID_YEARS = 2;

export function validUntilFor(issuedAt: Date): Date {
  const until = new Date(issuedAt);
  until.setFullYear(until.getFullYear() + STATEMENT_VALID_YEARS);
  return until;
}

/** The provider's address as printed lines, empty when none is recorded. */
function addressLines(
  address: {
    line1?: string;
    line2?: string;
    city?: string;
    province?: string;
    postalCode?: string;
    country?: string;
  } | null,
): string[] {
  if (!address) return [];
  return [
    address.line1,
    address.line2,
    [address.city, address.province].filter(Boolean).join(", "),
    address.postalCode,
    address.country,
  ]
    .map((line) => (line ?? "").trim())
    .filter((line) => line.length > 0);
}

export async function issueStatementOfResults(
  session: AuthenticatedSession,
  qualificationId: string,
  userId: string,
  /** One study unit, or null for the whole qualification. */
  studyUnitId: string | null = null,
): Promise<IssueOutcome> {
  assertSessionCan(session, "certificate:issue");

  const readiness = await qualificationReadiness(session, qualificationId, userId);

  return issueWith(
    { organisationId: session.organisationId, userId: session.userId, role: session.roles[0] ?? null },
    readiness,
    qualificationId,
    userId,
    studyUnitId,
  );
}

/**
 * A study unit's statement, issued by the platform when the unit is completed
 * successfully.
 *
 * Roland, 26 September (W3): successful completion of a study unit earns a
 * Statement of Results and the provider's badge, not a certificate. Issued the
 * way certificates always were, because the rules were met rather than on
 * anybody's say-so, and through exactly the same checks a person pressing the
 * button meets: every criterion in the unit's modules achieved, moderation
 * finished, work experience signed off. Anything short of that is refused
 * silently here, and stays for a person to issue once it is met. The
 * statement records no issuing person, which is the truth.
 */
export async function issueStudyUnitStatementAutomatically(
  organisationId: string,
  qualificationId: string,
  userId: string,
  studyUnitId: string,
): Promise<IssueOutcome> {
  const readiness = await readinessWithin(organisationId, qualificationId, userId);
  try {
    return await issueWith(
      { organisationId, userId: null, role: null },
      readiness,
      qualificationId,
      userId,
      studyUnitId,
    );
  } catch (error) {
    // Already holding one for this unit is the ordinary case on a second
    // qualifying event, not a failure.
    if (error instanceof StatementError && error.code === "already_issued") {
      return { ok: false, reasons: [error.message] };
    }
    throw error;
  }
}

async function issueWith(
  issuer: { organisationId: string; userId: string | null; role: Role | null },
  readiness: QualificationReadiness,
  qualificationId: string,
  userId: string,
  studyUnitId: string | null,
): Promise<IssueOutcome> {
  // Which modules this statement speaks for. Null means all of them, and the
  // checks below then behave exactly as they did before study units existed.
  const scope = studyUnitId
    ? await studyUnitScope(issuer, qualificationId, studyUnitId)
    : null;

  // Every check below is narrowed to what this statement actually claims. For
  // a whole qualification that is the entire curriculum, exactly as before.
  // For a study unit it is the modules that unit delivers: without narrowing,
  // Study Unit 1's statement could not be issued until the whole qualification
  // was finished, which is the opposite of what issuing per unit is for.
  const inScope = (code: string) => !scope || scope.moduleCodes.has(code);

  const uncaptured = readiness.modulesWithoutCriteria.filter(inScope);

  if (uncaptured.length > 0) {
    return {
      ok: false,
      reasons: [
        `The curriculum is not fully captured: ${uncaptured.join(", ")} have no criteria. Capture them before issuing a statement.`,
      ],
    };
  }

  const modulesInScope = readiness.components
    .flatMap((component) => component.modules)
    .filter((module) => inScope(module.code));

  if (modulesInScope.length === 0) {
    return {
      ok: false,
      reasons: [
        "No modules are in scope for this statement.",
      ],
    };
  }

  const outstandingInScope = readiness.outstanding.filter((item) =>
    inScope(item.moduleCode),
  );

  // Both conditions, not one. A module can be complete with nothing
  // outstanding against it and still not be finished, because completeness for
  // a work experience module is an accepted sign-off rather than a criterion,
  // and that absence is not always expressed as an outstanding line.
  if (outstandingInScope.length > 0 || !modulesInScope.every((m) => m.complete)) {
    const outstanding = outstandingInScope;
    const incomplete = modulesInScope
      .filter((m) => !m.complete)
      .map((m) => m.code);
    return {
      ok: false,
      reasons: [
        scope
          ? `${outstanding.length} requirement${outstanding.length === 1 ? "" : "s"} outstanding in ${scope.code}. A Statement of Results confirms that every internal assessment criterion in its scope has been achieved, so it cannot be issued until they are.`
          : `${outstanding.length} requirement${outstanding.length === 1 ? "" : "s"} outstanding. A Statement of Results confirms that every internal assessment criterion has been achieved, so it cannot be issued until they are.`,
        ...outstanding
          .slice(0, 10)
          .map(
            (item) =>
              `${item.moduleCode} ${item.criterionCode}: ${item.description}`,
          ),
        ...(outstanding.length > 10
          ? [`...and ${outstanding.length - 10} more.`]
          : []),
        ...(incomplete.length > 0 && outstanding.length === 0
          ? [
              `${incomplete.join(", ")} not yet complete. A work experience module is completed by an accepted sign-off rather than by criteria, so nothing is listed above.`,
            ]
          : []),
      ],
    };
  }

  return withTenant(issuer.organisationId, async (tx) => {
    const [existing] = await tx
      .select({ id: statementsOfResults.id })
      .from(statementsOfResults)
      .where(
        and(
          eq(statementsOfResults.userId, userId),
          eq(statementsOfResults.qualificationId, qualificationId),
          // Scoped, so a study-unit statement does not collide with the
          // whole-qualification one, nor with another unit's.
          studyUnitId
            ? eq(statementsOfResults.studyUnitId, studyUnitId)
            : isNull(statementsOfResults.studyUnitId),
          isNull(statementsOfResults.revokedAt),
        ),
      );

    if (existing) {
      throw new StatementError(
        scope
          ? `This learner already holds a Statement of Results for ${scope.code}. Withdraw it before issuing another.`
          : "This learner already holds a Statement of Results for this qualification. Withdraw it before issuing another.",
        "already_issued",
      );
    }

    const [learner] = await tx
      .select({
        firstName: users.firstName,
        lastName: users.lastName,
        nationalId: users.nationalId,
      })
      .from(users)
      .where(eq(users.id, userId));

    if (!learner) {
      throw new StatementError("Learner not found.", "not_found");
    }

    // A Quality Assurer's compliance hold stops Statements of Results (D51).
    const hold = await holdBlocking(tx, { learnerId: userId, qualificationId });
    if (hold) throw new StatementError(holdMessage(hold, "No Statement of Results can be issued"), "not_permitted");

    // Read from the qualification rather than from the readiness result: an
    // assessment centre checks the SAQA identifier, the curriculum code and the
    // NQF level against their own record of the qualification, so all of them
    // have to be on the document.
    const [qualification] = await tx
      .select({
        title: qualifications.title,
        saqaId: qualifications.saqaId,
        curriculumCode: qualifications.curriculumCode,
        nqfLevel: qualifications.nqfLevel,
        totalCredits: qualifications.totalCredits,
        assessmentQualityPartner: qualifications.assessmentQualityPartner,
        accreditationNumber: qualifications.accreditationNumber,
      })
      .from(qualifications)
      .where(eq(qualifications.id, qualificationId));

    if (!qualification) {
      throw new StatementError("Qualification not found.", "not_found");
    }

    const [provider] = await tx
      .select({
        legalName: organisations.legalName,
        accreditationNumber: organisations.accreditationNumber,
        physicalAddress: organisations.physicalAddress,
      })
      .from(organisations)
      .where(eq(organisations.id, issuer.organisationId));

    /**
     * The next EISA on the calendar, which the QCTO's template asks for by
     * name: "Date of Next EISA".
     *
     * A sitting with no qualification applies to all of them, so both are
     * considered and the soonest wins. Null when nothing is scheduled, which
     * is honest - the alternative is a blank the reader cannot distinguish
     * from an omission.
     */
    const [nextSitting] = await tx
      .select({
        name: eisaSittings.name,
        sittingDate: eisaSittings.sittingDate,
      })
      .from(eisaSittings)
      .where(
        and(
          or(
            eq(eisaSittings.qualificationId, qualificationId),
            isNull(eisaSittings.qualificationId),
          ),
          gte(eisaSittings.sittingDate, new Date().toISOString().slice(0, 10)),
        ),
      )
      .orderBy(asc(eisaSittings.sittingDate))
      .limit(1);

    const modules = readiness.components
      .flatMap((component) => component.modules)
      .filter((module) => !scope || scope.moduleCodes.has(module.code))
      .map((module) => ({
        code: module.code,
        title: module.title,
        component: module.component,
        credits: module.credits,
        route: module.route,
        result: "Competent",
        achievedAt: module.competenceAchievedAt
          ? module.competenceAchievedAt.toISOString()
          : null,
      }));

    const reference = generateVerificationReference(
      await prefixFor(tx, issuer.organisationId),
    );

    const [created] = await tx
      .insert(statementsOfResults)
      .values({
        organisationId: issuer.organisationId,
        userId,
        qualificationId,
        studyUnitId,
        verificationReference: reference,
        statement: {
          learner: {
            firstName: learner.firstName,
            lastName: learner.lastName,
            nationalId: learner.nationalId,
          },
          qualification: {
            title: qualification.title,
            saqaId: qualification.saqaId,
            curriculumCode: qualification.curriculumCode,
            nqfLevel: qualification.nqfLevel,
            totalCredits: qualification.totalCredits,
            assessmentQualityPartner: qualification.assessmentQualityPartner,
            // The qualification's own number where it has one, falling back to
            // the provider's. An accreditation letter groups several
            // qualifications, so the specific one is the truthful answer.
            accreditationNumber:
              qualification.accreditationNumber ??
              provider?.accreditationNumber ??
              null,
          },
          studyUnit: scope ? { code: scope.code, title: scope.title } : null,
          provider: {
            legalName: provider?.legalName ?? "",
            accreditationNumber: provider?.accreditationNumber ?? null,
            address: addressLines(provider?.physicalAddress ?? null),
          },
          nextEisa: nextSitting
            ? { name: nextSitting.name, date: nextSitting.sittingDate }
            : null,
          validUntil: validUntilFor(new Date()).toISOString(),
          modules,
        },
        issuedById: issuer.userId,
        // Checked and signed by a person before anybody else sees it (D108).
        pendingRelease: true,
      })
      .returning({ id: statementsOfResults.id });

    await recordAudit(tx, {
      organisationId: issuer.organisationId,
      actorId: issuer.userId,
      actorRole: issuer.role,
      action: issuer.userId
        ? "statement_of_results.issued"
        : "statement_of_results.issued_automatically",
      entityType: "statement_of_results",
      entityId: created.id,
      after: {
        userId,
        qualificationId,
        studyUnitId,
        scope: scope ? scope.code : "whole qualification",
        reference,
        modules: modules.length,
      },
    });

    return { ok: true as const, statementId: created.id, reference };
  });
}

export async function getStatementOfResults(
  session: AuthenticatedSession,
  statementId: string,
) {
  return withTenant(session.organisationId, async (tx) => {
    const [statement] = await tx
      .select()
      .from(statementsOfResults)
      .where(eq(statementsOfResults.id, statementId));

    if (!statement) {
      throw new StatementError("Statement not found.", "not_found");
    }

    // The learner it belongs to, or anybody entitled to see other people's
    // records. A statement is the learner's document above all.
    const mine = statement.userId === session.userId;
    const staff = session.permissions.includes("enrolment:read_all");
    if (!mine && !staff) {
      throw new StatementError("Statement not found.", "not_found");
    }
    // Until it is checked and signed it is not the learner's yet (D108).
    if (statement.pendingRelease && !staff) {
      throw new StatementError("Statement not found.", "not_found");
    }

    return statement;
  });
}

export async function listStatementsFor(
  session: AuthenticatedSession,
  userId: string,
) {
  if (userId !== session.userId) {
    assertSessionCan(session, "enrolment:read_all");
  }

  return withTenant(session.organisationId, (tx) =>
    tx
      .select({
        id: statementsOfResults.id,
        verificationReference: statementsOfResults.verificationReference,
        issuedAt: statementsOfResults.issuedAt,
        revokedAt: statementsOfResults.revokedAt,
        qualificationId: statementsOfResults.qualificationId,
        /** Null for the whole-qualification statement. */
        studyUnitId: statementsOfResults.studyUnitId,
        pendingRelease: statementsOfResults.pendingRelease,
      })
      .from(statementsOfResults)
      .where(
        and(
          eq(statementsOfResults.userId, userId),
          // A learner sees only what has been released (D108).
          session.permissions.includes("enrolment:read_all") ? undefined : eq(statementsOfResults.pendingRelease, false),
        ),
      )
      .orderBy(desc(statementsOfResults.issuedAt)),
  );
}

/**
 * Releasing a statement: the quality check and the signature (D108, meeting
 * of 8 December 2026).
 *
 * A person confirms that the learner's name and ID number match the records,
 * and signs. The platform makes the same comparison itself and refuses on a
 * difference, because a statement carrying the wrong ID number is refused at
 * the assessment centre door. The releaser's own signature (D109) is copied
 * onto the statement; without one there is no release.
 */
export async function releaseStatementOfResults(
  session: AuthenticatedSession,
  statementId: string,
  checked: boolean,
) {
  assertSessionCan(session, "certificate:issue");
  if (!checked) {
    throw new StatementError(
      "Confirm that you checked the learner's name and ID number against the records.",
      "invalid_state",
    );
  }

  return withTenant(session.organisationId, async (tx) => {
    const [statement] = await tx
      .select({
        id: statementsOfResults.id,
        userId: statementsOfResults.userId,
        statement: statementsOfResults.statement,
        pendingRelease: statementsOfResults.pendingRelease,
        revokedAt: statementsOfResults.revokedAt,
      })
      .from(statementsOfResults)
      .where(eq(statementsOfResults.id, statementId));
    if (!statement) throw new StatementError("Statement not found.", "not_found");
    if (statement.revokedAt) throw new StatementError("That statement is withdrawn.", "invalid_state");
    if (!statement.pendingRelease) throw new StatementError("That statement is already released.", "invalid_state");

    const [learner] = await tx
      .select({ firstName: users.firstName, lastName: users.lastName, nationalId: users.nationalId })
      .from(users)
      .where(eq(users.id, statement.userId));
    const differences = releaseDifferences(statement.statement.learner, learner ?? null);
    if (differences.length > 0) {
      throw new StatementError(
        `The statement does not match the learner's record: ${differences.join("; ")}. Correct the record if it is wrong, then withdraw this statement and issue it again.`,
        "invalid_state",
      );
    }

    const [signer] = await tx
      .select({
        firstName: users.firstName,
        lastName: users.lastName,
        storageKey: users.signatureStorageKey,
        mimeType: users.signatureMimeType,
        designation: users.signatureDesignation,
      })
      .from(users)
      .where(eq(users.id, session.userId));
    if (!signer?.storageKey) {
      throw new StatementError(
        "You have no signature on the platform yet. Add it under Account, Signature, then release the statement.",
        "no_signature",
      );
    }

    const signedName = `${signer.firstName} ${signer.lastName}`.trim();
    await tx
      .update(statementsOfResults)
      .set({
        pendingRelease: false,
        releasedAt: new Date(),
        releasedById: session.userId,
        signedName,
        signedDesignation: signer.designation,
        signatureStorageKey: signer.storageKey,
        signatureMimeType: signer.mimeType,
      })
      .where(eq(statementsOfResults.id, statementId));

    // The use of the signature is recorded here, where it happens (D109).
    await recordAudit(tx, {
      organisationId: session.organisationId,
      actorId: session.userId,
      actorRole: session.roles[0],
      action: "statement_of_results.released",
      entityType: "statement_of_results",
      entityId: statementId,
      after: { signedName, designation: signer.designation, signature: signer.storageKey, checkedNameAndId: true },
    });
  });
}

/**
 * Where the statement and the learner's record disagree on the name or the ID
 * number. Pure, for the test; spaces and case are not differences.
 */
export function releaseDifferences(
  onStatement: { firstName: string; lastName: string; nationalId: string | null },
  onRecord: { firstName: string; lastName: string; nationalId: string | null } | null,
): string[] {
  if (!onRecord) return ["the learner's record is missing"];
  const same = (a: string | null, b: string | null) =>
    (a ?? "").replace(/\s+/g, " ").trim().toLowerCase() === (b ?? "").replace(/\s+/g, " ").trim().toLowerCase();
  const out: string[] = [];
  const statementName = `${onStatement.firstName} ${onStatement.lastName}`;
  const recordName = `${onRecord.firstName} ${onRecord.lastName}`;
  if (!same(statementName, recordName)) out.push(`name "${statementName.trim()}" on the statement, "${recordName.trim()}" on the record`);
  if (!onRecord.nationalId?.trim()) out.push("the record has no ID number");
  else if (!same(onStatement.nationalId, onRecord.nationalId)) {
    out.push(`ID number ${onStatement.nationalId ?? "(none)"} on the statement, ${onRecord.nationalId} on the record`);
  }
  return out;
}

/** Statements waiting to be checked and signed, oldest first. */
export async function statementsAwaitingRelease(session: AuthenticatedSession) {
  assertSessionCan(session, "certificate:issue");
  return withTenant(session.organisationId, (tx) =>
    tx
      .select({
        id: statementsOfResults.id,
        userId: statementsOfResults.userId,
        qualificationId: statementsOfResults.qualificationId,
        statement: statementsOfResults.statement,
        issuedAt: statementsOfResults.issuedAt,
        verificationReference: statementsOfResults.verificationReference,
      })
      .from(statementsOfResults)
      .where(and(eq(statementsOfResults.pendingRelease, true), isNull(statementsOfResults.revokedAt)))
      .orderBy(asc(statementsOfResults.issuedAt)),
  );
}

/** The signature a released statement carries, for whoever may read it. */
export async function statementSignature(session: AuthenticatedSession, statementId: string) {
  const record = await getStatementOfResults(session, statementId);
  if (!record.signatureStorageKey) throw new StatementError("Not signed.", "not_found");
  return {
    bytes: await getObject(record.signatureStorageKey),
    mimeType: record.signatureMimeType ?? "image/png",
    filename: "signature",
    safeToEmbed: true,
  };
}

/**
 * The study units a statement can be issued for, in teaching order.
 *
 * Curiosa issue a Statement of Results after each study unit, a practice their
 * own procedure adopted after a monitoring visit. The engine could issue one
 * from 15 September; until 26 September no screen offered it.
 */
export async function studyUnitsForStatements(
  session: AuthenticatedSession,
  qualificationId: string,
) {
  return withTenant(session.organisationId, (tx) =>
    tx
      .select({ id: studyUnits.id, code: studyUnits.code, title: studyUnits.title })
      .from(studyUnits)
      .where(eq(studyUnits.qualificationId, qualificationId))
      .orderBy(asc(studyUnits.sortOrder), asc(studyUnits.code)),
  );
}

/**
 * Withdraws a statement.
 *
 * Never deleted. An assessment centre may already hold a copy, and the honest
 * answer to "is this document still valid" is "no, withdrawn on this date for
 * this reason" rather than "no such reference".
 */
export async function revokeStatementOfResults(
  session: AuthenticatedSession,
  statementId: string,
  reason: string,
) {
  assertSessionCan(session, "certificate:issue");

  if (reason.trim().length < 8) {
    throw new StatementError(
      "Give a reason. It is shown to anyone who checks the reference.",
      "not_permitted",
    );
  }

  await withTenant(session.organisationId, async (tx) => {
    const [statement] = await tx
      .select({ id: statementsOfResults.id, revokedAt: statementsOfResults.revokedAt })
      .from(statementsOfResults)
      .where(eq(statementsOfResults.id, statementId));

    if (!statement) {
      throw new StatementError("Statement not found.", "not_found");
    }
    if (statement.revokedAt) {
      throw new StatementError("That statement is already withdrawn.", "not_permitted");
    }

    await tx
      .update(statementsOfResults)
      .set({ revokedAt: new Date(), revokedReason: reason.trim() })
      .where(eq(statementsOfResults.id, statementId));

    await recordAudit(tx, {
      organisationId: session.organisationId,
      actorId: session.userId,
      actorRole: session.roles[0],
      action: "statement_of_results.revoked",
      entityType: "statement_of_results",
      entityId: statementId,
      after: { reason: reason.trim() },
    });
  });
}

export type StatementVerification = {
  found: boolean;
  valid: boolean;
  learnerName?: string;
  qualificationTitle?: string;
  issuedBy?: string;
  issuedAt?: Date;
  moduleCount?: number;
  revokedAt?: Date | null;
  revokedReason?: string | null;
  /**
   * When it stops standing, and whether it already has.
   *
   * Distinct from withdrawal, and the distinction matters to whoever is
   * holding it at the door: a withdrawn statement was taken back, an expired
   * one was never taken back and simply ran out. Both are reasons not to admit
   * the learner, and neither should read as "valid".
   */
  validUntil?: Date | null;
  expired?: boolean;
};

/**
 * Checks a reference without anyone signing in, so an assessment centre can
 * confirm a statement handed to them at the door.
 *
 * Cross-tenant of necessity: whoever is checking holds a reference and nothing
 * else, and does not know which provider issued it. It returns only what is
 * printed on the statement itself, and nothing at all for a reference that
 * does not exist, so it cannot be used to discover who holds records here.
 */
export async function verifyStatement(
  reference: string,
): Promise<StatementVerification> {
  const body = referenceBody(reference);
  if (!body) return { found: false, valid: false };

  const rows = await withPlatformScope(
    "verifying a Statement of Results reference presented at an assessment centre",
    (tx) =>
      tx
        .select({
          statement: statementsOfResults.statement,
          issuedAt: statementsOfResults.issuedAt,
          revokedAt: statementsOfResults.revokedAt,
          revokedReason: statementsOfResults.revokedReason,
        })
        .from(statementsOfResults)
        // Not yet released is not yet a document anybody can hold (D108).
        .where(and(eq(statementsOfResults.verificationBody, body), eq(statementsOfResults.pendingRelease, false))),
  );

  const found = rows[0];
  if (!found) return { found: false, valid: false };

  /**
   * Statements issued before the validity period was recorded fall back to two
   * years from their own issue date, which is the rule that always applied -
   * the QCTO's template said so before the platform stored it. Treating them
   * as valid for ever would be the wrong way round.
   */
  const validUntil = found.statement.validUntil
    ? new Date(found.statement.validUntil)
    : validUntilFor(found.issuedAt);

  const expired = validUntil.getTime() < Date.now();

  return {
    found: true,
    valid: found.revokedAt === null && !expired,
    validUntil,
    expired,
    learnerName: `${found.statement.learner.firstName} ${found.statement.learner.lastName}`,
    qualificationTitle: found.statement.qualification.title,
    issuedBy: found.statement.provider.legalName,
    issuedAt: found.issuedAt,
    moduleCount: found.statement.modules.length,
    revokedAt: found.revokedAt,
    revokedReason: found.revokedReason,
  };
}

// ---------------------------------------------------------------------------
// What a tenant's own template is filled from
// ---------------------------------------------------------------------------

/**
 * One issued statement, flattened into the fields a template can place.
 *
 * Read from the frozen record rather than recomputed, exactly as the printed
 * page is. A curriculum can be reimported and a module renamed after issue; the
 * statement in somebody's hand must keep saying what it said when it was
 * signed, and a template filled from live data would quietly stop matching it.
 *
 * The module table is rendered rather than handed over as a list, because a
 * placeholder is a string substitution and a provider laying out a document
 * should not have to write a loop. `modules` is the finished table.
 */
export type StatementSnapshot =
  (typeof statementsOfResults.$inferSelect)["statement"];

export function templateValuesFor(record: {
  statement: StatementSnapshot;
  issuedAt: Date;
  verificationReference: string;
  signedName?: string | null;
  signedDesignation?: string | null;
}): Record<string, string> {
  const { learner, qualification, provider, studyUnit, modules } =
    record.statement;

  const date = (value: string | Date | null | undefined) =>
    value
      ? new Date(value).toLocaleDateString("en-ZA", {
          day: "numeric",
          month: "long",
          year: "numeric",
        })
      : "";

  const rows = modules
    .map(
      (module: StatementSnapshot["modules"][number]) =>
        `${module.code}\t${module.title}\t${module.credits ?? ""}\t${module.result}\t${date(module.achievedAt)}`,
    )
    .join("\n");

  return {
    "learner.fullName": `${learner.firstName} ${learner.lastName}`.trim(),
    "learner.firstName": learner.firstName,
    "learner.lastName": learner.lastName,
    "learner.nationalId": learner.nationalId ?? "",

    "qualification.title": qualification.title,
    "qualification.saqaId": qualification.saqaId ?? "",
    "qualification.curriculumCode": qualification.curriculumCode ?? "",
    "qualification.nqfLevel": qualification.nqfLevel
      ? String(qualification.nqfLevel)
      : "",
    "qualification.credits": qualification.totalCredits
      ? String(qualification.totalCredits)
      : "",
    "qualification.assessmentQualityPartner":
      qualification.assessmentQualityPartner ?? "",

    "studyUnit.title": studyUnit
      ? `${studyUnit.code}: ${studyUnit.title}`
      : "",

    "statement.validUntil": date(
      record.statement.validUntil ?? validUntilFor(record.issuedAt),
    ),
    // A statement for one study unit records progress; it is the
    // whole-qualification one that admits a learner to the assessment.
    "statement.admittedToEisa": studyUnit ? "Not applicable" : "Yes",
    "statement.nextEisa": record.statement.nextEisa
      ? date(record.statement.nextEisa.date)
      : "Not yet scheduled",

    modules: rows,

    "provider.name": provider.legalName,
    "provider.address": (provider.address ?? []).join(", "),
    "provider.accreditationNumber":
      qualification.accreditationNumber ?? provider.accreditationNumber ?? "",

    "document.issuedOn": date(record.issuedAt),
    "document.reference": record.verificationReference,
    // Who checked and signed it (D108); empty until it is released.
    "signatory.name": record.signedName ?? "",
    "signatory.designation": record.signedDesignation ?? "",
  };
}
