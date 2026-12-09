"use server";

import { revalidatePath } from "next/cache";
import { requireSession, said } from "@/lib/request";
import { releaseStatementOfResults, revokeStatementOfResults, StatementError } from "@/lib/statement-of-results";
import { PermissionDeniedError } from "@/lib/rbac";

export type WithdrawState = { error?: string; notice?: string };

/**
 * Withdrawing a Statement of Results.
 *
 * The reason is required and it is not paperwork. An assessment centre may
 * already hold a copy of this document, and somebody will eventually ask
 * whether it is still valid; "withdrawn on this date because the workplace
 * logbook was signed in error" is an answer, and a bare "withdrawn" is not.
 *
 * Nothing is deleted. The statement keeps its reference and its verification
 * page keeps working, saying plainly that it was withdrawn.
 */
export async function withdrawStatementAction(
  _previous: WithdrawState,
  formData: FormData,
): Promise<WithdrawState> {
  const session = await requireSession();
  const id = String(formData.get("statementId") ?? "");

  try {
    await revokeStatementOfResults(
      session,
      id,
      String(formData.get("reason") ?? ""),
    );
  } catch (error) {
    if (error instanceof PermissionDeniedError) {
      return said({
        error:
          "Your role does not include withdrawing a Statement of Results.",
      });
    }
    return said({
      error:
        error instanceof Error ? error.message : "That could not be withdrawn.",
    });
  }

  revalidatePath(`/statements/${id}`);
  revalidatePath("/readiness");
  return said({ notice: "Withdrawn. The reference shows that it is withdrawn." });
}

export type ReleaseState = { error?: string; noSignature?: boolean };

/** Checked and signed: the statement goes to the learner (D108). */
export async function releaseStatementAction(_previous: ReleaseState, formData: FormData): Promise<ReleaseState> {
  const session = await requireSession();
  const id = String(formData.get("statementId") ?? "");
  try {
    await releaseStatementOfResults(session, id, formData.get("checked") === "on");
  } catch (error) {
    if (error instanceof PermissionDeniedError) {
      return said({ error: "Your role does not include releasing a Statement of Results." });
    }
    if (error instanceof StatementError) {
      return { ...(await said({ error: error.message })), noSignature: error.code === "no_signature" };
    }
    throw error;
  }
  revalidatePath(`/statements/${id}`);
  revalidatePath("/statements");
  revalidatePath("/readiness");
  return {};
}
