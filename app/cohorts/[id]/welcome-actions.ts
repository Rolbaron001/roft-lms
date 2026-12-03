"use server";

import { revalidatePath } from "next/cache";
import { requirePermission, said } from "@/lib/request";
import { sendWelcome, WelcomeError } from "@/lib/welcome";
import { mailIsConfigured } from "@/lib/mail";
import { pendingEmails } from "@/lib/notifications";
import { deliverQueued } from "@/lib/outbox";
import { PermissionDeniedError } from "@/lib/rbac";

export type WelcomeState = { error?: string; notice?: string };

/** Sends the cohort's welcome to the ticked learners (job sheet D91). */
export async function sendWelcomeAction(_previous: WelcomeState, formData: FormData): Promise<WelcomeState> {
  const session = await requirePermission("enrolment:manage");
  const cohortId = String(formData.get("cohortId") ?? "");
  try {
    const sent = await sendWelcome(session, {
      cohortId,
      userIds: formData.getAll("userId").map(String),
      message: String(formData.get("message") ?? ""),
    });
    // Sent now rather than at the next run, so the learner has it while the
    // administrator is still on the page. Whatever fails here is retried by
    // the five-minute run.
    if (mailIsConfigured()) {
      await deliverQueued(await pendingEmails(200, ["cohort.welcome"])).catch((error: unknown) => {
        console.error("The welcome could not be sent at once; the next run retries it", error);
      });
    }
    revalidatePath(`/cohorts/${cohortId}`, "layout");
    return said({
      notice: sent === 1 ? "Sent to 1 learner." : `Sent to ${sent} learners.`,
    });
  } catch (error) {
    if (error instanceof WelcomeError) return said({ error: error.message });
    if (error instanceof PermissionDeniedError) return said({ error: "Your role does not allow that." });
    throw error;
  }
}
