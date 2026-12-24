"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireSession } from "@/lib/request";
import { approveStudyUnits, checkStudio, choosePart, createProject, recallFromLms, sendToLms, signOffProgramme, startStudio, stopStudio, StudioAccessError, StudioError, updateBrief, type StudioSettings } from "@/lib/studio/projects";
import { StudioSourceError } from "@/lib/studio/sources";
import { IngestError } from "@/lib/folder-import";
import { PermissionDeniedError } from "@/lib/rbac";
import { unexpected } from "@/lib/fault";

/**
 * The programme studio's actions (job sheet D133). Who may use them is
 * checked in lib/studio/projects.ts: the person's own grant, not a role.
 */

export type StudioActionState = { error?: string; done?: string };

const text = (formData: FormData, name: string) => String(formData.get(name) ?? "").trim();

function failed(error: unknown): StudioActionState {
  if (error instanceof StudioError || error instanceof StudioSourceError || error instanceof StudioAccessError || error instanceof IngestError || error instanceof PermissionDeniedError) {
    return { error: error.message };
  }
  return { error: unexpected(error) };
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** A week before the first lecture, as an ISO date; empty if the first lecture is not a date. */
function inductionBefore(firstLecture: string): string {
  if (!ISO.test(firstLecture)) return "";
  const d = new Date(`${firstLecture}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 7);
  return d.toISOString().slice(0, 10);
}
const TIME = /^\d{2}:\d{2}$/;

export async function createProjectAction(_: StudioActionState, formData: FormData): Promise<StudioActionState> {
  const session = await requireSession();
  let id: string;
  try {
    const files = formData.getAll("documents").filter((f): f is File => f instanceof File && f.size > 0);
    if (files.length < 2) return { error: "Choose the qualification document, the curriculum document and the assessment specification." };
    const uploads = await Promise.all(files.map(async (f) => ({ filename: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })));
    const settings: StudioSettings = {
      prefix: text(formData, "prefix") || "CF",
      brief: text(formData, "brief").slice(0, 6000) || undefined,
      year: Number(text(formData, "year")) || new Date().getFullYear(),
      // The induction date cannot be known while a programme is designed
      // (Roland, 19 December 2026): the sample schedule puts it on the lecture
      // day a week before the first lecture. The cohort's own dates are set in the LMS.
      induction: inductionBefore(text(formData, "firstLecture")),
      inductionStart: text(formData, "lectureStart") || "18:30",
      inductionEnd: text(formData, "inductionEnd") || "19:30",
      firstLecture: text(formData, "firstLecture"),
      weekday: Number(text(formData, "weekday") || 3),
      perMonth: Number(text(formData, "perMonth") || 3),
      lectureStart: text(formData, "lectureStart") || "18:30",
      lectureEnd: text(formData, "lectureEnd") || "20:30",
      summativeEnd: text(formData, "summativeEnd") || "21:30",
      moderationDays: Number(text(formData, "moderationDays") || 21),
      eisaPreparation: Number(text(formData, "eisaPreparation") || 3),
    };
    if (!ISO.test(settings.firstLecture)) return { error: "Enter the first lecture date." };
    if (![settings.lectureStart, settings.lectureEnd, settings.summativeEnd, settings.inductionEnd].every((t) => TIME.test(t))) return { error: "Enter the times as 18:30." };
    id = await createProject(session, uploads, settings);
  } catch (error) {
    return failed(error);
  }
  redirect(`/studio/${id}`);
}

export async function choosePartAction(_: StudioActionState, formData: FormData): Promise<StudioActionState> {
  const session = await requireSession();
  const id = text(formData, "projectId");
  const programme = text(formData, "programme");
  if (!programme) return { error: "Choose the programme to build." };
  try {
    await choosePart(session, id, programme === "whole" ? "whole" : { number: Number(programme), saqaId: text(formData, `saqaId-${programme}`), title: text(formData, `title-${programme}`) || undefined });
  } catch (error) {
    return failed(error);
  }
  revalidatePath(`/studio/${id}`);
  return { done: "Saved." };
}

export async function proposeUnitsAction(_: StudioActionState, formData: FormData): Promise<StudioActionState> {
  const session = await requireSession();
  const id = text(formData, "projectId");
  const note = text(formData, "note");
  try {
    await startStudio(session, id, "units", { "study-units": note || "Propose the study units again." });
  } catch (error) {
    return failed(error);
  }
  revalidatePath(`/studio/${id}`);
  return { done: "Proposing the study units. This page shows them when they are ready." };
}

export async function approveUnitsAction(_: StudioActionState, formData: FormData): Promise<StudioActionState> {
  const session = await requireSession();
  const id = text(formData, "projectId");
  try {
    await approveStudyUnits(session, id);
  } catch (error) {
    return failed(error);
  }
  revalidatePath(`/studio/${id}`);
  return { done: "Approved." };
}

export async function buildAction(_: StudioActionState, formData: FormData): Promise<StudioActionState> {
  const session = await requireSession();
  const id = text(formData, "projectId");
  try {
    await startStudio(session, id, "build");
  } catch (error) {
    return failed(error);
  }
  revalidatePath(`/studio/${id}`);
  return { done: "Building. Documents already written are kept; the rest are written now. It carries on after you sign out, until it is finished or you press Stop." };
}

/** Stops the work, also while it waits for the token allowance (23 December 2026). */
export async function stopAction(_: StudioActionState, formData: FormData): Promise<StudioActionState> {
  const session = await requireSession();
  const id = text(formData, "projectId");
  try {
    await stopStudio(session, id);
  } catch (error) {
    return failed(error);
  }
  revalidatePath(`/studio/${id}`);
  return { done: "Stopped. What is written is kept." };
}

/** The Studio's check on its own (D148): no AI, so no tokens. */
export async function checkAction(_: StudioActionState, formData: FormData): Promise<StudioActionState> {
  const session = await requireSession();
  const id = text(formData, "projectId");
  try {
    const check = await checkStudio(session, id);
    revalidatePath(`/studio/${id}`);
    return { done: check.blocking.length ? "Checked: something needs putting right; see the report." : "Checked. The report is below." };
  } catch (error) {
    return failed(error);
  }
}

export async function rewriteAction(_: StudioActionState, formData: FormData): Promise<StudioActionState> {
  const session = await requireSession();
  const id = text(formData, "projectId");
  const key = text(formData, "key");
  const note = text(formData, "note");
  if (!key) return { error: "Choose the document to write again." };
  if (!note) return { error: "Say what should change." };
  try {
    await startStudio(session, id, "build", { [key]: note });
  } catch (error) {
    return failed(error);
  }
  revalidatePath(`/studio/${id}`);
  return { done: "Writing it again. The documents are rebuilt when it is done." };
}

/** The quality sign-off: the built programme is approved for the LMS (20 December 2026). */
export async function signOffAction(_: StudioActionState, formData: FormData): Promise<StudioActionState> {
  const session = await requireSession();
  const id = text(formData, "projectId");
  try {
    await signOffProgramme(session, id);
  } catch (error) {
    return failed(error);
  }
  revalidatePath(`/studio/${id}`);
  revalidatePath("/studio");
  revalidatePath("/qualifications");
  return { done: "Approved. The programme has been transferred to the LMS and waits under New qualification." };
}

export async function recallAction(_: StudioActionState, formData: FormData): Promise<StudioActionState> {
  const session = await requireSession();
  const id = text(formData, "projectId");
  try {
    await recallFromLms(session, id);
  } catch (error) {
    return failed(error);
  }
  revalidatePath(`/studio/${id}`);
  revalidatePath("/studio");
  revalidatePath("/qualifications");
  return { done: "Recalled. Approve the study units again, then build." };
}

export async function briefAction(_: StudioActionState, formData: FormData): Promise<StudioActionState> {
  const session = await requireSession();
  const id = text(formData, "projectId");
  try {
    await updateBrief(session, id, text(formData, "brief"));
  } catch (error) {
    return failed(error);
  }
  revalidatePath(`/studio/${id}`);
  return { done: "Saved. Documents written from now on follow it." };
}

export async function sendAction(_: StudioActionState, formData: FormData): Promise<StudioActionState> {
  const session = await requireSession();
  const id = text(formData, "projectId");
  let jobId: string;
  try {
    jobId = await sendToLms(session, id);
  } catch (error) {
    return failed(error);
  }
  redirect(`/imports/${jobId}`);
}
