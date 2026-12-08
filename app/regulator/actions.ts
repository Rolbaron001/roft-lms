"use server";

import { revalidatePath } from "next/cache";
import { requirePermission, said } from "@/lib/request";
import { PermissionDeniedError } from "@/lib/rbac";
import { addRegulatorDocuments, RegulatorLibraryError } from "@/lib/regulator-library";
import { REGULATOR_KINDS, type RegulatorKind } from "@/lib/regulator-catalogue";

export type RegulatorActionState = { error?: string; notice?: string; unknown?: string[] };

/**
 * The platform owner adds documents to the regulator library: several files
 * at once, each described from the catalogue where it is known. One chosen
 * file may replace an edition already held.
 */
export async function addRegulatorDocumentsAction(
  _previous: RegulatorActionState,
  formData: FormData,
): Promise<RegulatorActionState> {
  const session = await requirePermission("platform:manage_tenants");

  const files = formData.getAll("files").filter((file): file is File => file instanceof File && file.size > 0);
  if (files.length === 0) return said({ error: "Choose one or more files." });

  const supersedesId = String(formData.get("supersedesId") ?? "").trim() || undefined;
  if (supersedesId && files.length > 1) {
    return said({ error: "Choose one file to replace an edition with." });
  }
  const kindField = String(formData.get("kind") ?? "").trim();
  const kind = (REGULATOR_KINDS as readonly string[]).includes(kindField) ? (kindField as RegulatorKind) : undefined;
  const title = String(formData.get("title") ?? "").trim() || undefined;

  try {
    const results = await addRegulatorDocuments(
      session,
      await Promise.all(
        files.map(async (file) => ({
          filename: file.name,
          bytes: new Uint8Array(await file.arrayBuffer()),
          kind,
          title: files.length === 1 ? title : undefined,
          supersedesId,
        })),
      ),
    );
    revalidatePath("/regulator");
    const added = results.filter((result) => result.outcome === "added");
    const held = results.filter((result) => result.outcome === "already_held").length;
    const skipped = results.filter((result) => result.outcome === "skipped").length;
    const unknown = added.filter((result) => result.outcome === "added" && !result.fromCatalogue).map((result) => result.title);
    const parts = [`${added.length} added`];
    if (held) parts.push(`${held} already held`);
    if (skipped) parts.push(`${skipped} not documents, skipped`);
    return said({ notice: `${parts.join("; ")}.`, unknown });
  } catch (error) {
    if (error instanceof RegulatorLibraryError) return said({ error: error.message });
    if (error instanceof PermissionDeniedError) return said({ error: "Only the platform owner can do that." });
    console.error(error);
    return said({ error: "That could not be saved. Try again." });
  }
}
