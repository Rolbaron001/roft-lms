/**
 * A cohort's evidentiary checklist (job sheet D130; Roland and Heidi, 15
 * December 2026), against a live database and Curiosa's own checklist
 * document (tests/fixtures/evidentiary-checklist.docx).
 */
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { withPlatformScope } from "@/db/client";
import { cohortChecklists, cohortFiles, cohortMembers, cohorts, notifications, organisations, userRoles, users } from "@/db/schema";
import { readChecklistDocument } from "@/lib/checklist-document";
import {
  checklistSweep,
  checklistTemplateDetail,
  confirmChecklistTemplate,
  createChecklistTemplate,
  identifyFromInvite,
  inviteState,
  myChecklists,
  provideChecklistDocuments,
  reviewChecklistLine,
  saveChecklistHeader,
  startCohortChecklist,
} from "@/lib/cohort-checklist";
import { permissionsFor, PermissionDeniedError, type Role } from "@/lib/rbac";
import type { AuthenticatedSession } from "@/lib/session";

const document = new Uint8Array(readFileSync("tests/fixtures/evidentiary-checklist.docx"));
const pdf = new TextEncoder().encode("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");

let organisationId: string;
let adminId: string;
let annaId: string;
let benId: string;
let cohortId: string;
let otherCohortId: string;
const contactEmail = `sdf-${Date.now()}@employer.example`;

function sessionFor(roles: Role[], userId: string): AuthenticatedSession {
  return {
    sessionId: "00000000-0000-0000-0000-000000000000",
    userId,
    organisationId,
    email: "checklist@example.test",
    firstName: "Checklist",
    lastName: "Tester",
    roles,
    permissions: permissionsFor({ roles }),
    mustChangePassword: false,
    aiOn: false,
  };
}

async function latestLink(userId: string): Promise<string> {
  const rows = await withPlatformScope("checklist test read", (tx) =>
    tx
      .select({ linkPath: notifications.linkPath, createdAt: notifications.createdAt, channel: notifications.channel })
      .from(notifications)
      .where(and(eq(notifications.userId, userId), eq(notifications.channel, "email"))),
  );
  const latest = rows.filter((row) => row.linkPath?.startsWith("/checklist/start/")).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
  return latest.linkPath!.replace("/checklist/start/", "");
}

beforeAll(async () => {
  const slug = `checklist-${Date.now()}`;
  await withPlatformScope("checklist test setup", async (tx) => {
    const [organisation] = await tx
      .insert(organisations)
      .values({ slug, legalName: "Curiosa Academy (Pty) Ltd", displayName: "Curiosa Academy", status: "active" })
      .returning({ id: organisations.id });
    organisationId = organisation.id;
    const ids: Record<string, string> = {};
    for (const [name, role] of [
      ["admin", "tenant_admin"],
      ["anna", "learner"],
      ["ben", "learner"],
    ] as const) {
      const [user] = await tx
        .insert(users)
        .values({ organisationId, email: `${name}-${slug}@example.test`, firstName: name, lastName: "Tester", status: "active" })
        .returning({ id: users.id });
      await tx.insert(userRoles).values({ organisationId, userId: user.id, role });
      ids[name] = user.id;
    }
    adminId = ids.admin;
    annaId = ids.anna;
    benId = ids.ben;
    const [cohort] = await tx.insert(cohorts).values({ organisationId, name: "Marketing 2027", startDate: "2027-01-11", status: "running" }).returning({ id: cohorts.id });
    cohortId = cohort.id;
    const [other] = await tx.insert(cohorts).values({ organisationId, name: "Other 2027", startDate: "2027-01-11" }).returning({ id: cohorts.id });
    otherCohortId = other.id;
    await tx.insert(cohortMembers).values([
      { organisationId, cohortId, userId: annaId },
      { organisationId, cohortId, userId: benId },
    ]);
  });
});

afterAll(async () => {
  await withPlatformScope("checklist test teardown", (tx) => tx.delete(organisations).where(eq(organisations.id, organisationId)));
});

describe("reading the provider's checklist document", () => {
  it("reads every item of Curiosa's checklist with its section and purpose", () => {
    const items = readChecklistDocument(document, ["Curiosa Academy"]);
    expect(items).toHaveLength(24);
    expect(items[0]).toMatchObject({ section: expect.stringMatching(/^A\. Core Enrolment/), title: "SDP Enrolment Form", providedBy: "provider" });
    const by = (title: string) => items.find((item) => item.title.startsWith(title))!;
    expect(by("CV, ID, EEA1 per Learner")).toMatchObject({ providedBy: "contact", perLearner: true });
    expect(by("Workplace Agreement")).toMatchObject({ providedBy: "contact", due: "at_start" });
    expect(by("Attendance Records (Monthly Payslips")).toMatchObject({ providedBy: "contact", due: "during", learnershipOnly: true });
    expect(by("DHET Learnership Registration")).toMatchObject({ learnershipOnly: true });
    expect(by("Curiosa Statement of Results")).toMatchObject({ providedBy: "provider", due: "at_completion", perLearner: true });
    expect(by("QCTO Certificate of Competence")).toMatchObject({ providedBy: "contact", due: "at_completion", perLearner: true });
  });
});

describe("a cohort's checklist, from link to removal", () => {
  let templateId: string;
  let checklistId: string;
  let contactId: string;

  it("keeps the template in draft until it is confirmed once", async () => {
    const admin = sessionFor(["tenant_admin"], adminId);
    const made = await createChecklistTemplate(admin, { filename: "Curiosa Doc Checklist Programme Start.docx", bytes: document });
    templateId = made.id;
    expect(made.items).toBe(24);
    await expect(startCohortChecklist(admin, { cohortId, templateId, email: contactEmail })).rejects.toThrow(/not been confirmed/);
    await confirmChecklistTemplate(admin, templateId);
    const detail = await checklistTemplateDetail(admin, templateId);
    expect(detail.template.confirmedAt).not.toBeNull();
  });

  it("adds the contact under People with the one role, and sends the link", async () => {
    const admin = sessionFor(["tenant_admin"], adminId);
    checklistId = await startCohortChecklist(admin, { cohortId, templateId, email: contactEmail, message: "Thank you." });
    const [person] = await withPlatformScope("checklist test read", (tx) => tx.select().from(users).where(eq(users.email, contactEmail)));
    contactId = person.id;
    expect(person.passwordHash).toBeNull();
    const roles = await withPlatformScope("checklist test read", (tx) => tx.select({ role: userRoles.role }).from(userRoles).where(eq(userRoles.userId, contactId)));
    expect(roles.map((row) => row.role)).toEqual(["cohort_contact"]);
    const state = await inviteState(organisationId, await latestLink(contactId));
    expect(state).toMatchObject({ state: "ok", email: contactEmail, cohortName: "Marketing 2027", hasPassword: false });
  });

  it("asks who they are on first opening, and spends the link", async () => {
    const token = await latestLink(contactId);
    await expect(
      identifyFromInvite(organisationId, token, {
        firstName: "Sipho",
        lastName: "Dlamini",
        idNumber: "8001015009087",
        cellNumber: "0821234567",
        designation: "SDF",
        companyName: "Agency (Pty) Ltd",
        capacity: "employer",
      }),
    ).rejects.toThrow(/Choose a password/);
    const done = await identifyFromInvite(organisationId, token, {
      firstName: "Sipho",
      lastName: "Dlamini",
      idNumber: "8001015009087",
      cellNumber: "0821234567",
      designation: "SDF",
      companyName: "Agency (Pty) Ltd",
      capacity: "employer",
      password: "a-long-enough-passphrase-2027",
    });
    expect(done.email).toBe(contactEmail);
    expect((await inviteState(organisationId, token)).state).toBe("used");
  });

  it("shows the contact their own checklist and nothing of another cohort's", async () => {
    const contact = sessionFor(["cohort_contact"], contactId);
    const mine = await myChecklists(contact);
    expect(mine).toHaveLength(1);
    expect(mine[0].cohort.name).toBe("Marketing 2027");
    // Per-learner items appear once for each learner.
    expect(mine[0].lines.filter((line) => line.title === "CV, ID, EEA1 per Learner")).toHaveLength(2);
    expect(contact.permissions).toEqual(["checklist:contribute"]);

    const admin = sessionFor(["tenant_admin"], adminId);
    const otherTemplate = await createChecklistTemplate(admin, { filename: "Second.docx", bytes: document });
    await confirmChecklistTemplate(admin, otherTemplate.id);
    const otherId = await startCohortChecklist(admin, { cohortId: otherCohortId, templateId: otherTemplate.id, email: `someone-${Date.now()}@example.test` });
    await expect(saveChecklistHeader(contact, otherId, { employerName: "Not mine" })).rejects.toBeInstanceOf(PermissionDeniedError);
  });

  it("files what the contact provides in the cohort's folder, and staff hear of it", async () => {
    const contact = sessionFor(["cohort_contact"], contactId);
    await saveChecklistHeader(contact, checklistId, { employerName: "Agency (Pty) Ltd", learnership: "no" });
    const view = (await myChecklists(contact))[0];
    const agreement = view.lines.find((line) => line.title === "Workplace Agreement for Curriculum")!;
    await provideChecklistDocuments(contact, { checklistId, itemId: agreement.itemId, comment: "Signed copy", files: [{ filename: "agreement.pdf", bytes: pdf }] });

    const after = (await myChecklists(contact))[0];
    expect(after.lines.find((line) => line.itemId === agreement.itemId)).toMatchObject({ status: "provided", comment: "Signed copy" });
    // Not a learnership, so the learnership-only lines no longer apply.
    expect(after.lines.find((line) => line.title.startsWith("DHET Learnership"))!.applies).toBe(false);

    const filed = await withPlatformScope("checklist test read", (tx) => tx.select().from(cohortFiles).where(eq(cohortFiles.cohortId, cohortId)));
    expect(filed.map((file) => [file.kind, file.filename])).toEqual([["audit_pack", "agreement.pdf"]]);
    const told = await withPlatformScope("checklist test read", (tx) =>
      tx.select().from(notifications).where(and(eq(notifications.userId, adminId), eq(notifications.kind, "checklist.provided"))),
    );
    expect(told).toHaveLength(1);
  });

  it("tells the contact at once when a document is returned", async () => {
    const admin = sessionFor(["tenant_admin"], adminId);
    const view = (await myChecklists(sessionFor(["cohort_contact"], contactId)))[0];
    const agreement = view.lines.find((line) => line.title === "Workplace Agreement for Curriculum")!;
    await expect(reviewChecklistLine(admin, { checklistId, itemId: agreement.itemId, decision: "returned" })).rejects.toThrow(/Say why/);
    await reviewChecklistLine(admin, { checklistId, itemId: agreement.itemId, decision: "returned", note: "Page 2 is not signed." });
    const told = await withPlatformScope("checklist test read", (tx) =>
      tx.select().from(notifications).where(and(eq(notifications.userId, contactId), eq(notifications.kind, "checklist.returned"), eq(notifications.channel, "email"))),
    );
    expect(told[0].body).toContain("Page 2 is not signed.");
  });

  it("reminds once a week of what is outstanding and once a month of what runs on", async () => {
    const reminders = () =>
      withPlatformScope("checklist test read", (tx) =>
        tx.select().from(notifications).where(and(eq(notifications.userId, contactId), eq(notifications.kind, "checklist.reminder"), eq(notifications.channel, "email"))),
      );
    // Not a learnership: what is outstanding at the start, and no payslips.
    expect((await checklistSweep(organisationId, new Date("2027-02-03T06:00:00Z"))).reminded).toBe(1);
    expect((await checklistSweep(organisationId, new Date("2027-02-04T06:00:00Z"))).reminded).toBe(0);
    const first = await reminders();
    expect(first).toHaveLength(1);
    expect(first[0].body).toContain("Workplace Agreement for Curriculum");
    expect(first[0].body).not.toContain("Payslips");

    // Once it is a learnership, the monthly payslips are asked for as well.
    await saveChecklistHeader(sessionFor(["cohort_contact"], contactId), checklistId, { employerName: "Agency (Pty) Ltd", learnership: "yes" });
    expect((await checklistSweep(organisationId, new Date("2027-03-01T06:00:00Z"))).reminded).toBe(2);
    const monthly = (await reminders()).find((one) => one.subject.startsWith("This month's documents"));
    expect(monthly?.body).toContain("Monthly Payslips");
  });

  it("removes the contact when the cohort ends, and keeps what they provided", async () => {
    await withPlatformScope("checklist test end cohort", (tx) => tx.update(cohorts).set({ status: "cancelled" }).where(eq(cohorts.id, cohortId)));
    const swept = await checklistSweep(organisationId, new Date("2027-03-01T06:00:00Z"));
    expect(swept.removed).toBeGreaterThanOrEqual(1);
    const [person] = await withPlatformScope("checklist test read", (tx) => tx.select().from(users).where(eq(users.id, contactId)));
    expect(person.status).toBe("anonymised");
    expect(person.email).not.toBe(contactEmail);
    expect(person.nationalId).toBeNull();
    const [checklist] = await withPlatformScope("checklist test read", (tx) => tx.select().from(cohortChecklists).where(eq(cohortChecklists.id, checklistId)));
    expect(checklist.contactRemovedAt).not.toBeNull();
    expect(checklist.contactDetails).toEqual({});
    const filed = await withPlatformScope("checklist test read", (tx) => tx.select().from(cohortFiles).where(eq(cohortFiles.cohortId, cohortId)));
    expect(filed).toHaveLength(1);
  });
});
