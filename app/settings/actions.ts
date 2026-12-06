"use server";

import { revalidatePath } from "next/cache";
import { requireSession, said } from "@/lib/request";
import { updateOwnBranding, setProviderDetails, setTenantClassroom, setTenantCombinedRoles, setTenantDateStyle, setTenantLeisaTarget, setTenantTimeZone } from "@/lib/provisioning";
import { FeedbackError, saveQuestionnaire } from "@/lib/feedback";
import { PreAssessmentError, saveChecklist } from "@/lib/pre-assessment";
import { modelsAvailableTo, setMyExtension } from "@/lib/extensions";
import { CaptureError, setNamingConvention } from "@/lib/capture";
import { PermissionDeniedError } from "@/lib/rbac";
import { isLiveClassMethod } from "@/lib/classroom-rules";
import { classesWithoutRoom } from "@/lib/classroom-capacity";

export type BrandingState = { error?: string; notice?: string };

export async function updateBrandingAction(
  _previous: BrandingState,
  formData: FormData,
): Promise<BrandingState> {
  const session = await requireSession();

  try {
    await updateOwnBranding(session, {
      displayName: String(formData.get("displayName") ?? ""),
      primaryColour: String(formData.get("primaryColour") ?? ""),
      accentColour: String(formData.get("accentColour") ?? ""),
      logoUrl: String(formData.get("logoUrl") ?? "") || undefined,
      signInGraphicUrl:
        String(formData.get("signInGraphicUrl") ?? "") || undefined,
      illustrationUrl:
        String(formData.get("illustrationUrl") ?? "") || undefined,
      strapline: String(formData.get("strapline") ?? "") || undefined,
      backgroundColour: String(formData.get("backgroundColour") ?? "").trim() || undefined,
      typeface: (String(formData.get("typeface") ?? "") || undefined) as never,
    });
  } catch (error) {
    if (error instanceof PermissionDeniedError) {
      return said({ error: "Your role does not allow that." });
    }
    if (error && typeof error === "object" && "issues" in error) {
      return said({
        error: (error as { issues: { message: string }[] }).issues
          .map((issue) => issue.message)
          .join(" "),
      });
    }
    console.error(error);
    return said({ error: "That could not be saved. Try again." });
  }

  // Branding shows in the header of every page, so refresh the whole tree.
  revalidatePath("/", "layout");
  return said({ notice: "Saved. Everyone sees it from their next page." });
}

export type NamingState = { error?: string; done?: string };

/**
 * Saves how this tenant's filenames are read.
 *
 * The codes arrive as two parallel lists, which is what a form of repeated
 * fields gives. Zipped back together here, and a row left blank is dropped
 * rather than rejected — an empty spare row is somebody having finished.
 */
export async function updateNamingAction(
  _previous: NamingState,
  formData: FormData,
): Promise<NamingState> {
  const session = await requireSession();

  const codes = formData.getAll("code").map(String);
  const meanings = formData.getAll("meaning").map(String);

  const artefactCodes: Record<string, string> = {};
  codes.forEach((code, index) => {
    const trimmed = code.trim().toUpperCase();
    const meaning = (meanings[index] ?? "").trim();
    if (trimmed && meaning) artefactCodes[trimmed] = meaning;
  });

  try {
    await setNamingConvention(session, {
      pattern: String(formData.get("pattern") ?? ""),
      artefactCodes,
      memorandumMarker: String(formData.get("memorandumMarker") ?? ""),
    });
  } catch (error) {
    if (error instanceof PermissionDeniedError) {
      return said({ error: "Your role does not allow that." });
    }
    if (error instanceof CaptureError) {
      return said({ error: error.message });
    }
    throw error;
  }

  revalidatePath("/settings");
  revalidatePath("/capture");
  return said({ done: "Saved. Uploads from now on are read this way." });
}

export type ClockState = { error?: string; notice?: string };

/**
 * Saves the provider's own clock.
 *
 * Separated from branding by permission as well as by form: somebody who can
 * change the logo should not be able to move every timetabled time in the
 * platform by two hours.
 */
export async function updateClockAction(
  _previous: ClockState,
  formData: FormData,
): Promise<ClockState> {
  const session = await requireSession();

  try {
    await setTenantTimeZone(session, String(formData.get("timezone") ?? ""));
  } catch (error) {
    if (error instanceof PermissionDeniedError) {
      return said({ error: "Your role does not allow that." });
    }
    if (error && typeof error === "object" && "issues" in error) {
      return said({
        error: (error as { issues: { message: string }[] }).issues
          .map((issue) => issue.message)
          .join(" "),
      });
    }
    console.error(error);
    return said({ error: "That could not be saved. Try again." });
  }

  // Times appear on the schedule, the register and the sitting, so refresh
  // the whole tree rather than guessing which pages show one.
  revalidatePath("/", "layout");
  return said({ notice: "Saved. Timetabled times now use this clock." });
}

/** Saves how dates are written (lib/date-format.ts). */
export async function updateDateStyleAction(_previous: ClockState, formData: FormData): Promise<ClockState> {
  const session = await requireSession();
  try {
    await setTenantDateStyle(session, String(formData.get("dateStyle") ?? ""));
  } catch (error) {
    if (error instanceof PermissionDeniedError) return said({ error: "Your role does not allow that." });
    if (error && typeof error === "object" && "issues" in error) {
      return said({ error: (error as { issues: { message: string }[] }).issues.map((issue) => issue.message).join(" ") });
    }
    console.error(error);
    return said({ error: "That could not be saved. Try again." });
  }
  // Dates appear on nearly every page.
  revalidatePath("/", "layout");
  return said({ notice: "Saved. Dates are now written this way throughout." });
}

/** Saves the provider's own programme feedback questions and scale (D20). */
export async function saveQuestionnaireAction(_previous: ClockState, formData: FormData): Promise<ClockState> {
  const session = await requireSession();
  let questions: { prompt: string; kind: "rating" | "text"; required: boolean }[] = [];
  try {
    questions = JSON.parse(String(formData.get("questions") ?? "[]"));
  } catch {
    return said({ error: "The questions could not be read. Try again." });
  }
  const scale = String(formData.get("scale") ?? "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  try {
    await saveQuestionnaire(session, { questions, scale });
  } catch (error) {
    if (error instanceof PermissionDeniedError) return said({ error: "Your role does not allow that." });
    if (error instanceof FeedbackError) return said({ error: error.message });
    if (error && typeof error === "object" && "issues" in error) {
      return said({ error: (error as { issues: { message: string }[] }).issues.map((issue) => issue.message).join(" ") });
    }
    console.error(error);
    return said({ error: "That could not be saved. Try again." });
  }
  revalidatePath("/settings");
  return said({ notice: "Saved. The next feedback form sent uses these questions." });
}

/** Saves the provider's pre-assessment checklist (D32). */
export async function savePreAssessmentAction(_previous: ClockState, formData: FormData): Promise<ClockState> {
  const session = await requireSession();
  let items: { title: string; detail: string }[] = [];
  try {
    items = JSON.parse(String(formData.get("items") ?? "[]"));
  } catch {
    return said({ error: "The statements could not be read. Try again." });
  }
  try {
    await saveChecklist(session, {
      enabled: formData.get("enabled") === "on",
      introduction: String(formData.get("introduction") ?? ""),
      items: items.map((item) => ({ title: String(item.title ?? ""), detail: String(item.detail ?? "") })),
      declaration: String(formData.get("declaration") ?? ""),
    });
  } catch (error) {
    if (error instanceof PermissionDeniedError) return said({ error: "Your role does not allow that." });
    if (error instanceof PreAssessmentError) return said({ error: error.message });
    throw error;
  }
  revalidatePath("/settings");
  return said({ notice: "Saved." });
}

/** Saves the provider's own LEISA target (D19). */
export async function updateLeisaTargetAction(_previous: ClockState, formData: FormData): Promise<ClockState> {
  const session = await requireSession();
  const typed = String(formData.get("hours") ?? "").trim();
  try {
    await setTenantLeisaTarget(session, typed === "" ? null : Number(typed));
  } catch (error) {
    if (error instanceof PermissionDeniedError) return said({ error: "Your role does not allow that." });
    if (error && typeof error === "object" && "issues" in error) {
      return said({ error: (error as { issues: { message: string }[] }).issues.map((issue) => issue.message).join(" ") });
    }
    console.error(error);
    return said({ error: "That could not be saved. Try again." });
  }
  revalidatePath("/cohorts", "layout");
  return said({ notice: typed === "" ? "Saved. Only the regulator's limit is shown." : "Saved. Each cohort's LEISA now shows your target beside the regulator's limit." });
}

/** The provider's statutory details: accreditation, quality partner, ward, address. */
export async function updateProviderDetailsAction(_previous: ClockState, formData: FormData): Promise<ClockState> {
  const session = await requireSession();
  const text = (name: string) => String(formData.get(name) ?? "");
  try {
    await setProviderDetails(session, {
      accreditationNumber: text("accreditationNumber"),
      qualityAssurancePartner: text("qualityAssurancePartner"),
      wardCode: text("wardCode"),
      physicalAddress: {
        line1: text("line1"),
        line2: text("line2"),
        city: text("city"),
        province: text("province"),
        postalCode: text("postalCode"),
      },
    });
  } catch (error) {
    if (error instanceof PermissionDeniedError) return said({ error: "Your role does not allow that." });
    if (error && typeof error === "object" && "issues" in error) {
      return said({ error: (error as { issues: { message: string }[] }).issues.map((issue) => issue.message).join(" ") });
    }
    console.error(error);
    return said({ error: "That could not be saved. Try again." });
  }
  revalidatePath("/", "layout");
  return said({ notice: "Saved. Statutory returns and the LEISA now use these details." });
}

/** The LMS classroom's settings (job sheet D41). */
export async function updateClassroomAction(_previous: ClockState, formData: FormData): Promise<ClockState> {
  const session = await requireSession();
  const method = String(formData.get("method") ?? "");
  if (!isLiveClassMethod(method)) return said({ error: "Choose how your live classes are held." });
  let withoutRoom = 0;
  try {
    await setTenantClassroom(session, {
      method,
      cameras: formData.get("cameras") === "video",
      presentPercent: Number(String(formData.get("presentPercent") ?? "").trim()),
      attendanceTarget: String(formData.get("attendanceTarget") ?? "").trim() === "" ? null : Number(String(formData.get("attendanceTarget")).trim()),
      transcribe: formData.get("transcribe") === "on",
    });
    if (method === "lms_classroom") withoutRoom = (await classesWithoutRoom(session.organisationId)).length;
  } catch (error) {
    if (error instanceof PermissionDeniedError) return said({ error: "Your role does not allow that." });
    if (error && typeof error === "object" && "issues" in error) {
      return said({ error: (error as { issues: { message: string }[] }).issues.map((issue) => issue.message).join(" ") });
    }
    console.error(error);
    return said({ error: "That could not be saved. Try again." });
  }
  revalidatePath("/", "layout");
  if (method !== "lms_classroom") return said({ notice: "Saved. Online sessions are held at the meeting link on each session." });
  return said({
    notice: withoutRoom
      ? `Saved. Online sessions without an outside meeting link are now held in the LMS classroom. It has no room for ${withoutRoom} of them: they are listed above.`
      : "Saved. Online sessions without an outside meeting link are now held in the LMS classroom.",
  });
}

/** Facilitator and assessor as one role (D50). */
export async function updateCombinedRolesAction(_previous: ClockState, formData: FormData): Promise<ClockState> {
  const session = await requireSession();
  const combined = formData.get("combined") === "on";
  let granted = 0;
  try {
    ({ granted } = await setTenantCombinedRoles(session, combined));
  } catch (error) {
    if (error instanceof PermissionDeniedError) return said({ error: "Your role does not allow that." });
    console.error(error);
    return said({ error: "That could not be saved. Try again." });
  }
  revalidatePath("/", "layout");
  if (!combined) return said({ notice: "Saved. Facilitator and Assessor are shown as two roles." });
  return said({
    notice: granted
      ? `Saved. Facilitator and Assessor are one role, Facilitator / Assessor. ${granted} ${granted === 1 ? "person was" : "people were"} given the other half of the role.`
      : "Saved. Facilitator and Assessor are one role, Facilitator / Assessor.",
  });
}

export type ExtensionState = { error?: string; notice?: string };

/**
 * One person switching their own AI extension on or off.
 *
 * Against their own profile, under a permission every member of the provider's
 * staff holds rather than the administrator's. What it then lets them do is
 * bounded by their role exactly as everything else is - an assessor with an
 * extension can do assessor things faster, and nothing more.
 */
export type ModelListState = { models?: string[]; error?: string };

/**
 * Asks the provider what this person's own credential can reach.
 *
 * Its own action rather than part of saving, because it is a question and not
 * a change: it writes nothing, and somebody who asks it and dislikes the
 * answer has altered nothing.
 */
export async function listExtensionModelsAction(): Promise<ModelListState> {
  const session = await requireSession();

  try {
    const { models, error } = await modelsAvailableTo(session);
    return said(error ? { error } : { models });
  } catch (error) {
    if (error instanceof PermissionDeniedError) {
      return said({ error: "Your role does not include model assistance." });
    }
    return said({
      error:
        error instanceof Error
          ? error.message
          : "The provider could not be asked for its models.",
    });
  }
}

export async function updateMyExtensionAction(
  _previous: ExtensionState,
  formData: FormData,
): Promise<ExtensionState> {
  const session = await requireSession();

  try {
    const forget = formData.get("intent") === "forget";

    await setMyExtension(session, {
      available: !forget && formData.get("available") === "on",
      provider: String(formData.get("provider") ?? "") || null,
      model: String(formData.get("model") ?? "").trim() || null,
      // An empty box means "leave the stored one alone", not "clear it".
      // Discarding is its own button, because a token nobody meant to remove is
      // a person locked out of their own work with nothing to show why.
      token: String(formData.get("token") ?? "").trim() || null,
      forget,
    });

    if (forget) {
      revalidatePath("/settings");
      return said({ notice: "Token discarded." });
    }
  } catch (error) {
    if (error instanceof PermissionDeniedError) {
      return said({
        error:
          "Your role does not include model assistance.",
      });
    }
    console.error(error);
    return said({
      error:
        error instanceof Error
          ? error.message
          : "That could not be saved. Try again.",
    });
  }

  // The extension changes what many pages offer, and which ones is not
  // knowable from here.
  revalidatePath("/", "layout");
  return said({
    notice:
      "Saved. It is available but off. Use the AI switch at the top of any page to switch it on.",
  });
}
