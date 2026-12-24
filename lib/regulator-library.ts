import { randomUUID } from "node:crypto";
import { asc, eq } from "drizzle-orm";
import { withPlatformScope, withTenant } from "@/db/client";
import { regulatorDocuments } from "@/db/schema";
import { recordAudit } from "./audit";
import {
  catalogueEntry,
  isNotADocument,
  mimeTypeFor,
  REGULATOR_KINDS,
  titleFromFilename,
  type RegulatorKind,
} from "./regulator-catalogue";
import { assertSessionCan, type AuthenticatedSession } from "./session";
import { readScans } from "./document-scans";
import { searchableText } from "./document-text";
import { getObject, hashBytes, putObject } from "./storage";

/**
 * The regulator library (job sheet D119, 8 December 2026).
 *
 * The QCTO's policies, guidelines, templates, forms and circulars, held once
 * for the whole platform and read by every provider's staff. Learners do not
 * see it. The platform owner loads and replaces documents; nobody else can,
 * and the database enforces that rather than this file (db/policies.sql 2a).
 *
 * Each document says what in the platform it governs, because Roland's
 * purpose for the library is that "the documents are used to guide the
 * functionality of the LMS": a coordinator looking at the LEISA can open the
 * guideline the LEISA follows.
 */

export class RegulatorLibraryError extends Error {
  constructor(
    message: string,
    readonly reason: "not_found" | "invalid" | "too_large",
  ) {
    super(message);
    this.name = "RegulatorLibraryError";
  }
}

/** The largest single document; the QCTO's own run to about 5 MB. */
export const MAX_REGULATOR_BYTES = 40 * 1024 * 1024;

/** Every document, current editions first within each kind. */
export async function regulatorLibrary(session: AuthenticatedSession) {
  assertSessionCan(session, "regulator:read");
  return withTenant(session.organisationId, (tx) =>
    tx
      .select({
        id: regulatorDocuments.id,
        issuer: regulatorDocuments.issuer,
        kind: regulatorDocuments.kind,
        title: regulatorDocuments.title,
        reference: regulatorDocuments.reference,
        issuedOn: regulatorDocuments.issuedOn,
        governs: regulatorDocuments.governs,
        filename: regulatorDocuments.filename,
        mimeType: regulatorDocuments.mimeType,
        sizeBytes: regulatorDocuments.sizeBytes,
        status: regulatorDocuments.status,
      })
      .from(regulatorDocuments)
      .orderBy(asc(regulatorDocuments.status), asc(regulatorDocuments.title)),
  );
}

/** One document's bytes, for the reader who may see it. */
export async function readRegulatorDocument(session: AuthenticatedSession, id: string) {
  assertSessionCan(session, "regulator:read");
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    throw new RegulatorLibraryError("No such document.", "not_found");
  }
  const [row] = await withTenant(session.organisationId, (tx) =>
    tx
      .select({
        filename: regulatorDocuments.filename,
        mimeType: regulatorDocuments.mimeType,
        storageKey: regulatorDocuments.storageKey,
      })
      .from(regulatorDocuments)
      .where(eq(regulatorDocuments.id, id)),
  );
  if (!row) throw new RegulatorLibraryError("No such document.", "not_found");
  return { ...row, bytes: await getObject(row.storageKey) };
}

export type RegulatorUpload = {
  filename: string;
  bytes: Uint8Array;
  /** Overrides the catalogue; left out, the catalogue or the file name decides. */
  title?: string;
  kind?: RegulatorKind;
  issuer?: string;
  /** The edition this one replaces, which becomes superseded. */
  supersedesId?: string;
};

export type RegulatorLoadResult =
  | { outcome: "added"; id: string; title: string; fromCatalogue: boolean }
  | { outcome: "already_held"; id: string; title: string }
  | { outcome: "skipped"; filename: string };

/**
 * Store one document. Used by the platform page and by the folder loader.
 *
 * A file already held (the same bytes) is recognised and not stored twice, so
 * loading a folder again adds only what is new. `actor` is who did it, for the
 * audit trail; the folder loader passes none.
 */
export async function storeRegulatorDocument(
  upload: RegulatorUpload,
  actor?: { userId: string; organisationId: string },
): Promise<RegulatorLoadResult> {
  if (isNotADocument(upload.filename)) {
    return { outcome: "skipped", filename: upload.filename };
  }
  if (upload.bytes.byteLength === 0) {
    throw new RegulatorLibraryError(`${upload.filename} is empty.`, "invalid");
  }
  if (upload.bytes.byteLength > MAX_REGULATOR_BYTES) {
    throw new RegulatorLibraryError(`${upload.filename} is larger than 40 MB.`, "too_large");
  }
  if (upload.kind && !REGULATOR_KINDS.includes(upload.kind)) {
    throw new RegulatorLibraryError(`${upload.kind} is not a kind of document.`, "invalid");
  }

  const contentHash = hashBytes(upload.bytes);
  const entry = catalogueEntry(upload.filename);
  const title = upload.title?.trim() || entry?.title || titleFromFilename(upload.filename);

  const [held] = await withPlatformScope("checking the shared regulator library for a file already held", (tx) =>
    tx
      .select({ id: regulatorDocuments.id, title: regulatorDocuments.title })
      .from(regulatorDocuments)
      .where(eq(regulatorDocuments.contentHash, contentHash)),
  );
  if (held) {
    // The catalogue is the platform's own description of the document, so a
    // correction to it (a circular's date, what it governs) reaches a copy
    // already held when the folder is loaded again (9 December 2026: Circular
    // 2 was dated by its Gazette, not by its signature).
    if (entry) {
      await withPlatformScope("refreshing a held regulator document's description", (tx) =>
        tx
          .update(regulatorDocuments)
          .set({ title: entry.title, reference: entry.reference ?? null, issuedOn: entry.issuedOn ?? null, governs: entry.governs ?? null })
          .where(eq(regulatorDocuments.id, held.id)),
      );
      return { outcome: "already_held", id: held.id, title: entry.title };
    }
    return { outcome: "already_held", id: held.id, title: held.title };
  }

  const mimeType = mimeTypeFor(upload.filename);
  const safe = upload.filename.replace(/[^A-Za-z0-9._-]/g, "_").slice(-120);
  // Not under any tenant's prefix: the platform's own area of the bucket.
  const storageKey = `platform/regulator/${randomUUID()}-${safe}`;
  await putObject(storageKey, upload.bytes, mimeType);
  const searchText = await searchableText(upload.filename, upload.bytes);

  const id = await withPlatformScope("adding a document to the shared regulator library", async (tx) => {
    const [row] = await tx
      .insert(regulatorDocuments)
      .values({
        issuer: upload.issuer?.trim() || entry?.issuer || "QCTO",
        kind: upload.kind ?? entry?.kind ?? "reference",
        title,
        reference: entry?.reference ?? null,
        issuedOn: entry?.issuedOn ?? null,
        governs: entry?.governs ?? null,
        filename: upload.filename,
        mimeType,
        sizeBytes: upload.bytes.byteLength,
        storageKey,
        contentHash,
        supersedesId: upload.supersedesId ?? null,
        searchText,
      })
      .returning({ id: regulatorDocuments.id });

    if (upload.supersedesId) {
      await tx
        .update(regulatorDocuments)
        .set({ status: "superseded" })
        .where(eq(regulatorDocuments.id, upload.supersedesId));
    }

    if (actor) {
      await recordAudit(tx, {
        organisationId: actor.organisationId,
        actorId: actor.userId,
        actorRole: "platform_owner",
        action: "regulator_document.added",
        entityType: "regulator_document",
        entityId: row.id,
        after: { title, filename: upload.filename, supersedesId: upload.supersedesId ?? null },
      });
    }
    return row.id;
  });

  return { outcome: "added", id, title, fromCatalogue: entry !== null };
}

/** The platform owner's upload, from the platform page. */
export async function addRegulatorDocuments(
  session: AuthenticatedSession,
  uploads: RegulatorUpload[],
): Promise<RegulatorLoadResult[]> {
  assertSessionCan(session, "platform:manage_tenants");
  const results: RegulatorLoadResult[] = [];
  // A scan is transcribed so it can be searched; one that is not is filed all the same.
  await readScans(session, uploads);
  for (const upload of uploads) {
    results.push(
      await storeRegulatorDocument(upload, {
        userId: session.userId,
        organisationId: session.organisationId,
      }),
    );
  }
  return results;
}
