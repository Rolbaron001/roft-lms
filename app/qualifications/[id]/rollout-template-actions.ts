"use server";

import { revalidatePath } from "next/cache";
import { requireSession, said } from "@/lib/request";
import { readRollout } from "@/lib/rollout-import";
import { anchorOf, templateGaps } from "@/lib/rollout-template-shape";
import { contentOf, saveTemplateForQualification } from "@/lib/rollout-templates";
import { PermissionDeniedError } from "@/lib/rbac";

export type QualificationTemplateState = {
  error?: string;
  done?: string;
  /** What was read, for checking before it is kept. */
  preview?: { classes: number; firstDate: string | null; workbooks: number; summatives: number; gaps: string[] };
};

/**
 * A roll-out schedule kept as the qualification's template (D95, Roland, 3
 * December 2026). The first press shows what was read; "save" keeps it.
 */
export async function qualificationTemplateAction(_previous: QualificationTemplateState, formData: FormData): Promise<QualificationTemplateState> {
  const session = await requireSession();
  const qualificationId = String(formData.get("qualificationId") ?? "");
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return said({ error: "Choose the roll-out spreadsheet first." });
  try {
    const parsed = readRollout(new Uint8Array(await file.arrayBuffer()));
    if (formData.get("mode") === "save") {
      const kept = await saveTemplateForQualification(session, qualificationId, parsed, file.name);
      revalidatePath(`/qualifications/${qualificationId}`);
      return said({
        done: kept.gaps.length
          ? `Kept as this qualification's roll-out template, with ${kept.gaps.length} gaps named below. New cohorts can be drafted from it.`
          : "Kept as this qualification's roll-out template. New cohorts can be drafted from it.",
      });
    }
    const content = contentOf(parsed);
    return said({
      preview: {
        classes: content.rows.length,
        firstDate: anchorOf(content),
        workbooks: new Set([...content.handouts.map(([key]) => key), ...content.submissions.map(([key]) => key)]).size,
        summatives: content.summatives.length,
        gaps: templateGaps(content),
      },
    });
  } catch (error) {
    if (error instanceof PermissionDeniedError) return said({ error: error.message });
    if (error instanceof Error && /roll-out|No such qualification/.test(error.message)) return said({ error: error.message });
    throw error;
  }
}
