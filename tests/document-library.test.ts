import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { inArray } from "drizzle-orm";
import { withPlatformScope } from "@/db/client";
import { organisations, regulatorDocuments, users } from "@/db/schema";
import { permissionsFor, type Role } from "@/lib/rbac";
import { fileLibraryDocument } from "@/lib/records";
import { storeRegulatorDocument } from "@/lib/regulator-library";
import {
  libraryEntryMeta,
  libraryView,
  openHref,
  readerKind,
  shelfFor,
  snippetParts,
} from "@/lib/document-library";
import type { AuthenticatedSession } from "@/lib/session";

/**
 * The library on shelves, and its search (Roland, 8 December 2026).
 *
 * The rule that matters: searching looks inside documents, so a search must
 * never become a way round who may read what. A learner searching for a word
 * that is only in an internal policy must find nothing: not the title, and not
 * a passage quoted from inside it.
 */

let organisationId: string;
let adminId: string;
let learnerId: string;
const regulatorMade: string[] = [];
const stamp = Date.now();
// Words nobody else's document contains, so other tests' rows never match.
const SECRET = `zarquon${stamp}`;
const OPEN = `frobnicate${stamp}`;
const SHARED = `quibble${stamp}`;

function sessionFor(roles: Role[], userId: string): AuthenticatedSession {
  return {
    sessionId: "00000000-0000-0000-0000-000000000000",
    userId,
    organisationId,
    email: "test@example.test",
    firstName: "Test",
    lastName: "User",
    roles,
    permissions: permissionsFor({ roles }),
    mustChangePassword: false,
    aiOn: false,
  };
}

const text = (words: string) => new TextEncoder().encode(`A document for testing.\n${words}\nThe end.`);

beforeAll(async () => {
  const slug = `doclib-${stamp}`;
  const made = await withPlatformScope("document library test setup", async (tx) => {
    const [organisation] = await tx
      .insert(organisations)
      .values({ slug, legalName: `${slug} Ltd`, displayName: "Library Test Co", status: "active" })
      .returning({ id: organisations.id });
    const person = async (first: string) => {
      const [row] = await tx
        .insert(users)
        .values({
          organisationId: organisation.id,
          email: `${first.toLowerCase()}.${slug}@example.test`,
          firstName: first,
          lastName: "Person",
          status: "active",
        })
        .returning({ id: users.id });
      return row.id;
    };
    return { organisationId: organisation.id, adminId: await person("Admin"), learnerId: await person("Learner") };
  });
  organisationId = made.organisationId;
  adminId = made.adminId;
  learnerId = made.learnerId;

  const admin = sessionFor(["tenant_admin"], adminId);
  await fileLibraryDocument(admin, {
    category: "policy",
    title: "Internal assessment policy",
    filename: "internal.txt",
    mimeType: "text/plain",
    bytes: text(`Only staff may read about ${SECRET} and ${SHARED}.`),
  });
  await fileLibraryDocument(admin, {
    category: "learner_guide",
    title: "Learner handbook",
    filename: "handbook.txt",
    mimeType: "text/plain",
    bytes: text(`Every learner should know about ${OPEN} and ${SHARED}.`),
  });
  const regulator = await storeRegulatorDocument({
    filename: "Test regulator circular.txt",
    bytes: text(`The regulator speaks of ${SHARED} too.`),
  });
  if (regulator.outcome === "added") regulatorMade.push(regulator.id);
});

afterAll(async () => {
  await withPlatformScope("document library test teardown", async (tx) => {
    if (regulatorMade.length) await tx.delete(regulatorDocuments).where(inArray(regulatorDocuments.id, regulatorMade));
    await tx.delete(organisations).where(inArray(organisations.id, [organisationId]));
  });
});

describe("shelves", () => {
  it("puts a learner guide on the Learner shelf and the rest on their own", () => {
    expect(shelfFor("learner_guide")).toBe("learners");
    expect(shelfFor("policy")).toBe("policy");
    expect(shelfFor("something new")).toBe("other");
  });

  it("shows a learner the Learner shelf only", async () => {
    const view = await libraryView(sessionFor(["learner"], learnerId));
    expect(view.shelves).toEqual(["learners"]);
    expect(view.entries.map((entry) => entry.title)).toContain("Learner handbook");
    expect(view.entries.map((entry) => entry.title)).not.toContain("Internal assessment policy");
    expect(view.entries.some((entry) => entry.source === "regulator")).toBe(false);
  });

  it("shows staff every shelf, the regulator's included", async () => {
    const view = await libraryView(sessionFor(["tenant_admin"], adminId));
    expect(view.shelves).toContain("regulator");
    expect(view.shelves).toContain("learners");
    expect(view.entries.find((entry) => entry.title === "Internal assessment policy")?.shelf).toBe("policy");
    expect(view.entries.find((entry) => entry.title === "Learner handbook")?.shelf).toBe("learners");
  });
});

describe("searching inside documents", () => {
  it("finds a document by a word in its text, and quotes the passage", async () => {
    const view = await libraryView(sessionFor(["tenant_admin"], adminId), { query: SECRET });
    expect(view.entries.map((entry) => entry.title)).toEqual(["Internal assessment policy"]);
    const parts = snippetParts(view.entries[0].snippet ?? "");
    expect(parts.some((part) => part.hit && part.text.toLowerCase().includes(SECRET))).toBe(true);
  });

  it("never finds a staff document for a learner, not even a passage of it", async () => {
    const view = await libraryView(sessionFor(["learner"], learnerId), { query: SECRET });
    expect(view.entries).toEqual([]);
  });

  it("finds what a learner may read, and only that", async () => {
    const view = await libraryView(sessionFor(["learner"], learnerId), { query: SHARED });
    expect(view.entries.map((entry) => entry.title)).toEqual(["Learner handbook"]);
  });

  it("searches the regulator's documents for staff", async () => {
    const view = await libraryView(sessionFor(["assessor"], adminId), { query: SHARED });
    expect(view.entries.some((entry) => entry.source === "regulator")).toBe(true);
    // An assessor holds regulator:read but not records:read, so of the
    // provider's own documents only the learner-facing one is found.
    expect(view.entries.filter((entry) => entry.source === "provider").map((entry) => entry.title)).toEqual([
      "Learner handbook",
    ]);
  });

  it("finds a title by part of a word", async () => {
    const view = await libraryView(sessionFor(["tenant_admin"], adminId), { query: "handbo" });
    expect(view.entries.map((entry) => entry.title)).toContain("Learner handbook");
  });

  it("treats search characters as text, not as a pattern", async () => {
    const view = await libraryView(sessionFor(["learner"], learnerId), { query: "%" });
    expect(view.entries).toEqual([]);
  });
});

describe("opening a document", () => {
  it("refuses a learner the reader for a staff document", async () => {
    const admin = await libraryView(sessionFor(["tenant_admin"], adminId));
    const internal = admin.entries.find((entry) => entry.title === "Internal assessment policy")!;
    expect(await libraryEntryMeta(sessionFor(["learner"], learnerId), "provider", internal.id)).toBeNull();
    expect(await libraryEntryMeta(sessionFor(["tenant_admin"], adminId), "provider", internal.id)).not.toBeNull();
  });

  it("refuses a learner a regulator document", async () => {
    expect(await libraryEntryMeta(sessionFor(["learner"], learnerId), "regulator", regulatorMade[0])).toBeNull();
  });

  it("reads PDFs, Word documents and pictures on screen, and downloads the rest", () => {
    expect(readerKind("application/pdf", "a.pdf")).toBe("pdf");
    expect(readerKind("application/vnd.openxmlformats-officedocument.wordprocessingml.document", "a.docx")).toBe("word");
    expect(readerKind("image/png", "a.png")).toBe("image");
    expect(readerKind("image/svg+xml", "a.svg")).toBeNull();
    expect(openHref({ source: "regulator", id: "x", mimeType: "application/pdf", filename: "a.pdf" })).toBe("/library/read/regulator/x");
    expect(openHref({ source: "provider", id: "x", mimeType: "application/vnd.ms-excel", filename: "a.xls" })).toBe("/api/library/x");
  });
});
