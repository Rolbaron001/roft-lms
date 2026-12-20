/**
 * The quality sign-off of a built programme (Roland, 20 December 2026: "there
 * is supposed to be an approval step between Programme Built and Transfer to
 * the LMS. The transfer is not an automatic step. A quality checker (in this
 * case Heidi) must check the content"). Imports nothing, so a page, the
 * studio's steps and the server all ask the same question.
 */

/**
 * Signed off for the LMS. A programme sent before the sign-off existed (it
 * has an upload) counts as signed off: it was handed over by hand then.
 */
export function signedOff(p: { signedOffAt: Date | null; ingestJobId: string | null }): boolean {
  return !!p.signedOffAt || !!p.ingestJobId;
}

/** Why a signed-off programme cannot be changed in the studio, and what to do instead. */
export const LOCKED =
  "The programme has been approved and transferred to the LMS, so it cannot be changed here. Recall it from the LMS first; it goes back to approving the study units and building again.";
