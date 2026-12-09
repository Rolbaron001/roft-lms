import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { withTenant } from "@/db/client";
import { users } from "@/db/schema";
import { recordAudit } from "./audit";
import type { AuthenticatedSession } from "./session";
import { getObject, putObject } from "./storage";

/**
 * Each staff member's own signature (job sheet D109, 9 December 2026).
 *
 * Heidi will make a signature only for the LMS, so it can be told apart from
 * her ordinary one. It lives on the person's own account, only they can set
 * it, and it is placed only on documents they sign themselves (first the
 * Statement of Results, D108). Each use is recorded where it is used.
 */

export class SignatureError extends Error {
  constructor(
    message: string,
    public readonly code: "invalid" | "not_permitted" | "not_found",
  ) {
    super(message);
    this.name = "SignatureError";
  }
}

export const MAX_SIGNATURE_BYTES = 1024 * 1024;

/** What the bytes are, read from the bytes rather than from the filename. */
export function signatureImageType(bytes: Uint8Array): "image/png" | "image/jpeg" | null {
  if (bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  return null;
}

function assertStaff(session: AuthenticatedSession) {
  if (!session.roles.some((role) => role !== "learner")) {
    throw new SignatureError("Only staff sign documents on the platform.", "not_permitted");
  }
}

export async function mySignature(session: AuthenticatedSession) {
  return withTenant(session.organisationId, async (tx) => {
    const [row] = await tx
      .select({
        storageKey: users.signatureStorageKey,
        designation: users.signatureDesignation,
        uploadedAt: users.signatureUploadedAt,
      })
      .from(users)
      .where(eq(users.id, session.userId));
    return { has: Boolean(row?.storageKey), designation: row?.designation ?? null, uploadedAt: row?.uploadedAt ?? null };
  });
}

/**
 * Sets or replaces the person's own signature. The image is optional when only
 * the designation changes. A replaced image is kept: statements already signed
 * with it go on showing it.
 */
export async function saveSignature(
  session: AuthenticatedSession,
  input: { bytes?: Uint8Array | null; designation: string },
) {
  assertStaff(session);
  const designation = input.designation.trim();
  if (designation.length < 2 || designation.length > 120) {
    throw new SignatureError("Give your designation, as it should be printed under your signature.", "invalid");
  }

  let stored: { key: string; mimeType: string } | null = null;
  if (input.bytes && input.bytes.byteLength > 0) {
    if (input.bytes.byteLength > MAX_SIGNATURE_BYTES) {
      throw new SignatureError("The signature image is larger than 1 MB.", "invalid");
    }
    const mimeType = signatureImageType(input.bytes);
    if (!mimeType) throw new SignatureError("The signature must be a PNG or JPEG image.", "invalid");
    const key = `${session.organisationId}/signatures/${session.userId}/${randomUUID()}.${mimeType === "image/png" ? "png" : "jpg"}`;
    await putObject(key, input.bytes, mimeType);
    stored = { key, mimeType };
  }

  await withTenant(session.organisationId, async (tx) => {
    const [current] = await tx
      .select({ storageKey: users.signatureStorageKey })
      .from(users)
      .where(eq(users.id, session.userId));
    if (!stored && !current?.storageKey) {
      throw new SignatureError("Choose the image of your signature.", "invalid");
    }
    await tx
      .update(users)
      .set({
        signatureDesignation: designation,
        ...(stored
          ? { signatureStorageKey: stored.key, signatureMimeType: stored.mimeType, signatureUploadedAt: new Date() }
          : {}),
      })
      .where(eq(users.id, session.userId));
    await recordAudit(tx, {
      organisationId: session.organisationId,
      actorId: session.userId,
      actorRole: session.roles[0],
      action: stored ? "signature.saved" : "signature.designation_changed",
      entityType: "user",
      entityId: session.userId,
      after: { designation, replacedImage: Boolean(stored && current?.storageKey) },
    });
  });
}

/** Removes it from the account. Documents already signed keep theirs. */
export async function removeSignature(session: AuthenticatedSession) {
  await withTenant(session.organisationId, async (tx) => {
    await tx
      .update(users)
      .set({ signatureStorageKey: null, signatureMimeType: null, signatureUploadedAt: null })
      .where(eq(users.id, session.userId));
    await recordAudit(tx, {
      organisationId: session.organisationId,
      actorId: session.userId,
      actorRole: session.roles[0],
      action: "signature.removed",
      entityType: "user",
      entityId: session.userId,
    });
  });
}

/** The person's own signature image, for them to see. Nobody else's. */
export async function readMySignature(session: AuthenticatedSession) {
  const [row] = await withTenant(session.organisationId, (tx) =>
    tx
      .select({ key: users.signatureStorageKey, mimeType: users.signatureMimeType })
      .from(users)
      .where(eq(users.id, session.userId)),
  );
  if (!row?.key) throw new SignatureError("No signature.", "not_found");
  return { bytes: await getObject(row.key), mimeType: row.mimeType ?? "image/png", filename: "signature", safeToEmbed: true };
}
