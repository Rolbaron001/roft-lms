"use server";

import { currentTenant, said } from "@/lib/request";
import { setPasswordFromLink, WelcomeError } from "@/lib/welcome";
import { WeakPasswordError } from "@/lib/password";

export type SetPasswordState = { error?: string; done?: boolean };

/** Sets a password from the link in a welcome (job sheet D91). No sign-in needed: the link is the proof. */
export async function setPasswordAction(_previous: SetPasswordState, formData: FormData): Promise<SetPasswordState> {
  const tenant = await currentTenant();
  if (!tenant) return said({ error: "This address is not configured for an organisation." });
  const token = String(formData.get("token") ?? "");
  const password = String(formData.get("password") ?? "");
  if (password !== String(formData.get("confirm") ?? "")) return said({ error: "The two passwords are not the same." });
  try {
    await setPasswordFromLink(tenant.id, token, password);
    return said({ done: true });
  } catch (error) {
    if (error instanceof WelcomeError || error instanceof WeakPasswordError) return said({ error: error.message });
    throw error;
  }
}
