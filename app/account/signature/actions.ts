"use server";

import { revalidatePath } from "next/cache";
import { requireSession, said } from "@/lib/request";
import { removeSignature, saveSignature, SignatureError } from "@/lib/signatures";

export type SignatureState = { error?: string; notice?: string };

/** Setting or replacing your own signature (D109). */
export async function saveSignatureAction(_previous: SignatureState, formData: FormData): Promise<SignatureState> {
  const session = await requireSession();
  const file = formData.get("image");
  const bytes = file instanceof File && file.size > 0 ? new Uint8Array(await file.arrayBuffer()) : null;
  try {
    await saveSignature(session, { bytes, designation: String(formData.get("designation") ?? "") });
  } catch (error) {
    if (error instanceof SignatureError) return said({ error: error.message });
    throw error;
  }
  revalidatePath("/account/signature");
  return said({ notice: "Signature saved." });
}

export async function removeSignatureAction(): Promise<SignatureState> {
  const session = await requireSession();
  await removeSignature(session);
  revalidatePath("/account/signature");
  return said({ notice: "Signature removed." });
}
