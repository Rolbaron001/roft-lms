import { createHash, randomBytes } from "node:crypto";
import { and, asc, eq, gt, inArray, isNull, ne } from "drizzle-orm";
import { z } from "zod";
import { withPlatformScope, withTenant, type TenantDatabase } from "@/db/client";
import {
  checklistInvites,
  checklistTemplateItems,
  checklistTemplates,
  cohortArchives,
  cohortChecklistEntries,
  cohortChecklists,
  cohortFiles,
  cohortMembers,
  cohorts,
  notifications,
  organisations,
  qualifications,
  sessions,
  userRoles,
  users,
  type ChecklistContactDetails,
  type ChecklistHeader,
} from "@/db/schema";
import { recordAudit } from "./audit";
import { ChecklistDocumentError, readChecklistDocument } from "./checklist-document";
import { detectMedia } from "./media";
import { raise } from "./notifications";
import { assertPasswordAcceptable, hashPassword } from "./password";
import { PermissionDeniedError } from "./rbac";
import { assertSessionCan, revokeAllSessionsForUser, type AuthenticatedSession } from "./session";
import { buildStorageKey, getObject, putObject } from "./storage";

/**
 * A cohort's evidentiary checklist (job sheet D130; Roland and Heidi, 15
 * December 2026). See db/schema/cohort-checklist.ts for what it is for.
 *
 * Three people use it. Staff read the provider's checklist document into a
 * template and confirm it once; on a cohort they send a link to the outside
 * party (the employer's SDF or project manager). That person opens the link,
 * says who they are and chooses a password, and from then sees one page: the
 * cohort's checklist, where they give the employer's details and upload each
 * document. Staff provide their own documents on the same list, accept or
 * return what was given, and finalise it. The platform reminds the outside
 * party of what is outstanding and of what falls due later, and removes them
 * when the cohort is archived.
 */

export class ChecklistError extends Error {
  constructor(
    message: string,
    public readonly code: "not_found" | "invalid" | "not_permitted" | "conflict" = "invalid",
  ) {
    super(message);
    this.name = "ChecklistError";
  }
}

export { ChecklistDocumentError };

const DAY = 24 * 60 * 60 * 1000;
/** How long a link works. It is replaced by a fresh one with each reminder until used. */
export const INVITE_DAYS = 30;

const hash = (token: string) => createHash("sha256").update(token).digest("hex");

// ---------------------------------------------------------------- templates

export type TemplateSummary = {
  id: string;
  title: string;
  sourceFilename: string | null;
  confirmed: boolean;
  items: number;
  inUse: number;
  createdAt: Date;
};

export async function checklistTemplateList(session: AuthenticatedSession): Promise<TemplateSummary[]> {
  assertSessionCan(session, "checklist:manage");
  return withTenant(session.organisationId, async (tx) => {
    const templates = await tx
      .select()
      .from(checklistTemplates)
      .where(isNull(checklistTemplates.retiredAt))
      .orderBy(asc(checklistTemplates.createdAt));
    const items = await tx.select({ templateId: checklistTemplateItems.templateId }).from(checklistTemplateItems);
    const used = await tx.select({ templateId: cohortChecklists.templateId }).from(cohortChecklists);
    return templates.map((template) => ({
      id: template.id,
      title: template.title,
      sourceFilename: template.sourceFilename,
      confirmed: template.confirmedAt !== null,
      items: items.filter((item) => item.templateId === template.id).length,
      inUse: used.filter((one) => one.templateId === template.id).length,
      createdAt: template.createdAt,
    }));
  });
}

/** Reads a checklist document into a draft template. */
export async function createChecklistTemplate(
  session: AuthenticatedSession,
  input: { filename: string; bytes: Uint8Array; title?: string },
): Promise<{ id: string; items: number }> {
  assertSessionCan(session, "checklist:manage");
  if (!/\.docx$/i.test(input.filename)) {
    throw new ChecklistError("Upload the checklist as a Word document (.docx).");
  }
  return withTenant(session.organisationId, async (tx) => {
    const [provider] = await tx
      .select({ displayName: organisations.displayName, legalName: organisations.legalName })
      .from(organisations)
      .where(eq(organisations.id, session.organisationId));
    const read = readChecklistDocument(input.bytes, [provider?.displayName ?? "", provider?.legalName ?? ""]);
    const title = input.title?.trim() || input.filename.replace(/\.docx$/i, "");
    const [template] = await tx
      .insert(checklistTemplates)
      .values({ organisationId: session.organisationId, title, sourceFilename: input.filename, createdById: session.userId })
      .returning({ id: checklistTemplates.id });
    await tx.insert(checklistTemplateItems).values(
      read.map((item, position) => ({ organisationId: session.organisationId, templateId: template.id, position, ...item })),
    );
    await recordAudit(tx, {
      organisationId: session.organisationId,
      actorId: session.userId,
      action: "checklist.template_read",
      entityType: "checklist_template",
      entityId: template.id,
      after: { filename: input.filename, items: read.length },
    });
    return { id: template.id, items: read.length };
  });
}

export type TemplateItem = typeof checklistTemplateItems.$inferSelect;

export async function checklistTemplateDetail(session: AuthenticatedSession, templateId: string) {
  assertSessionCan(session, "checklist:manage");
  return withTenant(session.organisationId, async (tx) => {
    const [template] = await tx.select().from(checklistTemplates).where(eq(checklistTemplates.id, templateId));
    if (!template) throw new ChecklistError("No such checklist.", "not_found");
    const items = await tx
      .select()
      .from(checklistTemplateItems)
      .where(eq(checklistTemplateItems.templateId, templateId))
      .orderBy(asc(checklistTemplateItems.position));
    const [use] = await tx.select({ id: cohortChecklists.id }).from(cohortChecklists).where(eq(cohortChecklists.templateId, templateId)).limit(1);
    return { template, items, inUse: Boolean(use) };
  });
}

const itemChange = z.object({
  providedBy: z.enum(["contact", "provider"]),
  due: z.enum(["at_start", "during", "at_completion"]),
  perLearner: z.boolean(),
  learnershipOnly: z.boolean(),
});

/** What the platform guessed about one item, corrected. */
export async function updateChecklistItem(session: AuthenticatedSession, itemId: string, input: z.input<typeof itemChange>) {
  assertSessionCan(session, "checklist:manage");
  const parsed = itemChange.parse(input);
  await withTenant(session.organisationId, async (tx) => {
    const [item] = await tx.select().from(checklistTemplateItems).where(eq(checklistTemplateItems.id, itemId));
    if (!item) throw new ChecklistError("No such item.", "not_found");
    const [use] = await tx.select({ id: cohortChecklists.id }).from(cohortChecklists).where(eq(cohortChecklists.templateId, item.templateId)).limit(1);
    if (use) throw new ChecklistError("This checklist is in use on a cohort, so its documents can no longer change. Read the document again as a new checklist.", "conflict");
    await tx.update(checklistTemplateItems).set(parsed).where(eq(checklistTemplateItems.id, itemId));
    await recordAudit(tx, {
      organisationId: session.organisationId,
      actorId: session.userId,
      action: "checklist.item_changed",
      entityType: "checklist_template",
      entityId: item.templateId,
      before: { title: item.title, providedBy: item.providedBy, due: item.due, perLearner: item.perLearner, learnershipOnly: item.learnershipOnly },
      after: { title: item.title, ...parsed },
    });
  });
}

/** The one verification: the template may now be used on cohorts. */
export async function confirmChecklistTemplate(session: AuthenticatedSession, templateId: string) {
  assertSessionCan(session, "checklist:manage");
  await withTenant(session.organisationId, async (tx) => {
    const [done] = await tx
      .update(checklistTemplates)
      .set({ confirmedAt: new Date(), confirmedById: session.userId })
      .where(and(eq(checklistTemplates.id, templateId), isNull(checklistTemplates.confirmedAt)))
      .returning({ id: checklistTemplates.id });
    if (!done) throw new ChecklistError("That checklist is already confirmed, or does not exist.", "conflict");
    await recordAudit(tx, {
      organisationId: session.organisationId,
      actorId: session.userId,
      action: "checklist.template_confirmed",
      entityType: "checklist_template",
      entityId: templateId,
    });
  });
}

/** Takes a template out of use. Cohorts already on it keep it. */
export async function retireChecklistTemplate(session: AuthenticatedSession, templateId: string) {
  assertSessionCan(session, "checklist:manage");
  await withTenant(session.organisationId, async (tx) => {
    await tx.update(checklistTemplates).set({ retiredAt: new Date() }).where(eq(checklistTemplates.id, templateId));
    await recordAudit(tx, {
      organisationId: session.organisationId,
      actorId: session.userId,
      action: "checklist.template_retired",
      entityType: "checklist_template",
      entityId: templateId,
    });
  });
}

// ------------------------------------------------------------- the checklist

export type EntryStatus = "outstanding" | "provided" | "accepted" | "returned" | "not_applicable";

export type ChecklistLine = {
  itemId: string;
  section: string;
  title: string;
  purpose: string;
  providedBy: "contact" | "provider";
  due: "at_start" | "during" | "at_completion";
  learnershipOnly: boolean;
  /** Null for the cohort, or the learner it is for. */
  learnerId: string | null;
  learnerName: string | null;
  /** False when it is for learnerships only and the programme is not one. */
  applies: boolean;
  /** For learnerships only, and the contact has not said whether it is one. */
  awaitsLearnershipAnswer: boolean;
  entryId: string | null;
  status: EntryStatus;
  comment: string | null;
  reviewNote: string | null;
  files: { id: string; filename: string }[];
  providedAt: Date | null;
};

export type ChecklistView = {
  checklist: typeof cohortChecklists.$inferSelect;
  template: { id: string; title: string };
  cohort: { id: string; name: string; startDate: string; status: string; qualification: string | null };
  provider: string;
  contact: { name: string; email: string; identified: boolean; lastLoginAt: Date | null } | null;
  inviteSentAt: Date | null;
  lines: ChecklistLine[];
  /** Counts of what the contact still owes, of what applies. */
  outstanding: { contact: number; provider: number; total: number };
};

/** Whether this person may see and work on this checklist, and as whom. */
function roleOn(session: AuthenticatedSession, checklist: typeof cohortChecklists.$inferSelect): "staff" | "contact" {
  if (session.permissions.includes("checklist:manage")) return "staff";
  if (
    session.permissions.includes("checklist:contribute") &&
    checklist.contactUserId === session.userId &&
    checklist.contactRemovedAt === null
  ) {
    return "contact";
  }
  throw new PermissionDeniedError("checklist:contribute");
}

export function applies(item: { learnershipOnly: boolean }, header: ChecklistHeader): boolean {
  return !item.learnershipOnly || header.learnership !== "no";
}

async function loadView(tx: TenantDatabase, organisationId: string, checklist: typeof cohortChecklists.$inferSelect): Promise<ChecklistView> {
  const [template] = await tx
    .select({ id: checklistTemplates.id, title: checklistTemplates.title })
    .from(checklistTemplates)
    .where(eq(checklistTemplates.id, checklist.templateId));
  const [cohort] = await tx
    .select({ id: cohorts.id, name: cohorts.name, startDate: cohorts.startDate, status: cohorts.status, qualification: qualifications.title })
    .from(cohorts)
    .leftJoin(qualifications, eq(qualifications.id, cohorts.qualificationId))
    .where(eq(cohorts.id, checklist.cohortId));
  const [provider] = await tx.select({ name: organisations.legalName }).from(organisations).where(eq(organisations.id, organisationId));
  const items = await tx
    .select()
    .from(checklistTemplateItems)
    .where(eq(checklistTemplateItems.templateId, checklist.templateId))
    .orderBy(asc(checklistTemplateItems.position));
  const learners = await tx
    .select({ id: users.id, firstName: users.firstName, lastName: users.lastName })
    .from(cohortMembers)
    .innerJoin(users, eq(users.id, cohortMembers.userId))
    .where(and(eq(cohortMembers.cohortId, checklist.cohortId), isNull(cohortMembers.leftAt)))
    .orderBy(asc(users.lastName), asc(users.firstName));
  const entries = await tx.select().from(cohortChecklistEntries).where(eq(cohortChecklistEntries.checklistId, checklist.id));
  const fileIds = entries.flatMap((entry) => entry.fileIds);
  const files = fileIds.length
    ? await tx.select({ id: cohortFiles.id, filename: cohortFiles.filename }).from(cohortFiles).where(inArray(cohortFiles.id, fileIds))
    : [];
  const [contact] = checklist.contactUserId
    ? await tx
        .select({ firstName: users.firstName, lastName: users.lastName, email: users.email, passwordHash: users.passwordHash, lastLoginAt: users.lastLoginAt })
        .from(users)
        .where(eq(users.id, checklist.contactUserId))
    : [];
  const [invite] = await tx
    .select({ createdAt: checklistInvites.createdAt })
    .from(checklistInvites)
    .where(eq(checklistInvites.checklistId, checklist.id))
    .orderBy(asc(checklistInvites.createdAt));

  const header = checklist.header ?? {};
  const lines: ChecklistLine[] = [];
  for (const item of items) {
    const targets = item.perLearner ? learners.map((one) => ({ id: one.id as string | null, name: `${one.firstName} ${one.lastName}` as string | null })) : [{ id: null, name: null }];
    for (const target of targets) {
      const entry = entries.find((one) => one.itemId === item.id && one.learnerId === target.id);
      lines.push({
        itemId: item.id,
        section: item.section,
        title: item.title,
        purpose: item.purpose,
        providedBy: item.providedBy,
        due: item.due,
        learnershipOnly: item.learnershipOnly,
        learnerId: target.id,
        learnerName: target.name,
        applies: applies(item, header),
        awaitsLearnershipAnswer: item.learnershipOnly && !header.learnership,
        entryId: entry?.id ?? null,
        status: (entry?.status ?? "outstanding") as EntryStatus,
        comment: entry?.comment ?? null,
        reviewNote: entry?.reviewNote ?? null,
        files: (entry?.fileIds ?? []).map((id) => files.find((file) => file.id === id)).filter((file): file is { id: string; filename: string } => Boolean(file)),
        providedAt: entry?.providedAt ?? null,
      });
    }
  }
  const open = (line: ChecklistLine) => line.applies && (line.status === "outstanding" || line.status === "returned");
  const owedBy = (who: "contact" | "provider") => lines.filter((line) => line.providedBy === who && open(line)).length;

  return {
    checklist,
    template: template ?? { id: checklist.templateId, title: "" },
    cohort: {
      id: cohort?.id ?? checklist.cohortId,
      name: cohort?.name ?? "",
      startDate: cohort?.startDate ?? "",
      status: cohort?.status ?? "planned",
      qualification: cohort?.qualification ?? null,
    },
    provider: provider?.name ?? "",
    contact: contact
      ? {
          name: `${contact.firstName} ${contact.lastName}`.trim(),
          email: contact.email,
          identified: Boolean(contact.passwordHash),
          lastLoginAt: contact.lastLoginAt,
        }
      : null,
    inviteSentAt: invite?.createdAt ?? null,
    lines,
    outstanding: { contact: owedBy("contact"), provider: owedBy("provider"), total: owedBy("contact") + owedBy("provider") },
  };
}

/** The cohort's checklist for staff, or null with the templates to start one from. */
export async function cohortChecklistForStaff(session: AuthenticatedSession, cohortId: string) {
  assertSessionCan(session, "checklist:manage");
  return withTenant(session.organisationId, async (tx) => {
    const [cohort] = await tx.select({ id: cohorts.id, name: cohorts.name }).from(cohorts).where(eq(cohorts.id, cohortId));
    if (!cohort) throw new ChecklistError("No such cohort.", "not_found");
    const [checklist] = await tx.select().from(cohortChecklists).where(eq(cohortChecklists.cohortId, cohortId));
    const templates = await tx
      .select({ id: checklistTemplates.id, title: checklistTemplates.title, confirmedAt: checklistTemplates.confirmedAt })
      .from(checklistTemplates)
      .where(isNull(checklistTemplates.retiredAt))
      .orderBy(asc(checklistTemplates.title));
    return {
      cohort,
      view: checklist ? await loadView(tx, session.organisationId, checklist) : null,
      templates: templates.map((one) => ({ id: one.id, title: one.title, confirmed: one.confirmedAt !== null })),
    };
  });
}

/** The cohort contact's own checklists: usually one. */
export async function myChecklists(session: AuthenticatedSession): Promise<ChecklistView[]> {
  assertSessionCan(session, "checklist:contribute");
  return withTenant(session.organisationId, async (tx) => {
    const mine = await tx
      .select()
      .from(cohortChecklists)
      .where(and(eq(cohortChecklists.contactUserId, session.userId), isNull(cohortChecklists.contactRemovedAt)))
      .orderBy(asc(cohortChecklists.createdAt));
    const views: ChecklistView[] = [];
    for (const checklist of mine) views.push(await loadView(tx, session.organisationId, checklist));
    return views;
  });
}

// ------------------------------------------------------------ the invitation

const startInput = z.object({
  cohortId: z.string().uuid(),
  templateId: z.string().uuid(),
  email: z.string().trim().toLowerCase().email("Give the email address the link goes to."),
  message: z.string().trim().max(2000).optional(),
});

/**
 * Starts the cohort's checklist and sends the link. The person is added under
 * People at once, with the Cohort contact role and no password, so that every
 * message to them goes the platform's usual way; the link is how they say who
 * they are and choose a password.
 */
export async function startCohortChecklist(session: AuthenticatedSession, input: z.input<typeof startInput>, now = new Date()) {
  assertSessionCan(session, "checklist:manage");
  const parsed = startInput.parse(input);
  return withTenant(session.organisationId, async (tx) => {
    const [cohort] = await tx.select({ id: cohorts.id, name: cohorts.name }).from(cohorts).where(eq(cohorts.id, parsed.cohortId));
    if (!cohort) throw new ChecklistError("No such cohort.", "not_found");
    const [template] = await tx.select().from(checklistTemplates).where(eq(checklistTemplates.id, parsed.templateId));
    if (!template || template.retiredAt) throw new ChecklistError("Choose a checklist.", "invalid");
    if (!template.confirmedAt) throw new ChecklistError("That checklist has not been confirmed yet. Confirm it under Evidentiary checklists first.", "invalid");
    const [existing] = await tx.select({ id: cohortChecklists.id }).from(cohortChecklists).where(eq(cohortChecklists.cohortId, cohort.id));
    if (existing) throw new ChecklistError("This cohort already has a checklist.", "conflict");

    const contactUserId = await contactFor(tx, session, parsed.email, now);
    const [checklist] = await tx
      .insert(cohortChecklists)
      .values({
        organisationId: session.organisationId,
        cohortId: cohort.id,
        templateId: template.id,
        contactEmail: parsed.email,
        contactUserId,
        createdById: session.userId,
      })
      .returning();
    await sendInvite(tx, session.organisationId, session.userId, checklist.id, contactUserId, cohort.name, parsed.message ?? "", now);
    await recordAudit(tx, {
      organisationId: session.organisationId,
      actorId: session.userId,
      action: "checklist.started",
      entityType: "cohort",
      entityId: cohort.id,
      after: { checklistId: checklist.id, templateId: template.id, contactEmail: parsed.email },
    });
    return checklist.id;
  });
}

/** The person the link goes to: found by address, or added with the role and no password. */
async function contactFor(tx: TenantDatabase, session: AuthenticatedSession, email: string, now: Date): Promise<string> {
  const [person] = await tx.select({ id: users.id, status: users.status }).from(users).where(eq(users.email, email));
  let userId = person?.id;
  if (person && person.status !== "active") {
    throw new ChecklistError("That address belongs to somebody whose account is not active. Use another address, or reactivate them under People.", "conflict");
  }
  if (!userId) {
    const [created] = await tx
      .insert(users)
      .values({
        organisationId: session.organisationId,
        email,
        passwordHash: null,
        // Until they say who they are on opening the link.
        firstName: email.split("@")[0],
        lastName: "",
        status: "active",
      })
      .returning({ id: users.id });
    userId = created.id;
  }
  const [held] = await tx
    .select({ id: userRoles.id })
    .from(userRoles)
    .where(and(eq(userRoles.userId, userId), eq(userRoles.role, "cohort_contact"), isNull(userRoles.revokedAt)));
  if (!held) {
    await tx.insert(userRoles).values({ organisationId: session.organisationId, userId, role: "cohort_contact", grantedAt: now });
  }
  return userId;
}

async function sendInvite(
  tx: TenantDatabase,
  organisationId: string,
  actorId: string | null,
  checklistId: string,
  contactUserId: string,
  cohortName: string,
  message: string,
  now: Date,
  reminder = false,
) {
  await tx
    .update(checklistInvites)
    .set({ revokedAt: now })
    .where(and(eq(checklistInvites.checklistId, checklistId), isNull(checklistInvites.usedAt), isNull(checklistInvites.revokedAt)));
  const token = randomBytes(32).toString("base64url");
  const [invite] = await tx
    .insert(checklistInvites)
    .values({
      organisationId,
      checklistId,
      tokenHash: hash(token),
      expiresAt: new Date(now.getTime() + INVITE_DAYS * DAY),
      createdById: actorId,
      createdAt: now,
    })
    .returning({ id: checklistInvites.id });
  const [provider] = await tx.select({ name: organisations.displayName }).from(organisations).where(eq(organisations.id, organisationId));
  const body = [
    reminder
      ? `This is a reminder that ${provider?.name ?? "your training provider"} still needs the documents for ${cohortName}.`
      : `${provider?.name ?? "Your training provider"} asks you to provide the documents for ${cohortName}: the evidentiary checklist for the B-BBEE scorecard and the SARS learnership audit pack.`,
    message,
    `Open the link below. The first time, you give your name and contact details and choose a password; after that you sign in with your email address. The link works for ${INVITE_DAYS} days.`,
    "You can save your progress and come back as often as you need.",
  ]
    .filter(Boolean)
    .join("\n\n");
  await raise(tx, {
    organisationId,
    userId: contactUserId,
    kind: reminder ? "checklist.reminder" : "checklist.invite",
    subject: reminder ? `Reminder: documents for ${cohortName}` : `Documents for ${cohortName}`,
    body,
    linkPath: `/checklist/start/${token}`,
    entityType: "checklist_invite",
    entityId: invite.id,
    dedupeKey: `checklist.invite:${invite.id}`,
    channels: ["email", "in_app"],
  });
}

/** Sends the link again, to the same person or, before they have opened it, to another address. */
export async function resendChecklistLink(session: AuthenticatedSession, checklistId: string, email?: string, now = new Date()) {
  assertSessionCan(session, "checklist:manage");
  await withTenant(session.organisationId, async (tx) => {
    const [checklist] = await tx.select().from(cohortChecklists).where(eq(cohortChecklists.id, checklistId));
    if (!checklist) throw new ChecklistError("No such checklist.", "not_found");
    const [cohort] = await tx.select({ name: cohorts.name }).from(cohorts).where(eq(cohorts.id, checklist.cohortId));
    let contactUserId = checklist.contactUserId;
    const address = email?.trim().toLowerCase();
    if (address && address !== checklist.contactEmail) {
      const [current] = contactUserId ? await tx.select({ passwordHash: users.passwordHash }).from(users).where(eq(users.id, contactUserId)) : [];
      if (current?.passwordHash) {
        throw new ChecklistError("The contact has already opened the link. Their address is theirs to change.", "conflict");
      }
      if (!z.string().email().safeParse(address).success) throw new ChecklistError("Give a valid email address.");
      contactUserId = await contactFor(tx, session, address, now);
      await tx
        .update(cohortChecklists)
        .set({ contactEmail: address, contactUserId, updatedAt: now })
        .where(eq(cohortChecklists.id, checklistId));
    }
    if (!contactUserId) throw new ChecklistError("This checklist has no contact.", "invalid");
    await sendInvite(tx, session.organisationId, session.userId, checklistId, contactUserId, cohort?.name ?? "the cohort", "", now);
    await recordAudit(tx, {
      organisationId: session.organisationId,
      actorId: session.userId,
      action: "checklist.link_sent",
      entityType: "cohort_checklist",
      entityId: checklistId,
      after: { email: address ?? checklist.contactEmail },
    });
  });
}

/** What the link's page needs to know. */
export async function inviteState(
  organisationId: string,
  token: string,
  now = new Date(),
): Promise<
  | { state: "ok"; email: string; cohortName: string; hasPassword: boolean; firstName: string; lastName: string; details: ChecklistContactDetails }
  | { state: "used" | "expired" | "unknown" }
> {
  return withTenant(organisationId, async (tx) => {
    const [row] = await tx
      .select({
        usedAt: checklistInvites.usedAt,
        revokedAt: checklistInvites.revokedAt,
        expiresAt: checklistInvites.expiresAt,
        email: users.email,
        firstName: users.firstName,
        lastName: users.lastName,
        passwordHash: users.passwordHash,
        details: cohortChecklists.contactDetails,
        removed: cohortChecklists.contactRemovedAt,
        cohortName: cohorts.name,
      })
      .from(checklistInvites)
      .innerJoin(cohortChecklists, eq(cohortChecklists.id, checklistInvites.checklistId))
      .innerJoin(users, eq(users.id, cohortChecklists.contactUserId))
      .innerJoin(cohorts, eq(cohorts.id, cohortChecklists.cohortId))
      .where(eq(checklistInvites.tokenHash, hash(token)));
    if (!row) return { state: "unknown" };
    if (row.usedAt) return { state: "used" };
    if (row.revokedAt || row.removed || row.expiresAt <= now) return { state: "expired" };
    return {
      state: "ok",
      email: row.email,
      cohortName: row.cohortName,
      hasPassword: Boolean(row.passwordHash),
      firstName: row.passwordHash ? row.firstName : "",
      lastName: row.passwordHash ? row.lastName : "",
      details: row.details ?? {},
    };
  });
}

const identityInput = z.object({
  firstName: z.string().trim().min(1, "Give your first name.").max(120),
  lastName: z.string().trim().min(1, "Give your surname.").max(120),
  idNumber: z.string().trim().min(6, "Give your ID or passport number.").max(40),
  cellNumber: z.string().trim().min(7, "Give your cell number.").max(30),
  designation: z.string().trim().min(1, "Give your designation.").max(120),
  companyName: z.string().trim().min(1, "Give your company's name.").max(200),
  capacity: z.enum(["project_manager", "employer"], { message: "Say whether you act as project manager or for the employer." }),
  password: z.string().optional(),
});

/**
 * The first visit by the link: the person says who they are and, if they
 * have none yet, chooses a password. Spends the link and returns their
 * address, so the page can sign them in.
 */
export async function identifyFromInvite(
  organisationId: string,
  token: string,
  input: z.input<typeof identityInput>,
  now = new Date(),
): Promise<{ email: string; userId: string }> {
  const parsed = identityInput.parse(input);
  const result = await withTenant(organisationId, async (tx) => {
    const [row] = await tx
      .select({ inviteId: checklistInvites.id, checklistId: cohortChecklists.id, userId: users.id, email: users.email, passwordHash: users.passwordHash })
      .from(checklistInvites)
      .innerJoin(cohortChecklists, eq(cohortChecklists.id, checklistInvites.checklistId))
      .innerJoin(users, eq(users.id, cohortChecklists.contactUserId))
      .where(
        and(
          eq(checklistInvites.tokenHash, hash(token)),
          isNull(checklistInvites.usedAt),
          isNull(checklistInvites.revokedAt),
          gt(checklistInvites.expiresAt, now),
          isNull(cohortChecklists.contactRemovedAt),
        ),
      );
    if (!row) throw new ChecklistError("This link has been used or has expired. Ask your provider to send a new one.", "not_found");

    let passwordHash = row.passwordHash;
    if (!passwordHash) {
      if (!parsed.password) throw new ChecklistError("Choose a password.");
      assertPasswordAcceptable(parsed.password);
      passwordHash = await hashPassword(parsed.password);
    }
    await tx.update(checklistInvites).set({ usedAt: now }).where(eq(checklistInvites.id, row.inviteId));
    await tx
      .update(users)
      .set({ firstName: parsed.firstName, lastName: parsed.lastName, nationalId: parsed.idNumber, jobTitle: parsed.designation, passwordHash, mustChangePassword: false, updatedAt: now })
      .where(eq(users.id, row.userId));
    const details: ChecklistContactDetails = {
      idNumber: parsed.idNumber,
      cellNumber: parsed.cellNumber,
      designation: parsed.designation,
      companyName: parsed.companyName,
      capacity: parsed.capacity,
    };
    await tx.update(cohortChecklists).set({ contactDetails: details, updatedAt: now }).where(eq(cohortChecklists.id, row.checklistId));
    await recordAudit(tx, {
      organisationId,
      actorId: row.userId,
      action: "checklist.contact_identified",
      entityType: "cohort_checklist",
      entityId: row.checklistId,
      after: { capacity: parsed.capacity, companyName: parsed.companyName },
    });
    return { email: row.email, userId: row.userId, passwordSet: !row.passwordHash };
  });
  if (result.passwordSet) await revokeAllSessionsForUser(organisationId, result.userId, "password_set_from_link", result.userId);
  return { email: result.email, userId: result.userId };
}

// ------------------------------------------------------------- the work itself

async function loadChecklist(tx: TenantDatabase, checklistId: string) {
  const [checklist] = await tx.select().from(cohortChecklists).where(eq(cohortChecklists.id, checklistId));
  if (!checklist) throw new ChecklistError("No such checklist.", "not_found");
  return checklist;
}

const headerInput = z.object({
  employerName: z.string().trim().max(200).optional(),
  employerAddress: z.string().trim().max(500).optional(),
  projectManaged: z.enum(["yes", "no"]).optional(),
  funder: z.string().trim().max(200).optional(),
  industryFunded: z.enum(["yes", "no"]).optional(),
  qpFunded: z.enum(["yes", "no"]).optional(),
  learnership: z.enum(["yes", "no"]).optional(),
  constituentQp: z.string().trim().max(200).optional(),
  comments: z.string().trim().max(4000).optional(),
});

/** The employer's details on the checklist's header. */
export async function saveChecklistHeader(session: AuthenticatedSession, checklistId: string, input: z.input<typeof headerInput>) {
  const parsed = headerInput.parse(input);
  await withTenant(session.organisationId, async (tx) => {
    const checklist = await loadChecklist(tx, checklistId);
    roleOn(session, checklist);
    if (checklist.finalisedAt) throw new ChecklistError("This checklist has been finalised.", "conflict");
    const { comments, ...header } = parsed;
    const clean = Object.fromEntries(Object.entries(header).filter(([, value]) => value !== undefined && value !== "")) as ChecklistHeader;
    await tx
      .update(cohortChecklists)
      .set({ header: clean, contactComments: comments || null, updatedAt: new Date() })
      .where(eq(cohortChecklists.id, checklistId));
    await recordAudit(tx, {
      organisationId: session.organisationId,
      actorId: session.userId,
      action: "checklist.header_saved",
      entityType: "cohort_checklist",
      entityId: checklistId,
      before: checklist.header,
      after: clean,
    });
  });
}

const provideInput = z.object({
  checklistId: z.string().uuid(),
  itemId: z.string().uuid(),
  learnerId: z.string().uuid().nullable().optional(),
  comment: z.string().trim().max(2000).optional(),
});

/**
 * Documents provided against one line, with a comment. Each file is filed in
 * the cohort's own folder ("Evidentiary documents"), so it is in the cohort
 * file and its archive like any other. Files add to what is there: monthly
 * payslips go on the same line month after month.
 */
export async function provideChecklistDocuments(
  session: AuthenticatedSession,
  input: z.input<typeof provideInput> & { files: { filename: string; bytes: Uint8Array }[] },
  now = new Date(),
) {
  const parsed = provideInput.parse(input);
  return withTenant(session.organisationId, async (tx) => {
    const checklist = await loadChecklist(tx, parsed.checklistId);
    const as = roleOn(session, checklist);
    if (checklist.finalisedAt) throw new ChecklistError("This checklist has been finalised.", "conflict");
    const [item] = await tx
      .select()
      .from(checklistTemplateItems)
      .where(and(eq(checklistTemplateItems.id, parsed.itemId), eq(checklistTemplateItems.templateId, checklist.templateId)));
    if (!item) throw new ChecklistError("That document is not on this checklist.", "not_found");
    const learnerId = item.perLearner ? (parsed.learnerId ?? null) : null;
    if (item.perLearner) {
      if (!learnerId) throw new ChecklistError("Say which learner this is for.");
      const [member] = await tx
        .select({ id: cohortMembers.id })
        .from(cohortMembers)
        .where(and(eq(cohortMembers.cohortId, checklist.cohortId), eq(cohortMembers.userId, learnerId)));
      if (!member) throw new ChecklistError("That learner is not on this cohort.", "invalid");
    }
    if (input.files.length === 0 && !parsed.comment) throw new ChecklistError("Choose a file, or write a comment.");

    const [learner] = learnerId ? await tx.select({ firstName: users.firstName, lastName: users.lastName }).from(users).where(eq(users.id, learnerId)) : [];
    const filed: string[] = [];
    for (const file of input.files) {
      const detected = detectMedia(file.bytes, file.filename);
      if (!detected.ok) throw new ChecklistError(`${file.filename} was not accepted: ${detected.reason}`);
      const key = buildStorageKey(session.organisationId, `cohort-${checklist.cohortId}`, file.filename, "programme");
      const put = await putObject(key, file.bytes, detected.mimeType);
      const [created] = await tx
        .insert(cohortFiles)
        .values({
          organisationId: session.organisationId,
          cohortId: checklist.cohortId,
          kind: "audit_pack",
          title: learner ? `${item.title}: ${learner.firstName} ${learner.lastName}` : item.title,
          storageKey: key,
          filename: file.filename,
          mimeType: detected.mimeType,
          sizeBytes: file.bytes.byteLength,
          sha256: put.sha256,
          uploadedById: session.userId,
        })
        .returning({ id: cohortFiles.id });
      filed.push(created.id);
    }

    const [entry] = await tx
      .select()
      .from(cohortChecklistEntries)
      .where(
        and(
          eq(cohortChecklistEntries.checklistId, checklist.id),
          eq(cohortChecklistEntries.itemId, item.id),
          learnerId ? eq(cohortChecklistEntries.learnerId, learnerId) : isNull(cohortChecklistEntries.learnerId),
        ),
      );
    const fileIds = [...(entry?.fileIds ?? []), ...filed];
    const status: EntryStatus = fileIds.length > 0 ? "provided" : (entry?.status ?? "outstanding");
    const values = {
      fileIds,
      comment: parsed.comment || entry?.comment || null,
      status,
      providedAt: filed.length ? now : (entry?.providedAt ?? null),
      providedById: filed.length ? session.userId : (entry?.providedById ?? null),
      updatedAt: now,
    };
    if (entry) {
      await tx.update(cohortChecklistEntries).set(values).where(eq(cohortChecklistEntries.id, entry.id));
    } else {
      await tx.insert(cohortChecklistEntries).values({ organisationId: session.organisationId, checklistId: checklist.id, itemId: item.id, learnerId, ...values });
    }
    await recordAudit(tx, {
      organisationId: session.organisationId,
      actorId: session.userId,
      action: "checklist.documents_provided",
      entityType: "cohort_checklist",
      entityId: checklist.id,
      after: { item: item.title, learnerId, files: filed.length, withComment: Boolean(parsed.comment) },
    });

    // Staff hear when the contact provides something.
    if (as === "contact" && filed.length > 0 && checklist.createdById) {
      const [cohort] = await tx.select({ name: cohorts.name }).from(cohorts).where(eq(cohorts.id, checklist.cohortId));
      await raise(tx, {
        organisationId: session.organisationId,
        userId: checklist.createdById,
        kind: "checklist.provided",
        subject: `${item.title} provided for ${cohort?.name ?? "a cohort"}`,
        body: `${filed.length} document${filed.length === 1 ? "" : "s"} provided${learner ? ` for ${learner.firstName} ${learner.lastName}` : ""}. Accept or return it on the cohort's checklist.`,
        linkPath: `/cohorts/${checklist.cohortId}/checklist`,
        entityType: "cohort_checklist",
        entityId: checklist.id,
        dedupeKey: `checklist.provided:${checklist.id}:${filed[0]}`,
      });
    }
    return { filed: filed.length };
  });
}

const reviewInput = z.object({
  checklistId: z.string().uuid(),
  itemId: z.string().uuid(),
  learnerId: z.string().uuid().nullable().optional(),
  decision: z.enum(["accepted", "returned", "not_applicable", "outstanding"]),
  note: z.string().trim().max(2000).optional(),
});

/** Staff accept a document, return it with the reason, or mark the line not applicable. */
export async function reviewChecklistLine(session: AuthenticatedSession, input: z.input<typeof reviewInput>, now = new Date()) {
  assertSessionCan(session, "checklist:manage");
  const parsed = reviewInput.parse(input);
  if (parsed.decision === "returned" && !parsed.note) throw new ChecklistError("Say why it is returned, so the contact can put it right.");
  await withTenant(session.organisationId, async (tx) => {
    const checklist = await loadChecklist(tx, parsed.checklistId);
    const [item] = await tx
      .select()
      .from(checklistTemplateItems)
      .where(and(eq(checklistTemplateItems.id, parsed.itemId), eq(checklistTemplateItems.templateId, checklist.templateId)));
    if (!item) throw new ChecklistError("That document is not on this checklist.", "not_found");
    const learnerId = item.perLearner ? (parsed.learnerId ?? null) : null;
    const [entry] = await tx
      .select()
      .from(cohortChecklistEntries)
      .where(
        and(
          eq(cohortChecklistEntries.checklistId, checklist.id),
          eq(cohortChecklistEntries.itemId, item.id),
          learnerId ? eq(cohortChecklistEntries.learnerId, learnerId) : isNull(cohortChecklistEntries.learnerId),
        ),
      );
    if (parsed.decision === "accepted" && !entry?.fileIds.length) throw new ChecklistError("Nothing has been provided to accept.");
    const values = { status: parsed.decision, reviewNote: parsed.note || null, reviewedAt: now, reviewedById: session.userId, updatedAt: now };
    let entryId = entry?.id;
    if (entry) {
      await tx.update(cohortChecklistEntries).set(values).where(eq(cohortChecklistEntries.id, entry.id));
    } else {
      const [made] = await tx
        .insert(cohortChecklistEntries)
        .values({ organisationId: session.organisationId, checklistId: checklist.id, itemId: item.id, learnerId, ...values })
        .returning({ id: cohortChecklistEntries.id });
      entryId = made.id;
    }
    await recordAudit(tx, {
      organisationId: session.organisationId,
      actorId: session.userId,
      action: `checklist.line_${parsed.decision}`,
      entityType: "cohort_checklist",
      entityId: checklist.id,
      after: { item: item.title, learnerId, note: parsed.note ?? null },
    });
    if (parsed.decision === "returned" && checklist.contactUserId && !checklist.contactRemovedAt) {
      const [cohort] = await tx.select({ name: cohorts.name }).from(cohorts).where(eq(cohorts.id, checklist.cohortId));
      await raise(tx, {
        organisationId: session.organisationId,
        userId: checklist.contactUserId,
        kind: "checklist.returned",
        subject: `${item.title} returned: ${cohort?.name ?? "your cohort"}`,
        body: `${item.title} was returned to you with this note:\n\n${parsed.note}\n\nPlease provide it again on the checklist.`,
        linkPath: "/checklist",
        entityType: "cohort_checklist_entry",
        entityId: entryId,
        dedupeKey: `checklist.returned:${entryId}:${now.getTime()}`,
        channels: ["email", "in_app"],
      });
    }
  });
}

/** Takes a file off a line, before it is accepted. */
export async function removeChecklistFile(session: AuthenticatedSession, checklistId: string, fileId: string) {
  await withTenant(session.organisationId, async (tx) => {
    const checklist = await loadChecklist(tx, checklistId);
    const as = roleOn(session, checklist);
    if (checklist.finalisedAt) throw new ChecklistError("This checklist has been finalised.", "conflict");
    const entries = await tx.select().from(cohortChecklistEntries).where(eq(cohortChecklistEntries.checklistId, checklistId));
    const entry = entries.find((one) => one.fileIds.includes(fileId));
    if (!entry) throw new ChecklistError("That file is not on this checklist.", "not_found");
    if (as === "contact" && entry.status === "accepted") throw new ChecklistError("That document has been accepted. Ask your provider if it needs to change.", "conflict");
    const fileIds = entry.fileIds.filter((id) => id !== fileId);
    await tx
      .update(cohortChecklistEntries)
      .set({ fileIds, status: fileIds.length ? entry.status : "outstanding", updatedAt: new Date() })
      .where(eq(cohortChecklistEntries.id, entry.id));
    await tx.delete(cohortFiles).where(and(eq(cohortFiles.id, fileId), isNull(cohortFiles.archivedAt)));
    await recordAudit(tx, {
      organisationId: session.organisationId,
      actorId: session.userId,
      action: "checklist.file_removed",
      entityType: "cohort_checklist",
      entityId: checklistId,
      after: { fileId },
    });
  });
}

/** A document on a checklist, for the person allowed to see that checklist. */
export async function readChecklistFile(session: AuthenticatedSession, checklistId: string, fileId: string) {
  const row = await withTenant(session.organisationId, async (tx) => {
    const checklist = await loadChecklist(tx, checklistId);
    roleOn(session, checklist);
    const entries = await tx.select({ fileIds: cohortChecklistEntries.fileIds }).from(cohortChecklistEntries).where(eq(cohortChecklistEntries.checklistId, checklistId));
    if (!entries.some((entry) => entry.fileIds.includes(fileId))) throw new ChecklistError("That file is not on this checklist.", "not_found");
    const [file] = await tx.select().from(cohortFiles).where(eq(cohortFiles.id, fileId));
    if (!file) throw new ChecklistError("That file is no longer held.", "not_found");
    if (file.archivedAt) throw new ChecklistError("That file is in the cohort's archive.", "not_found");
    return file;
  });
  return { filename: row.filename, mimeType: row.mimeType, bytes: await getObject(row.storageKey) };
}

/** The provider's representative signs the checklist off. */
export async function finaliseChecklist(session: AuthenticatedSession, checklistId: string, reopen = false) {
  assertSessionCan(session, "checklist:manage");
  await withTenant(session.organisationId, async (tx) => {
    await loadChecklist(tx, checklistId);
    await tx
      .update(cohortChecklists)
      .set(reopen ? { finalisedAt: null, finalisedById: null, updatedAt: new Date() } : { finalisedAt: new Date(), finalisedById: session.userId, updatedAt: new Date() })
      .where(eq(cohortChecklists.id, checklistId));
    await recordAudit(tx, {
      organisationId: session.organisationId,
      actorId: session.userId,
      action: reopen ? "checklist.reopened" : "checklist.finalised",
      entityType: "cohort_checklist",
      entityId: checklistId,
    });
  });
}

// ------------------------------------------------------------ reminders and removal

const DUE_WORDS: Record<"at_start" | "during" | "at_completion", string> = {
  at_start: "Still outstanding",
  during: "To keep up to date while the programme runs",
  at_completion: "Due now the programme has ended",
};

function isoWeek(date: Date): string {
  const day = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const weekday = day.getUTCDay() || 7;
  day.setUTCDate(day.getUTCDate() + 4 - weekday);
  const yearStart = new Date(Date.UTC(day.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((day.getTime() - yearStart.getTime()) / DAY + 1) / 7);
  return `${day.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

export type ChecklistSweep = { reminded: number; linksResent: number; removed: number };

/**
 * Reminds each cohort contact of what is outstanding, and removes those whose
 * cohort has ended. Run daily with the notification sweep; every message
 * carries a key for its week or month, so running it more often sends nothing
 * twice.
 *
 * - Somebody who has not opened their link yet gets a fresh link once a week.
 * - Documents wanted at the start, while any is outstanding or returned:
 *   once a week.
 * - Documents kept up to date while the programme runs (payslips, registers):
 *   once a month, while the cohort is running.
 * - Documents wanted at completion: once a week from when the cohort is
 *   finished, while any is outstanding.
 * - When the cohort is archived or cancelled, the contact is removed: their
 *   personal details are cleared, their sittings ended and their link closed.
 *   The documents they provided stay with the cohort.
 */
export async function checklistSweep(organisationId: string, now = new Date()): Promise<ChecklistSweep> {
  const result: ChecklistSweep = { reminded: 0, linksResent: 0, removed: 0 };
  await withTenant(organisationId, async (tx) => {
    const live = await tx.select().from(cohortChecklists).where(isNull(cohortChecklists.contactRemovedAt));
    for (const checklist of live) {
      const [cohort] = await tx.select({ name: cohorts.name, status: cohorts.status }).from(cohorts).where(eq(cohorts.id, checklist.cohortId));
      if (!cohort) continue;
      const [archived] = await tx
        .select({ id: cohortArchives.id })
        .from(cohortArchives)
        .where(and(eq(cohortArchives.cohortId, checklist.cohortId), inArray(cohortArchives.status, ["verified", "removed"])))
        .limit(1);
      if (archived || cohort.status === "cancelled") {
        if (checklist.contactUserId) await removeContact(tx, organisationId, checklist, now);
        else await tx.update(cohortChecklists).set({ contactRemovedAt: now }).where(eq(cohortChecklists.id, checklist.id));
        result.removed += 1;
        continue;
      }
      if (!checklist.contactUserId || checklist.finalisedAt) continue;

      const [contact] = await tx.select({ passwordHash: users.passwordHash, status: users.status }).from(users).where(eq(users.id, checklist.contactUserId));
      if (!contact || contact.status !== "active") continue;
      const week = isoWeek(now);

      if (!contact.passwordHash) {
        const [recent] = await tx
          .select({ createdAt: checklistInvites.createdAt })
          .from(checklistInvites)
          .where(and(eq(checklistInvites.checklistId, checklist.id), gt(checklistInvites.createdAt, new Date(now.getTime() - 7 * DAY))))
          .limit(1);
        if (!recent) {
          await sendInvite(tx, organisationId, null, checklist.id, checklist.contactUserId, cohort.name, "", now, true);
          result.linksResent += 1;
        }
        continue;
      }

      const view = await loadView(tx, organisationId, checklist);
      const owed = view.lines.filter((line) => line.providedBy === "contact" && line.applies);
      const open = (line: ChecklistLine) => line.status === "outstanding" || line.status === "returned";
      const finished = cohort.status === "finished";
      const groups: { due: "at_start" | "during" | "at_completion"; key: string; lines: ChecklistLine[] }[] = [
        { due: "at_start", key: `start:${week}`, lines: owed.filter((line) => line.due === "at_start" && open(line)) },
        {
          due: "during",
          key: `during:${now.toISOString().slice(0, 7)}`,
          lines: cohort.status === "running" ? owed.filter((line) => line.due === "during") : [],
        },
        { due: "at_completion", key: `end:${week}`, lines: finished ? owed.filter((line) => line.due === "at_completion" && open(line)) : [] },
      ];
      for (const group of groups) {
        if (group.lines.length === 0) continue;
        const dedupeKey = `checklist.reminder:${checklist.id}:${group.key}`;
        const [sent] = await tx.select({ id: notifications.id }).from(notifications).where(eq(notifications.dedupeKey, dedupeKey)).limit(1);
        if (sent) continue;
        const names = [...new Set(group.lines.map((line) => line.title))];
        const missingHeader = group.due === "at_start" && (!checklist.header?.employerName || !checklist.header?.learnership);
        const body = [
          `${DUE_WORDS[group.due]} for ${cohort.name}:`,
          names.map((name) => `- ${name}`).join("\n"),
          missingHeader ? "The employer's details at the top of the checklist are not complete yet either." : "",
          "Sign in and open the checklist to provide them.",
        ]
          .filter(Boolean)
          .join("\n\n");
        await raise(tx, {
          organisationId,
          userId: checklist.contactUserId,
          kind: "checklist.reminder",
          subject: `${group.due === "during" ? "This month's documents" : "Documents outstanding"}: ${cohort.name}`,
          body,
          linkPath: "/checklist",
          entityType: "cohort_checklist",
          entityId: checklist.id,
          dedupeKey,
          channels: ["email", "in_app"],
        });
        result.reminded += 1;
      }
    }
  });
  return result;
}

/**
 * The end of a contact's time on the platform. If they are still the contact
 * on another cohort that is running, only this checklist lets them go;
 * otherwise their account is cleared as an erasure would clear it.
 */
async function removeContact(tx: TenantDatabase, organisationId: string, checklist: typeof cohortChecklists.$inferSelect, now: Date) {
  const userId = checklist.contactUserId!;
  await tx.update(cohortChecklists).set({ contactRemovedAt: now, updatedAt: now }).where(eq(cohortChecklists.id, checklist.id));
  await tx
    .update(checklistInvites)
    .set({ revokedAt: now })
    .where(and(eq(checklistInvites.checklistId, checklist.id), isNull(checklistInvites.usedAt), isNull(checklistInvites.revokedAt)));
  const [elsewhere] = await tx
    .select({ id: cohortChecklists.id })
    .from(cohortChecklists)
    .where(and(eq(cohortChecklists.contactUserId, userId), isNull(cohortChecklists.contactRemovedAt), ne(cohortChecklists.id, checklist.id)))
    .limit(1);
  const otherRoles = await tx
    .select({ role: userRoles.role })
    .from(userRoles)
    .where(and(eq(userRoles.userId, userId), isNull(userRoles.revokedAt), ne(userRoles.role, "cohort_contact")));
  if (elsewhere) return;

  await tx.update(userRoles).set({ revokedAt: now }).where(and(eq(userRoles.userId, userId), eq(userRoles.role, "cohort_contact"), isNull(userRoles.revokedAt)));
  if (otherRoles.length === 0) {
    await tx
      .update(users)
      .set({
        email: `removed-${userId.slice(0, 8)}@example.invalid`,
        firstName: "Former cohort contact",
        lastName: "",
        passwordHash: null,
        nationalId: null,
        jobTitle: null,
        status: "anonymised",
        anonymisedAt: now,
        updatedAt: now,
      })
      .where(eq(users.id, userId));
    await tx.update(cohortChecklists).set({ contactDetails: {} }).where(eq(cohortChecklists.id, checklist.id));
  }
  await recordAudit(tx, {
    organisationId,
    actorId: null,
    action: "checklist.contact_removed",
    entityType: "cohort_checklist",
    entityId: checklist.id,
    after: { userId, erased: otherRoles.length === 0 },
  });
  if (otherRoles.length === 0) await revokeAllSessionsForUserWithin(tx, userId);
}

/** Ends the person's sittings inside the transaction already open. */
async function revokeAllSessionsForUserWithin(tx: TenantDatabase, userId: string) {
  await tx.update(sessions).set({ revokedAt: new Date(), revokedReason: "cohort_contact_removed" }).where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt)));
}

/** The sweep across every provider that has a checklist. */
export async function checklistSweepAllTenants(now = new Date()) {
  const tenants = await withPlatformScope("cohort checklist reminders across providers", (tx) =>
    tx
      .selectDistinct({ id: organisations.id, name: organisations.displayName })
      .from(organisations)
      .innerJoin(cohortChecklists, eq(cohortChecklists.organisationId, organisations.id))
      .where(eq(organisations.status, "active")),
  );
  const results: { tenant: string; result: ChecklistSweep }[] = [];
  for (const tenant of tenants) results.push({ tenant: tenant.name, result: await checklistSweep(tenant.id, now) });
  return results;
}
