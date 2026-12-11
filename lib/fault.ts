import { randomBytes } from "node:crypto";

/**
 * A fault the person on screen cannot put right themselves (job sheet D129;
 * Roland, 11 December 2026): "They need to know what is wrong."
 *
 * Until now an unexpected failure said "That could not be saved. Try again."
 * and wrote the cause to the server log, where nobody on the provider's side
 * could see it. Now the message says, in plain words, what kind of fault it
 * was, that it needs IT support, and gives a reference. The same reference
 * opens the server log entry, so IT support can find the cause at once.
 *
 * A refusal the person can act on (a missing field, a role that does not
 * allow it) is not a fault and never comes here.
 */

/** A short reference, easy to read out over the telephone: `F-7K2Q9D`. */
export function faultReference(): string {
  const alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
  const bytes = randomBytes(6);
  return `F-${Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join("")}`;
}

function codeOf(error: unknown): string {
  if (!error || typeof error !== "object") return "";
  const own = (error as { code?: unknown }).code;
  if (typeof own === "string") return own;
  const cause = (error as { cause?: unknown }).cause;
  return cause && cause !== error ? codeOf(cause) : "";
}

/** What went wrong, in words for the person on screen rather than for IT. */
export function faultSummary(error: unknown): string {
  const code = codeOf(error);
  const message = error instanceof Error ? error.message : String(error ?? "");
  if (code === "ECONNREFUSED" || code === "57P01" || code === "53300" || /connect|terminat/i.test(message)) {
    return "the database did not answer";
  }
  if (code === "ENOSPC" || code === "53100") return "the server has run out of storage space";
  if (code === "ETIMEDOUT" || code === "57014" || /timed? ?out/i.test(message)) return "the server took too long to answer";
  if (code === "ENOENT") return "a file the platform needs could not be found";
  if (code === "EACCES" || code === "EPERM") return "the server refused access to a file it needs";
  return "the platform met a fault it could not handle";
}

/**
 * Writes the fault to the server log under a new reference and returns the
 * message for the screen. `what` is the action that failed: "saved",
 * "submitted", "opened".
 */
export function unexpected(error: unknown, what = "saved"): string {
  const reference = faultReference();
  const summary = faultSummary(error);
  console.error(`fault ${reference}`, error);
  return `That could not be ${what}: ${summary}. Try once more. If it fails again, ask your IT support for help and give them reference ${reference}.`;
}
