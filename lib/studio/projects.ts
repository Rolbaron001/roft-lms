import { and, asc, desc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import JSZip from "jszip";
import { withPlatformScope, withTenant } from "@/db/client";
import { aiImportJobs, aiRuns, studioAnswers, studioFiles, studioProjects, users } from "@/db/schema";

/** The approver's name, for "Approved by". */
const approverName = sql<string | null>`${users.firstName} || ' ' || ${users.lastName}`;
/** Who signed the built programme off for the LMS (20 December 2026). */
const signer = alias(users, "signer");
const signerName = sql<string | null>`${signer.firstName} || ' ' || ${signer.lastName}`;
import { buildStorageKey, getObject, hashBytes, putObject } from "../storage";
import { runExtension, extensionState } from "../extensions";
import { holidayDates } from "../public-holidays";
import { ingestUpload } from "../folder-import";
import { recordAudit } from "../audit";
import { documentLook } from "../document-look";
import type { AuthenticatedSession } from "../session";
import { afterCriteria, buildProgramme, expectedAnswers, measureGaps, readMissing, StudioNoAiError, StudioPausedError, studyUnitsFor, type Ask, type BuildInput, type Store } from "./build";
import { correctFromDocuments, criteriaBlock, runCheck, writingStatus, type StudioCheck } from "./check";
import { readProgrammeSources, type PartChoice } from "./sources";
import { describeScan, readScans } from "../document-scans";
import { REPLY_ONLY, RESEARCH_REPLY, STUDIO_MAX_OUTPUT } from "./ask";
import { minutesLeft, RETRY_FAULT, USUAL_SECONDS } from "./clock";
import { checkStudyUnits } from "./plan";
import { needsPartChoice, studyUnitsSchema, type ProgrammeSource, type StudyUnitPlan } from "./model";
import type { Look } from "./ooxml";
import { LOCKED, signedOff } from "./signoff";

/**
 * The programme studio's projects, for the one person granted it.
 *
 * Everything here refuses anybody without the grant (`users.programmeStudio`),
 * whatever their roles, and the pages answer "not found" rather than "not
 * allowed", so the studio is not visible by its absence either.
 */

export class StudioAccessError extends Error {}
export class StudioError extends Error {}

export function hasStudio(session: AuthenticatedSession): boolean {
  return session.programmeStudio === true && !session.viewAs;
}

function assertStudio(session: AuthenticatedSession) {
  if (!hasStudio(session)) throw new StudioAccessError("Not found.");
}

export type StudioSettings = {
  prefix: string;
  /**
   * The instructional designer's brief: how to approach this programme and the
   * standards its handbook draws on. Optional; programmes started before 19
   * December 2026 have none. (Their settings may still hold a cohort name,
   * which is no longer asked for: cohorts are made in the LMS.)
   */
  brief?: string;
  year: number;
  induction: string;
  firstLecture: string;
  weekday: number;
  perMonth: number;
  lectureStart: string;
  lectureEnd: string;
  summativeEnd: string;
  inductionStart: string;
  inductionEnd: string;
  moderationDays: number;
  eisaPreparation: number;
};

/**
 * Everyone granted the studio in an organisation sees the same programmes:
 * the instructional designer who builds them and the subject-matter expert
 * who signs them off (Roland, 15 December 2026). The grant is the boundary;
 * the tenant's row-level security is the other.
 */
export async function listProjects(session: AuthenticatedSession) {
  assertStudio(session);
  return withTenant(session.organisationId, async (tx) => {
    const rows = await tx
      .select({ project: studioProjects, approvedBy: approverName, signedOffBy: signerName })
      .from(studioProjects)
      .leftJoin(users, eq(users.id, studioProjects.approvedById))
      .leftJoin(signer, eq(signer.id, studioProjects.signedOffById))
      .orderBy(desc(studioProjects.createdAt));
    // What each one's last check found still to write, so the list never calls a part-built programme finished.
    const checks = rows.length
      ? await tx.select({ projectId: studioAnswers.projectId, value: studioAnswers.value }).from(studioAnswers).where(and(eq(studioAnswers.key, "check"), inArray(studioAnswers.projectId, rows.map((r) => r.project.id))))
      : [];
    const left = new Map(checks.map((c) => [c.projectId, piecesLeft(c.value as StudioCheck)]));
    return rows.map((r) => ({ ...r.project, approvedBy: r.approvedBy, signedOffBy: r.signedOffBy, stillToWrite: left.get(r.project.id) ?? 0 }));
  });
}

/** What Continue still has to do: pieces not written, and written ones with gaps it goes back to. */
export function piecesLeft(check: Pick<StudioCheck, "written" | "repairs"> | null | undefined): number {
  return (check?.written ?? []).reduce((a, w) => a + w.total - w.done, 0) + (check?.repairs ?? 0);
}

/** Changes the programme's brief; what is written from now on follows it, what is written already stays until it is written again. */
export async function updateBrief(session: AuthenticatedSession, id: string, brief: string) {
  assertStudio(session);
  await withTenant(session.organisationId, async (tx) => {
    const [row] = await tx.select({ settings: studioProjects.settings }).from(studioProjects).where(eq(studioProjects.id, id)).limit(1);
    if (!row) throw new StudioError("That project was not found.");
    const settings = { ...(row.settings as StudioSettings), brief: brief.trim().slice(0, 6000) || undefined };
    await tx.update(studioProjects).set({ settings, updatedAt: new Date() }).where(eq(studioProjects.id, id));
  });
}

export async function getProject(session: AuthenticatedSession, id: string) {
  assertStudio(session);
  return withTenant(session.organisationId, async (tx) => {
    const [row] = await tx
      .select({ project: studioProjects, approvedBy: approverName, signedOffBy: signerName })
      .from(studioProjects)
      .leftJoin(users, eq(users.id, studioProjects.approvedById))
      .leftJoin(signer, eq(signer.id, studioProjects.signedOffById))
      .where(eq(studioProjects.id, id))
      .limit(1);
    if (!row) return null;
    const project = { ...row.project, approvedBy: row.approvedBy, signedOffBy: row.signedOffBy };
    const files = await tx.select().from(studioFiles).where(eq(studioFiles.projectId, id)).orderBy(asc(studioFiles.path));
    const [units] = await tx.select().from(studioAnswers).where(and(eq(studioAnswers.projectId, id), eq(studioAnswers.key, "study-units"))).limit(1);
    const plan = units ? studyUnitsSchema.safeParse(units.value) : null;
    const [checkRow] = await tx.select({ value: studioAnswers.value }).from(studioAnswers).where(and(eq(studioAnswers.projectId, id), eq(studioAnswers.key, "check"))).limit(1);
    // Once sent and the import finished, the programme's files are the LMS's
    // (D138): the studio points there rather than keep a second copy to correct.
    const [sent] = project.ingestJobId
      ? await tx.select({ qualificationId: aiImportJobs.qualificationId, status: aiImportJobs.status }).from(aiImportJobs).where(eq(aiImportJobs.id, project.ingestJobId)).limit(1)
      : [];
    // What is written is counted now, not taken from the last check: during a
    // build the check is hours old (101321, 21 December 2026: "3 of 141" above
    // a table that still said 0). Only the keys are read, never the documents.
    let check = (checkRow?.value as StudioCheck | undefined) ?? null;
    let remaining: string[] = [];
    if (plan?.success) {
      const keys = new Set((await tx.select({ key: studioAnswers.key }).from(studioAnswers).where(eq(studioAnswers.projectId, id))).map((k) => k.key));
      const expected = expectedAnswers(project.source as ProgrammeSource, plan.data, scheduleRules(project.settings as StudioSettings), keys);
      remaining = expected.filter((key) => !keys.has(key) && !keys.has(`${key}.checked`));
      if (check) check = { ...check, written: writingStatus(expected, new Map([...keys].map((k) => [k, true]))).written, countedAt: new Date().toISOString() };
    }
    // Who the run in progress belongs to, for "started by".
    const [runBy] = project.runById ? await tx.select({ name: approverName }).from(users).where(eq(users.id, project.runById)).limit(1) : [];
    return { project, files, plan: plan?.success ? plan.data : null, check, remaining, runBy: runBy?.name ?? null, qualificationId: sent?.qualificationId ?? null, importStatus: sent?.status ?? null };
  });
}

/** A new project: the regulator documents stored and read by rules. No model yet. */
export async function createProject(session: AuthenticatedSession, uploads: { filename: string; bytes: Uint8Array }[], settings: StudioSettings): Promise<string> {
  assertStudio(session);
  // A scanned document is transcribed first; one that could not be read yet
  // stops here, saying what to do, rather than building without it.
  const scans = await readScans(session, uploads);
  const unreadable = scans.filter((scan) => scan.problem);
  if (unreadable.length > 0) throw new StudioError(unreadable.map(describeScan).join(" "));
  const source = await readProgrammeSources(uploads);
  source.notes.push(...scans.map(describeScan));
  return withTenant(session.organisationId, async (tx) => {
    const [project] = await tx
      .insert(studioProjects)
      .values({
        organisationId: session.organisationId,
        title: source.title || uploads[0].filename,
        saqaId: source.saqaId || null,
        status: "units",
        source,
        settings,
        createdById: session.userId,
      })
      .returning({ id: studioProjects.id });
    for (const upload of uploads) {
      const key = buildStorageKey(session.organisationId, `studio-${project.id}`, upload.filename, "programme");
      const stored = await putObject(key, upload.bytes);
      await tx.insert(studioFiles).values({ organisationId: session.organisationId, projectId: project.id, kind: "source", path: upload.filename, storageKey: key, sizeBytes: stored.sizeBytes });
    }
    return project.id;
  });
}

/**
 * Which programme the documents are for: the whole qualification or one of the
 * part qualifications they set out (D165). The documents are read again for
 * the choice. Only before the study units are proposed: everything after
 * follows from it.
 */
export async function choosePart(session: AuthenticatedSession, id: string, choice: PartChoice | "whole"): Promise<void> {
  assertStudio(session);
  const found = await getProject(session, id);
  if (!found) throw new StudioError("That project was not found.");
  if (found.plan || found.project.approvedAt || running.has(id)) throw new StudioError("The study units have been proposed already. To build another programme from these documents, start a new one.");
  const held = found.project.source as ProgrammeSource;
  if (!held.parts?.length && held.partChoice === undefined) throw new StudioError("These documents set out no part qualification.");
  const uploads = await Promise.all(found.files.filter((f) => f.kind === "source").map(async (f) => ({ filename: f.path, bytes: await getObject(f.storageKey) })));
  // A scan is found as it was read the first time, at no cost.
  const scans = await readScans(session, uploads);
  let source: ProgrammeSource;
  if (choice === "whole") source = { ...(await readProgrammeSources(uploads)), partChoice: "whole" };
  else {
    if (!/^\d{5,6}$/.test(choice.saqaId)) throw new StudioError("Enter the part qualification's own SAQA ID: five or six digits. It is not printed in these documents.");
    source = await readProgrammeSources(uploads, choice);
    if (source.parent?.saqaId === choice.saqaId) throw new StudioError(`${choice.saqaId} is the whole qualification's SAQA ID. Enter the part qualification's own.`);
  }
  source.notes.push(...scans.map(describeScan));
  await withTenant(session.organisationId, async (tx) => {
    await tx.update(studioProjects).set({ source, title: source.title || found.project.title, saqaId: source.saqaId || null, updatedAt: new Date() }).where(eq(studioProjects.id, id));
    await recordAudit(tx, { organisationId: session.organisationId, actorId: session.userId, actorRole: session.roles[0], action: "studio.part_chosen", entityType: "studio_project", entityId: id, after: { choice: source.partChoice, saqaId: source.saqaId, title: source.title } });
  });
}

function storeFor(session: AuthenticatedSession, projectId: string): Store {
  return {
    async read(key) {
      const [row] = await withTenant(session.organisationId, (tx) =>
        tx.select().from(studioAnswers).where(and(eq(studioAnswers.projectId, projectId), eq(studioAnswers.key, key))).limit(1),
      );
      return row?.value ?? null;
    },
    async write(key, value) {
      await withTenant(session.organisationId, (tx) =>
        tx
          .insert(studioAnswers)
          .values({ organisationId: session.organisationId, projectId, key, value: value as object })
          .onConflictDoUpdate({ target: [studioAnswers.projectId, studioAnswers.key], set: { value: value as object, updatedAt: new Date() } }),
      );
    },
    async keys() {
      const rows = await withTenant(session.organisationId, (tx) => tx.select({ key: studioAnswers.key }).from(studioAnswers).where(eq(studioAnswers.projectId, projectId)));
      return new Set(rows.map((r) => r.key));
    },
  };
}

/**
 * The session a run works under, for the person who started it.
 *
 * Until 23 December 2026 a build belonged to the sitting it was started in and
 * stopped when the person signed out, so a build of many hours needed them to
 * stay. Roland's decision that day: pressing Build or Continue lets the Studio
 * use their AI extension for that one programme until it is finished or
 * stopped. The person must still be active, hold the studio grant and have
 * their extension set up and enabled in Settings; `runExtension` checks the
 * last two at every request. No roles or permissions come with it.
 */
async function runSession(organisationId: string, userId: string): Promise<AuthenticatedSession | null> {
  const [person] = await withTenant(organisationId, (tx) =>
    tx.select({ email: users.email, firstName: users.firstName, lastName: users.lastName, status: users.status, studio: users.programmeStudio }).from(users).where(eq(users.id, userId)).limit(1),
  );
  if (!person || person.status !== "active" || !person.studio) return null;
  return { sessionId: "", userId, organisationId, email: person.email, firstName: person.firstName, lastName: person.lastName, roles: [], permissions: [], mustChangePassword: false, aiOn: true, programmeStudio: true };
}

const STOPPED = "Stopped. Everything written so far is kept; press Continue to carry on.";

/** The run is still allowed: asked before every question, so Stop takes effect at the next one. */
async function assertRunAllowed(session: AuthenticatedSession, id: string) {
  const [row] = await withTenant(session.organisationId, (tx) => tx.select({ runById: studioProjects.runById }).from(studioProjects).where(eq(studioProjects.id, id)).limit(1));
  if (row?.runById !== session.userId) throw new StudioPausedError(STOPPED);
}

/**
 * Two requests at a time over all programmes: each runs a program of its own
 * on a server with 2 GB, and two programmes waiting for the same allowance
 * start together when it opens.
 */
const SLOTS = 2;
let inUse = 0;
const queue: (() => void)[] = [];
async function withSlot<T>(work: () => Promise<T>): Promise<T> {
  if (inUse >= SLOTS) await new Promise<void>((resolve) => queue.push(resolve));
  else inUse += 1;
  try {
    return await work();
  } finally {
    const next = queue.shift();
    if (next) next();
    else inUse -= 1;
  }
}

/** The person's own AI extension, Gemini or Claude, as the studio's question. */
function extensionAsk(session: AuthenticatedSession, projectId: string): Ask {
  return async ({ task, system, prompt, lighter, research }) => {
    await assertRunAllowed(session, projectId);
    // In the reply, for every provider: see lib/studio/ask.ts for why not a file.
    const result = await runExtension(
      session,
      // Plain: the Studio's own prompt and no agent around it (20 December 2026).
      { task, system, prompt: `${prompt}\n\n${research ? RESEARCH_REPLY : REPLY_ONLY}`, timeoutMs: 30 * 60_000, maxOutputTokens: STUDIO_MAX_OUTPUT, plain: true, lighter, research },
    );
    if (!result.ok) throw new StudioError(result.error ?? "The AI extension did not answer.");
    return result.text ?? "";
  };
}

/**
 * The provider's look for the documents (lib/document-style.ts): its colours,
 * logo and typefaces; for the Foundation also the crest, Brown and Charcoal
 * (Curious Clara) and the owner the footer names ("Curiosa Foundation NPC").
 */
async function lookFor(session: AuthenticatedSession): Promise<Look> {
  const look = await documentLook(session.organisationId);
  return look ?? { providerName: "", primary: "#0D1E32", accent: "#B9975B", soft: "#F4F1EC", headingFont: "Calibri", bodyFont: "Calibri", logoPng: null, logoAspect: 1 };
}

/** Everything the Studio keeps for a programme, by key. */
async function answersOf(session: AuthenticatedSession, id: string): Promise<Map<string, unknown>> {
  const rows = await withTenant(session.organisationId, (tx) =>
    tx.select({ key: studioAnswers.key, value: studioAnswers.value }).from(studioAnswers).where(eq(studioAnswers.projectId, id)),
  );
  return new Map(rows.map((r) => [r.key, r.value]));
}

/** Kept under this name, out of the build's way, when a piece is to be written again. */
const SET_ASIDE = "before-criteria:";

/**
 * Where the check is about to add criteria the first reading missed: what is
 * already written is measured against them (`afterCriteria`), and the pieces
 * that do not answer to them are set aside, not deleted, so that Continue
 * writes those and nothing else. Returns what to say about it.
 */
async function answerToCriteria(session: AuthenticatedSession, id: string, source: ProgrammeSource, plan: StudyUnitPlan): Promise<string | null> {
  const fixed = correctFromDocuments(source);
  if (!fixed.criteriaAdded.length) return null;
  const { aside, rewritten } = afterCriteria(fixed.source, plan, await answersOf(session, id));
  const store = storeFor(session, id);
  for (const [key, value] of rewritten) await store.write(key, value);
  if (!aside.length) return null;
  await withTenant(session.organisationId, async (tx) => {
    // The tries at closing its gaps belong to the old piece, not to the one written in its place.
    await tx.delete(studioAnswers).where(and(eq(studioAnswers.projectId, id), inArray(studioAnswers.key, aside.map((key) => `${key}.tried`))));
    const keys = aside.flatMap((key) => [key, `${key}.gaps`]);
    await tx.delete(studioAnswers).where(and(eq(studioAnswers.projectId, id), inArray(studioAnswers.key, keys.map((key) => `${SET_ASIDE}${key}`))));
    await tx
      .update(studioAnswers)
      .set({ key: sql`${SET_ASIDE} || ${studioAnswers.key}` })
      .where(and(eq(studioAnswers.projectId, id), inArray(studioAnswers.key, keys)));
  });
  const pieces = aside.filter((key) => !key.endsWith("-extra")).length;
  return pieces ? `${pieces} pieces already written do not answer to the added criteria and are to be written again; everything else is kept. Press Continue to write them.` : null;
}

/** Runs the check (D148), keeps the corrected programme and the report. */
async function checkAndSave(session: AuthenticatedSession, id: string, source: ProgrammeSource, plan: StudyUnitPlan | null, rules: BuildInput["rules"], found: string[] = []) {
  const criteria = plan ? await answerToCriteria(session, id, source, plan) : null;
  const answers = await answersOf(session, id);
  const result = runCheck(source, plan, (s) => expectedAnswers(s, plan!, rules, new Set(answers.keys())), answers, (s) => measureGaps(s, plan!, answers));
  if (criteria) result.check.corrected.push(criteria);
  result.check.corrected.push(...found);
  if (result.check.corrected.length) await setStatus(session, id, { source: result.source });
  await storeFor(session, id).write("check", result.check);
  return result;
}

/**
 * The check alone, from the programme's page: no AI, so it costs nothing and
 * needs no extension. Not while work runs, which checks for itself.
 */
export async function checkStudio(session: AuthenticatedSession, id: string): Promise<StudioCheck> {
  assertStudio(session);
  const found = await getProject(session, id);
  if (!found) throw new StudioError("That project was not found.");
  if (running.has(id)) throw new StudioError("The Studio is working on this programme; it checks before it writes.");
  if (signedOff(found.project)) throw new StudioError(LOCKED);
  const settings = found.project.settings as StudioSettings;
  const { check } = await checkAndSave(session, id, found.project.source as ProgrammeSource, found.plan, scheduleRules(settings));
  return check;
}

/** The same check for the platform operator, after a change to how the documents are read. */
export async function checkAsOperator(organisationId: string, id: string): Promise<StudioCheck> {
  const session = { organisationId } as AuthenticatedSession;
  const [project] = await withTenant(organisationId, (tx) => tx.select().from(studioProjects).where(eq(studioProjects.id, id)).limit(1));
  if (!project) throw new StudioError("That project was not found.");
  if (signedOff(project)) throw new StudioError(LOCKED);
  const plan = studyUnitsSchema.safeParse(await storeFor(session, id).read("study-units"));
  const { check } = await checkAndSave(session, id, project.source as ProgrammeSource, plan.success ? plan.data : null, scheduleRules(project.settings as StudioSettings));
  return check;
}

/** The roll-out rules from a programme's settings. */
function scheduleRules(settings: StudioSettings): BuildInput["rules"] {
  return {
    induction: settings.induction,
    inductionStart: settings.inductionStart,
    inductionEnd: settings.inductionEnd,
    firstLecture: settings.firstLecture,
    weekday: settings.weekday,
    perMonth: settings.perMonth,
    lectureStart: settings.lectureStart,
    lectureEnd: settings.lectureEnd,
    summativeEnd: settings.summativeEnd,
    moderationDays: settings.moderationDays,
    eisaPreparation: settings.eisaPreparation,
    holidays: holidayDates("ZA", Number(settings.induction.slice(0, 4)), Number(settings.induction.slice(0, 4)) + 3),
  };
}

/** The work under way in this server, by project, with when it started (shown as time elapsed, 19 December 2026). */
const running = new Map<string, Date>();

export function isRunning(projectId: string) {
  return running.has(projectId);
}

export function runningSince(projectId: string): Date | null {
  return running.get(projectId) ?? null;
}

/**
 * What the AI is writing for each project at this moment, with when it started
 * and which try it is, and when the last piece was finished: so a long quiet
 * stretch reads as work, not a stall (Roland, 21 December 2026: "A user
 * becomes concerned that things have stalled").
 */
const writing = new Map<string, Map<string, { since: Date; attempt: number }>>();
const tries = new Map<string, Map<string, number>>();
const lastPiece = new Map<string, Date>();

export type WritingNow = { pieces: { key: string; since: string; attempt: number }[]; lastPieceAt: string | null };

export function writingNow(projectId: string): WritingNow {
  const now = writing.get(projectId);
  return {
    pieces: now ? [...now.entries()].map(([key, v]) => ({ key, since: v.since.toISOString(), attempt: v.attempt })) : [],
    lastPieceAt: lastPiece.get(projectId)?.toISOString() ?? null,
  };
}

/** The ask, with what is being written recorded for the page while it is. */
function watched(projectId: string, ask: Ask): Ask {
  return (input) => withSlot(async () => {
    const key = input.task.replace(/^studio:/, "");
    const counts = tries.get(projectId) ?? new Map<string, number>();
    tries.set(projectId, counts);
    const attempt = (counts.get(key) ?? 0) + 1;
    counts.set(key, attempt);
    const now = writing.get(projectId) ?? new Map();
    writing.set(projectId, now);
    now.set(key, { since: new Date(), attempt });
    try {
      return await ask(input);
    } finally {
      now.delete(key);
    }
  });
}

function forgetWriting(projectId: string) {
  writing.delete(projectId);
  tries.delete(projectId);
  lastPiece.delete(projectId);
}

/** The message a stage leaves while it works; seen on a page when no work is running, the work was cut off. */
export const PROPOSING = "Proposing the study units.";
export const BUILDING = "Building the programme.";

/** What the build says it has started on, said to the person watching. */
const STAGES: [RegExp, string][] = [
  [/^Learning designs:/, "Working out how each study unit is best taught, with research."],
  [/^\d+ workbooks/, "Writing the workbooks."],
  [/^\d+ summative/, "Writing the summative assessments, two versions each."],
  [/^Handbook:/, "Writing the learner handbook, one topic at a time."],
  [/^Facilitation plans:/, "Writing a facilitation plan for each lecture."],
  [/^Handouts for/, "Writing the handouts and checking the reading lists."],
  [/^FISA:/, "Writing the FISA, two versions."],
];

/** Says the run is alive; a missed beat is made up a minute later. */
async function setHeartbeat(session: AuthenticatedSession, id: string) {
  await withTenant(session.organisationId, (tx) => tx.update(studioProjects).set({ heartbeatAt: new Date() }).where(eq(studioProjects.id, id))).catch(() => {});
}

async function setStatus(session: AuthenticatedSession, id: string, values: Partial<typeof studioProjects.$inferInsert>) {
  await withTenant(session.organisationId, (tx) => tx.update(studioProjects).set({ ...values, updatedAt: new Date() }).where(eq(studioProjects.id, id)));
}

/** The documents a written piece becomes, among those corrected by hand. */
export function handEdited(files: { path: string; kind: string; editedAt: Date | null }[], key: string): string[] {
  const wb = /^wb-(\d+)$/.exec(key);
  const sa = /^sa-(\d+)-v(\d)$/.exec(key);
  const pattern = wb ? new RegExp(`\\bWB${wb[1]}( AG)?\\.docx$`, "i") : sa ? new RegExp(`\\bSA${sa[1]} V${sa[2]}( AG)?\\.docx$`, "i") : /^hb-/.test(key) ? /Handbook\.docx$/i : null;
  if (!pattern) return [];
  return files.filter((f) => f.kind === "built" && f.editedAt && pattern.test(f.path.split("/").pop() ?? "")).map((f) => f.path.split("/").pop()!);
}

/**
 * Starts work in the background and returns at once; the page shows progress.
 * `stage` "units" proposes the study units; "build" writes every document.
 *
 * It also records that this person lets the Studio use their AI extension for
 * this programme until the work is finished or somebody presses Stop; the
 * clock (`takeUpRuns`) carries on by that record after the allowance resets or
 * the server restarts.
 */
export async function startStudio(session: AuthenticatedSession, id: string, stage: "units" | "build", guidance?: Record<string, string>) {
  assertStudio(session);
  const state = await extensionState(session);
  if (!state.on) throw new StudioError("Switch on your AI extension first, at the top of the page.");
  const found = await getProject(session, id);
  if (!found) throw new StudioError("That project was not found.");
  if (running.has(id)) {
    // Stopped and started again before the pieces in hand were finished: the same run carries on.
    if (!found.project.runById) await setStatus(session, id, { runById: session.userId, runStage: stage });
    return;
  }
  // Nothing written or proposed again once it is approved for the LMS: the LMS would upload a different programme from the one signed off.
  if (signedOff(found.project)) throw new StudioError(LOCKED);
  if (needsPartChoice(found.project.source as ProgrammeSource)) throw new StudioError("Say first which programme to build: the whole qualification or one of its part qualifications.");
  if (stage === "build" && !found.project.approvedAt) throw new StudioError("Approve the study units first.");
  // Writing a document again would not replace one corrected by hand (the build keeps corrections), so say so rather than seem to do it.
  if (stage === "build" && guidance) {
    const edited = Object.keys(guidance).flatMap((key) => handEdited(found.files, key));
    if (edited.length) throw new StudioError(`${edited.join(", ")} ${edited.length === 1 ? "was" : "were"} corrected by hand, so writing it again would not replace the corrections. Mark it for editing and correct it by hand instead.`);
  }
  const own = await runSession(session.organisationId, session.userId);
  if (!own) throw new StudioAccessError("Not found.");
  await setStatus(session, id, { runById: session.userId, runStage: stage, runGuidance: guidance ?? null, resumeAt: null, runRetries: 0, heartbeatAt: new Date() });
  await launch(own, id, stage, guidance);
}

/**
 * Stops the work on a programme, now or while it waits for the allowance.
 * Anyone with the studio may: the pieces being written at this moment are
 * finished and kept, and nothing further is asked of anybody's AI extension.
 */
export async function stopStudio(session: AuthenticatedSession, id: string) {
  assertStudio(session);
  const found = await getProject(session, id);
  if (!found) throw new StudioError("That project was not found.");
  if (!found.project.runById && !running.has(id)) return;
  await setStatus(session, id, { ...NO_RUN, ...(running.has(id) ? { message: `${found.project.status === "building" ? BUILDING : PROPOSING} Stopping: what is being written now is finished and kept.` } : { message: STOPPED }) });
  await withTenant(session.organisationId, (tx) =>
    recordAudit(tx, { organisationId: session.organisationId, actorId: session.userId, actorRole: session.roles[0], action: "studio.stopped", entityType: "studio_project", entityId: id, after: { startedBy: found.project.runById } }),
  );
}

/** No run: nobody's permission is held and no clock is set. */
const NO_RUN = { runById: null, runStage: null, runGuidance: null, resumeAt: null, runRetries: 0 } as const;

/** A run whose server has not been heard from for this long was cut off. */
const SILENT = 3 * 60_000;
/**
 * How often in a row a run carries on by itself without a single piece
 * finished, before it waits for a person. Asking again after a refusal costs
 * nothing, and a weekly allowance can take days; writing a piece again that
 * failed on its content does cost.
 */
const MOST_WAITS = 200;
const MOST_REWRITES = 1;

/**
 * The clock (Roland, 23 December 2026): takes up every run whose time has
 * come, either because the allowance has reset or because the server that was
 * working on it stopped. Called every minute by the app itself
 * (instrumentation.ts). Each run is claimed in the database first, so two
 * servers can never take up the same one.
 */
export async function takeUpRuns(now: Date = new Date()): Promise<string[]> {
  const due = sql`${studioProjects.runById} is not null and ${studioProjects.signedOffAt} is null and (${studioProjects.resumeAt} <= ${now.toISOString()}::timestamptz or (${studioProjects.resumeAt} is null and (${studioProjects.heartbeatAt} is null or ${studioProjects.heartbeatAt} < ${new Date(now.getTime() - SILENT).toISOString()}::timestamptz)))`;
  const claimed = await withPlatformScope("taking up Studio builds whose token allowance has reset or whose server restarted, for every provider", (tx) =>
    tx.update(studioProjects).set({ heartbeatAt: now, resumeAt: null }).where(due).returning({ id: studioProjects.id, organisationId: studioProjects.organisationId, runById: studioProjects.runById, stage: studioProjects.runStage, guidance: studioProjects.runGuidance }),
  );
  const taken: string[] = [];
  for (const run of claimed) {
    if (running.has(run.id)) continue;
    const session = await runSession(run.organisationId, run.runById!);
    const anyone = { organisationId: run.organisationId } as AuthenticatedSession;
    if (!session) {
      await setStatus(anyone, run.id, { ...NO_RUN, message: "The person who started this work no longer has the studio, so it has stopped. Press Continue to carry on with your own AI extension." });
      continue;
    }
    try {
      await launch(session, run.id, run.stage === "units" ? "units" : "build", (run.guidance as Record<string, string> | null) ?? undefined);
    } catch (error) {
      // One programme that cannot be started must not keep the others waiting.
      await setStatus(anyone, run.id, { ...NO_RUN, message: `The Studio could not carry on by itself: ${(error as Error).message} Press Continue to try again.` }).catch(() => {});
      continue;
    }
    await withTenant(run.organisationId, (tx) => recordAudit(tx, { organisationId: run.organisationId, actorId: session.userId, action: "studio.resumed", entityType: "studio_project", entityId: run.id, after: { stage: run.stage, by: "the Studio's clock" } }));
    taken.push(run.id);
  }
  return taken;
}

/** What is left to write and about how long it takes, from this provider's own record; for the page. */
const usualKept = new Map<string, { at: number; usual: Record<string, number> }>();
export async function writingTimeLeft(session: AuthenticatedSession, remaining: string[]): Promise<number> {
  const kept = usualKept.get(session.organisationId);
  if (kept && Date.now() - kept.at < 10 * 60_000) return minutesLeft(remaining, kept.usual);
  const kind = sql<string>`substring(${aiRuns.task} from '^studio:([a-z]+)')`;
  const rows = await withTenant(session.organisationId, (tx) =>
    tx.select({ kind, seconds: sql<number>`(avg(${aiRuns.durationMs}) / 1000)::int`, n: sql<number>`count(*)::int` }).from(aiRuns).where(sql`${aiRuns.outcome} = 'ok' and ${aiRuns.task} like 'studio:%'`).groupBy(kind),
  );
  const usual = { ...USUAL_SECONDS, ...Object.fromEntries(rows.filter((r) => r.kind && r.n >= 3).map((r) => [r.kind, r.seconds])) };
  usualKept.set(session.organisationId, { at: Date.now(), usual });
  return minutesLeft(remaining, usual);
}

/** Does the work, for a run already recorded. Returns once it is under way. */
async function launch(session: AuthenticatedSession, id: string, stage: "units" | "build", guidance?: Record<string, string>) {
  if (running.has(id)) return;
  running.set(id, new Date());
  try {
    await work(session, id, stage, guidance);
  } catch (err) {
    running.delete(id);
    throw err;
  }
}

async function work(session: AuthenticatedSession, id: string, stage: "units" | "build", guidance?: Record<string, string>) {
  const found = await getProject(session, id);
  if (!found) throw new StudioError("That project was not found.");
  let finishedHere = 0;
  const source = found.project.source as ProgrammeSource;
  const settings = found.project.settings as StudioSettings;
  const store = storeFor(session, id);
  // Written again on somebody's instruction: once written it counts as done, also when the run is interrupted and carries on.
  const again = new Set(Object.keys(guidance ?? {}));
  if (guidance) for (const [key, note] of Object.entries(guidance)) await store.write(`${key}.note`, note);
  const notes: Record<string, string> = {};
  for (const key of Object.keys(guidance ?? {})) notes[key] = guidance![key];

  const input = {
    source,
    ask: watched(id, extensionAsk(session, id)),
    store,
    look: await lookFor(session),
    naming: { provider: settings.prefix, programme: source.saqaId },
    rules: scheduleRules(settings),
    brief: settings.brief,
    year: settings.year,
    concurrency: 2,
    guidance: notes,
    only: guidance ? (key: string) => again.has(key) : undefined,
  };
  /** The run is over, finished or not: nobody's permission is held any longer. */
  const ended = (values: Partial<typeof studioProjects.$inferInsert>) => setStatus(session, id, { ...NO_RUN, ...values });

  /**
   * Sets the clock to carry on by itself, unless Stop was pressed or it has
   * carried on several times without finishing anything, which no waiting cures.
   */
  const waitAndTryAgain = async (at: Date, why: string, most: number): Promise<boolean> => {
    const [row] = await withTenant(session.organisationId, (tx) => tx.select({ runById: studioProjects.runById, retries: studioProjects.runRetries }).from(studioProjects).where(eq(studioProjects.id, id)).limit(1));
    const retries = finishedHere ? 0 : (row?.retries ?? 0) + 1;
    if (row?.runById !== session.userId || retries > most) return false;
    await setStatus(session, id, { status: stage === "units" ? "units" : "failed", message: why, resumeAt: at, runRetries: retries, ...(guidance ? { runGuidance: Object.fromEntries(Object.entries(guidance).filter(([key]) => again.has(key))) } : {}) });
    return true;
  };

  const heart = setInterval(() => void setHeartbeat(session, id), 60_000);
  void (async () => {
    try {
      if (stage === "units") {
        // The criteria first: study units proposed without them would be
        // proposed on half the curriculum. Used here, not saved: the check
        // saves them, once it has measured what is written against them.
        input.source = correctFromDocuments(source).source;
        await setStatus(session, id, { status: "units", message: PROPOSING });
        // What the rules could not read, read by the AI in the document's own words.
        const read = await readMissing(input);
        if (read.found.length) {
          input.source = read.source;
          await setStatus(session, id, { source: read.source });
        }
        const unread = criteriaBlock(input.source);
        if (unread) {
          await ended({ status: "units", message: unread });
          return;
        }
        // Each attempt is shown, so a long wait says what is happening.
        const plan = await studyUnitsFor({
          ...input,
          log: (line) => {
            const attempt = /attempt (\d)/.exec(line)?.[1];
            if (/asking: study-units/.test(line))
              void setStatus(session, id, {
                message: attempt ? `${PROPOSING} The first answer needed correcting, so the AI is writing them again (attempt ${attempt} of 3).` : `${PROPOSING} The AI is reading the ${source.modules.length} modules and writing the study units.`,
              });
          },
        });
        const problems = checkStudyUnits(input.source, plan);
        await ended({ status: "units", message: problems.length ? problems.join(" ") : null, approvedAt: null, approvedById: null });
        return;
      }
      const plan = (await store.read("study-units")) as StudyUnitPlan;
      // The check first (D148): the documents' figures read again and
      // corrected, what is written and what is left, and nothing asked of the
      // AI while something would make the writing wrong.
      await setStatus(session, id, { status: "building", message: `${BUILDING} Checking the programme against its documents first.` });
      // The rules' reading first, then the AI's for what they left open: the
      // rules' is free, and what is written is measured against both.
      let checked = await checkAndSave(session, id, source, plan, input.rules);
      const read = await readMissing({ ...input, source: checked.source });
      if (read.found.length) checked = await checkAndSave(session, id, read.source, plan, input.rules, read.found);
      input.source = checked.source;
      if (checked.check.blocking.length) {
        await ended({ status: "failed", message: `The check found something to put right before writing more: ${checked.check.blocking.join(" ")}` });
        return;
      }
      // Every answer the build needs, counted when it is in hand, so the page
      // never says "all done" while work remains (19 December 2026).
      const heldNow = await store.keys!();
      const expected = new Set(expectedAnswers(input.source, plan, input.rules, heldNow));
      const total = expected.size;
      // Everything already written counts from the start, whatever its place in
      // the order (97154, 23 December 2026: "55 of 99" with 90 written).
      const answered = new Set([...expected].filter((key) => (heldNow.has(key) || heldNow.has(`${key}.checked`)) && !again.has(key)));
      const passed = new Set<string>();
      await setStatus(session, id, { status: "building", done: answered.size, total, message: null });
      const out = await buildProgramme({
        ...input,
        kept: (key) => {
          if (!expected.has(key) || passed.has(key)) return;
          passed.add(key);
          answered.add(key);
          if (tries.get(id)?.has(key)) {
            again.delete(key);
            finishedHere += 1;
          }
          // Only a piece written in this run counts as finished just now; those kept from before are counted at the start.
          if (tries.get(id)?.has(key)) lastPiece.set(id, new Date());
          void setStatus(session, id, { done: answered.size }).catch(() => {});
        },
        log: (line) => {
          const stage = STAGES.find(([pattern]) => pattern.test(line));
          if (stage) void setStatus(session, id, { message: `${BUILDING} ${stage[1]}` }).catch(() => {});
        },
      });
      // Every piece is written; the documents are made from them next, which takes a few minutes and asks the AI nothing.
      await setStatus(session, id, { message: `${BUILDING} Every piece is written; putting the documents together.` }).catch(() => {});
      await withTenant(session.organisationId, async (tx) => {
        // A document corrected by hand is kept: the rebuild must not put the
        // model's draft back over somebody's corrections (17 December 2026).
        const edited = new Set(
          (await tx.select({ path: studioFiles.path }).from(studioFiles).where(and(eq(studioFiles.projectId, id), eq(studioFiles.kind, "built"), isNotNull(studioFiles.editedAt)))).map((f) => f.path),
        );
        await tx.delete(studioFiles).where(and(eq(studioFiles.projectId, id), eq(studioFiles.kind, "built"), isNull(studioFiles.editedAt)));
        for (const [path, bytes] of out.files) {
          if (edited.has(path)) continue;
          const key = buildStorageKey(session.organisationId, `studio-${id}`, path, "programme");
          const stored = await putObject(key, bytes);
          await tx.insert(studioFiles).values({ organisationId: session.organisationId, projectId: id, kind: "built", path, storageKey: key, sizeBytes: stored.sizeBytes });
        }
      });
      const failed = out.notes.find((n) => n.title === "Documents not built")?.lines ?? [];
      // The check again, so its report says what the build left rather than
      // what it found before writing (20 December 2026: a finished 97154
      // still showed the morning's "26 pieces still to write").
      await checkAndSave(session, id, input.source, plan, input.rules).catch(() => {});
      if (failed.length && (await waitAndTryAgain(new Date(Date.now() + RETRY_FAULT), `Some pieces were not finished: ${failed.join(" ")}`, MOST_REWRITES))) return;
      await ended({ status: failed.length ? "failed" : "built", done: total, message: failed.length ? failed.join(" ") : null });
    } catch (err) {
      const at = err instanceof StudioPausedError ? err.resumeAt : null;
      if (at && (await waitAndTryAgain(at, (err as Error).message, MOST_WAITS))) return;
      await ended({ status: stage === "units" ? "units" : "failed", message: (err as Error).message });
    } finally {
      clearInterval(heart);
      running.delete(id);
      forgetWriting(id);
    }
  })();
}

/**
 * A finished programme's documents made again from what is kept, asking the AI
 * nothing, for the platform operator after a change to how documents look
 * (the Learning Material style, 22 December 2026). "Put the documents
 * together" does the same from the page, but needs the person's AI extension
 * switched on. Nothing is replaced unless every document is made: a piece
 * still to write leaves the programme as it was. A document corrected by hand
 * is kept, as in a build; a programme approved for the LMS is not touched.
 */
export async function rebuildDocuments(organisationId: string, id: string): Promise<{ files: number; kept: number; notBuilt: string[] }> {
  const session = { organisationId } as AuthenticatedSession;
  const [project] = await withTenant(organisationId, (tx) => tx.select().from(studioProjects).where(eq(studioProjects.id, id)).limit(1));
  if (!project) throw new StudioError("That project was not found.");
  if (signedOff(project)) throw new StudioError(LOCKED);
  const store = storeFor(session, id);
  const plan = (await store.read("study-units")) as StudyUnitPlan | null;
  if (!plan || !project.approvedAt) throw new StudioError("The study units are not approved, so there is nothing to put together.");
  const source = project.source as ProgrammeSource;
  const settings = project.settings as StudioSettings;
  const ask: Ask = async ({ task }) => {
    throw new StudioNoAiError(`${task} is not written yet; it needs the AI.`);
  };
  const out = await buildProgramme({
    source,
    ask,
    store,
    look: await lookFor(session),
    naming: { provider: settings.prefix, programme: source.saqaId },
    rules: scheduleRules(settings),
    brief: settings.brief,
    year: settings.year,
    concurrency: 2,
    guidance: {},
    noAi: true,
  });
  const notBuilt = out.notes.find((n) => n.title === "Documents not built")?.lines ?? [];
  if (notBuilt.length) return { files: 0, kept: 0, notBuilt };
  let kept = 0;
  await withTenant(organisationId, async (tx) => {
    const edited = new Set(
      (await tx.select({ path: studioFiles.path }).from(studioFiles).where(and(eq(studioFiles.projectId, id), eq(studioFiles.kind, "built"), isNotNull(studioFiles.editedAt)))).map((f) => f.path),
    );
    await tx.delete(studioFiles).where(and(eq(studioFiles.projectId, id), eq(studioFiles.kind, "built"), isNull(studioFiles.editedAt)));
    for (const [path, bytes] of out.files) {
      if (edited.has(path)) {
        kept++;
        continue;
      }
      const key = buildStorageKey(organisationId, `studio-${id}`, path, "programme");
      const stored = await putObject(key, bytes);
      await tx.insert(studioFiles).values({ organisationId, projectId: id, kind: "built", path, storageKey: key, sizeBytes: stored.sizeBytes });
    }
  });
  return { files: out.files.size - kept, kept, notBuilt };
}

export async function approveStudyUnits(session: AuthenticatedSession, id: string) {
  assertStudio(session);
  const found = await getProject(session, id);
  if (!found?.plan) throw new StudioError("There are no study units to approve yet.");
  if (signedOff(found.project)) throw new StudioError(LOCKED);
  const problems = checkStudyUnits(found.project.source as ProgrammeSource, found.plan);
  if (problems.length) throw new StudioError(problems.join(" "));
  // Approved again with different study units, whether after a recall (Roland,
  // 17 December 2026) or after proposing again: everything arranged by study
  // unit belongs to the old ones and is written afresh at the build. That is
  // the workbooks, summatives, handbook front, facilitation plans, handouts,
  // reading lists, FISA and Mock EISA; the handbook's parts are by curriculum
  // topic and are kept. (Before 20 December only the first three were cleared,
  // and only after a recall.)
  const { recalled, changed, known, hasFiles } = await withTenant(session.organisationId, async (tx) => {
    const [wasRecalled] = await tx.select().from(studioAnswers).where(and(eq(studioAnswers.projectId, id), eq(studioAnswers.key, RECALLED))).limit(1);
    const [wasApproved] = await tx.select().from(studioAnswers).where(and(eq(studioAnswers.projectId, id), eq(studioAnswers.key, APPROVED_UNITS))).limit(1);
    const before = wasRecalled ?? wasApproved;
    // Compared by content: the database returns the fields in its own order.
    const changed = !!before && !sameUnits(before.value, found.plan);
    if (changed) await tx.delete(studioAnswers).where(and(eq(studioAnswers.projectId, id), sql`(${studioAnswers.key} like 'wb-%' or ${studioAnswers.key} like 'sa-%' or ${studioAnswers.key} like 'hb-front%' or ${studioAnswers.key} like 'fp-%' or ${studioAnswers.key} like 'ho-%' or ${studioAnswers.key} like 'ld-%' or ${studioAnswers.key} like 'rl-%' or ${studioAnswers.key} like 'fisa-%' or ${studioAnswers.key} like 'mock-eisa%')`));
    await tx.delete(studioAnswers).where(and(eq(studioAnswers.projectId, id), eq(studioAnswers.key, RECALLED)));
    await tx
      .insert(studioAnswers)
      .values({ organisationId: session.organisationId, projectId: id, key: APPROVED_UNITS, value: found.plan as object })
      .onConflictDoUpdate({ target: [studioAnswers.projectId, studioAnswers.key], set: { value: found.plan as object, updatedAt: new Date() } });
    const [file] = await tx.select({ id: studioFiles.id }).from(studioFiles).where(and(eq(studioFiles.projectId, id), eq(studioFiles.kind, "built"))).limit(1);
    return { recalled: !!wasRecalled, changed, known: !!before, hasFiles: !!file };
  });
  // Study units approved as they were keep the build: it is still theirs, after
  // a recall too (118706, 20 December 2026, was sent back to Build with nothing
  // to build). Units that changed, or that cannot be compared, are built first.
  // Pieces still missing show as Built in part, with Continue.
  const keep = found.project.status === "built" ? !recalled && !changed : known && !changed && hasFiles;
  await setStatus(session, id, { status: keep ? "built" : "approved", approvedAt: new Date(), approvedById: session.userId, message: null });
}

/** The study units as they were last approved, to tell whether an approval changed them. */
const APPROVED_UNITS = "approved-units";

/**
 * The quality sign-off (Roland, 20 December 2026): the built programme's
 * documents have been read and corrected and are approved for the LMS. Only
 * then is it transferred; it waits under New qualification from here.
 * Refused while anything is still to write or a document is out for editing.
 */
export async function signOffProgramme(session: AuthenticatedSession, id: string) {
  assertStudio(session);
  const found = await getProject(session, id);
  if (!found) throw new StudioError("That project was not found.");
  if (signedOff(found.project)) throw new StudioError("The programme has already been approved for the LMS.");
  if (running.has(id)) throw new StudioError("The programme is being written; approve it once that is finished.");
  if (!found.project.approvedAt || !found.plan) throw new StudioError("Approve the study units first.");
  if (found.project.status !== "built" || !found.files.some((f) => f.kind === "built")) throw new StudioError("Finish building the programme first: some documents are not written yet.");
  // The check again, so the sign-off rests on what is there now rather than on the last report.
  const { check } = await checkAndSave(session, id, found.project.source as ProgrammeSource, found.plan, scheduleRules(found.project.settings as StudioSettings));
  const left = piecesLeft(check);
  if (check.blocking.length || left) throw new StudioError(check.blocking.length ? check.blocking.join(" ") : `${left} pieces are still to write or to put right. Press Continue under 2. Build the programme first.`);
  const marked = found.files.filter((f) => f.markedAt).map((f) => f.path.split("/").pop());
  if (marked.length) throw new StudioError(`${marked.length === 1 ? "One document is" : `${marked.length} documents are`} still marked for editing (${marked.join(", ")}). Bring the corrected ${marked.length === 1 ? "copy" : "copies"} back through the holding folder, or untick ${marked.length === 1 ? "it" : "them"}, then approve.`);
  await withTenant(session.organisationId, async (tx) => {
    await tx.update(studioProjects).set({ signedOffAt: new Date(), signedOffById: session.userId, message: null, updatedAt: new Date() }).where(eq(studioProjects.id, id));
    await recordAudit(tx, {
      organisationId: session.organisationId,
      actorId: session.userId,
      actorRole: session.roles[0],
      action: "studio.signed_off",
      entityType: "studio_project",
      entityId: id,
      after: { documents: found.files.filter((f) => f.kind === "built").length },
    });
  });
}

/** The study units as they were approved before a recall. */
const RECALLED = "recalled-units";

/** Whether two sets of study units say the same, whatever order their fields come in. */
export function sameUnits(a: unknown, b: unknown): boolean {
  const canonical = (value: unknown): unknown =>
    Array.isArray(value)
      ? value.map(canonical)
      : value && typeof value === "object"
        ? Object.fromEntries(
            Object.keys(value as Record<string, unknown>)
              .sort()
              .map((key) => [key, canonical((value as Record<string, unknown>)[key])]),
          )
        : value;
  return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
}

/**
 * Takes a programme back from the LMS (Roland, 17 December 2026: "an option
 * to recall it (only available as long as the upload process in the LMS is
 * still outstanding). If a recall is selected the process steps must go back
 * to step 3 for approval and 4 re-build"). The approval is withdrawn, so it
 * leaves New qualification at once; an upload already started is discarded.
 * Refused once the upload has created the qualification: from then on the
 * programme is corrected in the LMS.
 */
export async function recallFromLms(session: AuthenticatedSession, id: string) {
  assertStudio(session);
  const found = await getProject(session, id);
  if (!found) throw new StudioError("That project was not found.");
  if (found.qualificationId) throw new StudioError("The upload has already created the qualification, so the programme can no longer be recalled. Correct it in the LMS, in its Programme files.");
  if (running.has(id)) throw new StudioError("The programme is being written; it can be recalled once that is finished.");
  if (!found.project.approvedAt || found.project.status !== "built" || !signedOff(found.project)) throw new StudioError("The programme has not been transferred to the LMS, so there is nothing to recall.");
  const job = found.project.ingestJobId && found.importStatus !== "discarded" ? found.project.ingestJobId : null;
  if (job && found.importStatus === "reading") throw new StudioError("The LMS is still reading the upload. Recall it once the reading is finished.");
  await withTenant(session.organisationId, async (tx) => {
    if (job) await tx.update(aiImportJobs).set({ status: "discarded" }).where(eq(aiImportJobs.id, job));
    await tx
      .insert(studioAnswers)
      .values({ organisationId: session.organisationId, projectId: id, key: RECALLED, value: found.plan as object })
      .onConflictDoUpdate({ target: [studioAnswers.projectId, studioAnswers.key], set: { value: found.plan as object, updatedAt: new Date() } });
    await tx
      .update(studioProjects)
      .set({
        status: "units",
        approvedAt: null,
        approvedById: null,
        signedOffAt: null,
        signedOffById: null,
        ingestJobId: null,
        message: "Recalled from the LMS. Change the study units if needed and approve them, then build the programme again.",
        updatedAt: new Date(),
      })
      .where(eq(studioProjects.id, id));
    await recordAudit(tx, {
      organisationId: session.organisationId,
      actorId: session.userId,
      actorRole: session.roles[0],
      action: "studio.recalled_from_lms",
      entityType: "studio_project",
      entityId: id,
      after: { uploadDiscarded: job },
    });
  });
}

/** One file, for download. */
export async function studioFile(session: AuthenticatedSession, projectId: string, fileId: string) {
  assertStudio(session);
  const found = await getProject(session, projectId);
  const file = found?.files.find((f) => f.id === fileId);
  if (!file) return null;
  return { name: file.path.split("/").pop() ?? file.path, bytes: await getObject(file.storageKey) };
}

/**
 * The project, if its documents may still be changed here: not while it is
 * being written, and not once it is approved for the LMS, whose upload must
 * be the programme that was signed off (20 December 2026).
 */
async function changeable(session: AuthenticatedSession, projectId: string) {
  const found = await getProject(session, projectId);
  if (!found) throw new StudioError("That project was not found.");
  if (found.qualificationId) throw new StudioError("This programme is in the LMS: correct its documents there, in its Programme files.");
  if (signedOff(found.project)) throw new StudioError(LOCKED);
  if (running.has(projectId)) throw new StudioError("The programme is being written; change its documents once that is finished.");
  return found;
}

/**
 * Marks a document for editing, or takes the mark off (Roland, 17 December
 * 2026: browse, mark the ones to fix, then take them all away together).
 */
export async function markForEditing(session: AuthenticatedSession, projectId: string, fileId: string, marked: boolean) {
  assertStudio(session);
  await changeable(session, projectId);
  await withTenant(session.organisationId, (tx) =>
    tx
      .update(studioFiles)
      .set(marked ? { markedAt: new Date(), markedById: session.userId } : { markedAt: null, markedById: null })
      .where(and(eq(studioFiles.projectId, projectId), eq(studioFiles.id, fileId))),
  );
}

/** Records that the marked documents were saved to the holding folder. */
export async function markedOut(session: AuthenticatedSession, projectId: string, fileIds: string[]) {
  assertStudio(session);
  if (!fileIds.length) return;
  await withTenant(session.organisationId, (tx) =>
    tx
      .update(studioFiles)
      .set({ outAt: new Date() })
      .where(and(eq(studioFiles.projectId, projectId), inArray(studioFiles.id, fileIds))),
  );
}

export type EditedResult = { replaced: string[]; unchanged: string[]; refused: string[] };

/**
 * Takes edited copies back. Each replaces its document only if it differs;
 * the copy it replaces stays in storage. A replaced document loses its mark,
 * an unchanged one keeps it, so what is still to be done stays in the list.
 * A file must keep its own type: a Word document cannot come back as a PDF.
 */
export async function takeBackEdited(session: AuthenticatedSession, projectId: string, uploads: { fileId: string; name: string; bytes: Uint8Array }[]): Promise<EditedResult> {
  assertStudio(session);
  const found = await changeable(session, projectId);
  const result: EditedResult = { replaced: [], unchanged: [], refused: [] };
  for (const upload of uploads) {
    const file = found.files.find((f) => f.id === upload.fileId);
    const name = file?.path.split("/").pop() ?? upload.name;
    const extension = (n: string) => n.split(".").pop()?.toLowerCase();
    if (!file || extension(upload.name) !== extension(name) || upload.bytes.byteLength === 0) {
      result.refused.push(upload.name);
      continue;
    }
    if (hashBytes(upload.bytes) === hashBytes(await getObject(file.storageKey))) {
      result.unchanged.push(name);
      continue;
    }
    const key = buildStorageKey(session.organisationId, `studio-${projectId}`, file.path, "programme");
    const stored = await putObject(key, upload.bytes);
    await withTenant(session.organisationId, (tx) =>
      tx
        .update(studioFiles)
        .set({ storageKey: key, sizeBytes: stored.sizeBytes, previousStorageKey: file.storageKey, editedAt: new Date(), editedById: session.userId, markedAt: null, markedById: null })
        .where(eq(studioFiles.id, file.id)),
    );
    result.replaced.push(name);
  }
  return result;
}

/** Every built document, as the folder it will be uploaded as. */
export async function studioZip(session: AuthenticatedSession, projectId: string) {
  assertStudio(session);
  const found = await getProject(session, projectId);
  if (!found) return null;
  const zip = new JSZip();
  for (const f of found.files) zip.file(f.kind === "source" ? `Programme Documents/${f.path}` : f.path, await getObject(f.storageKey));
  return { name: `${found.project.saqaId ?? "programme"} ${found.project.title}.zip`, bytes: await zip.generateAsync({ type: "uint8array" }) };
}

export type WaitingProgramme = { id: string; title: string; saqaId: string | null; ingestJobId: string | null; documents: number; approvedAt: Date };

/**
 * Programmes approved and built in the studio that are not yet qualifications
 * in the LMS (Roland, 17 December 2026: "There should be a list of
 * qualifications that have moved from the Studio and are waiting for upload.
 * I should be able to select from the available list and start the upload
 * process"). Shown under New qualification; one already started shows its
 * import to continue.
 */
export async function waitingForLms(session: AuthenticatedSession): Promise<WaitingProgramme[]> {
  if (!hasStudio(session)) return [];
  const projects = await listProjects(session);
  const out: WaitingProgramme[] = [];
  for (const p of projects) {
    // Only once the quality check has approved it (20 December 2026).
    if (!p.approvedAt || p.status !== "built" || !signedOff(p)) continue;
    const found = await getProject(session, p.id);
    if (!found || found.qualificationId) continue;
    // An upload discarded in the LMS leaves the programme waiting, not half uploaded.
    out.push({ id: p.id, title: p.title, saqaId: p.saqaId, ingestJobId: found.importStatus === "discarded" ? null : p.ingestJobId, documents: found.files.filter((f) => f.kind === "built").length, approvedAt: p.approvedAt });
  }
  return out;
}

/** Hands the programme to the folder import, exactly as an uploaded folder. Returns the import's id. */
export async function sendToLms(session: AuthenticatedSession, projectId: string): Promise<string> {
  assertStudio(session);
  const found = await getProject(session, projectId);
  if (!found) throw new StudioError("That project was not found.");
  if (!found.files.some((f) => f.kind === "built")) throw new StudioError("Build the programme first.");
  if (!found.project.approvedAt) throw new StudioError("The study units are not approved yet: approve them in step 1 first.");
  if (found.project.status !== "built" || running.has(projectId)) throw new StudioError("The programme is not finished building yet.");
  if (!signedOff(found.project)) throw new StudioError("The programme has not been approved for the LMS yet: its documents are checked and approved in the studio first.");
  // An upload already started is the one to carry on with, not a second copy beside it.
  if (found.qualificationId) throw new StudioError("The upload has already created the qualification.");
  if (found.project.ingestJobId && found.importStatus !== "discarded") return found.project.ingestJobId;
  const incoming: { path: string; bytes: Uint8Array }[] = [];
  const root = `${found.project.saqaId ?? ""} ${found.project.title}`.trim();
  for (const f of found.files) {
    if (f.path.startsWith("_") || /Development Notes/i.test(f.path)) continue;
    incoming.push({ path: `${root}/${f.kind === "source" ? `Programme Documents/${f.path}` : f.path}`, bytes: await getObject(f.storageKey) });
  }
  // A part built from its whole qualification's documents says so, or the LMS would file it as the whole.
  const source = found.project.source as ProgrammeSource;
  const part = typeof source.partChoice === "number" ? { number: source.partChoice, saqaId: source.saqaId, title: source.title } : undefined;
  const job = await ingestUpload(session, incoming, "qualification", root, part ? { part } : {});
  await setStatus(session, projectId, { ingestJobId: job.id });
  return job.id;
}
