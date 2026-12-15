import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { eq, inArray, sql } from "drizzle-orm";
import { withPlatformScope, withTenant } from "@/db/client";
import { regulatorDocuments } from "@/db/schema";
import { ROLE_PERMISSIONS, can, permissionsFor, type Role } from "@/lib/rbac";
import {
  catalogueEntry,
  isNotADocument,
  mimeTypeFor,
  titleFromFilename,
  viewableInBrowser,
} from "@/lib/regulator-catalogue";
import {
  readRegulatorDocument,
  regulatorLibrary,
  storeRegulatorDocument,
} from "@/lib/regulator-library";
import type { AuthenticatedSession } from "@/lib/session";

/**
 * The regulator library (job sheet D119): one copy of the QCTO's documents
 * for every provider. The table has no organisation_id, so the tenant
 * isolation loop does not reach it; these tests are what prove it is safe to
 * share: every tenant may read it, no tenant may write it.
 */

const made: string[] = [];

function sessionFor(roles: Role[]): AuthenticatedSession {
  return {
    sessionId: "00000000-0000-0000-0000-000000000000",
    userId: randomUUID(),
    organisationId: randomUUID(),
    email: "test@example.test",
    firstName: "Test",
    lastName: "User",
    roles,
    permissions: permissionsFor({ roles }),
    mustChangePassword: false,
    aiOn: false,
  };
}

/** Bytes nobody else has loaded, so a test never meets another's row. */
const fresh = () => new Uint8Array(randomBytes(64));

afterAll(async () => {
  if (made.length === 0) return;
  await withPlatformScope("regulator library test teardown", (tx) =>
    tx.delete(regulatorDocuments).where(inArray(regulatorDocuments.id, made)),
  );
});

describe("who reads the regulator library", () => {
  const staff: Role[] = [
    "tenant_admin",
    "tenant_viewer",
    "instructor",
    "assessor",
    "moderator",
    "skills_development_facilitator",
    "external_verifier",
    "quality_assurer",
    "instructional_designer",
    "platform_owner",
  ];

  it("gives it to every member of a provider's staff", () => {
    for (const role of staff) expect(can({ roles: [role] }, "regulator:read"), role).toBe(true);
  });

  it("keeps it from learners, guests and the employer's people", () => {
    for (const role of ["learner", "guest", "workplace_coach", "line_manager", "cohort_contact"] as Role[]) {
      expect(can({ roles: [role] }, "regulator:read"), role).toBe(false);
    }
  });

  it("names every role in one list or the other", () => {
    const named = new Set<Role>([...staff, "learner", "guest", "workplace_coach", "line_manager", "cohort_contact"]);
    expect((Object.keys(ROLE_PERMISSIONS) as Role[]).filter((role) => !named.has(role))).toEqual([]);
  });

  it("refuses a learner who asks for the list", async () => {
    await expect(regulatorLibrary(sessionFor(["learner"]))).rejects.toThrow();
  });
});

describe("the shared table in the database", () => {
  it("is readable from any tenant's context", async () => {
    const result = await storeRegulatorDocument({ filename: "Test circular.pdf", bytes: fresh() });
    expect(result.outcome).toBe("added");
    if (result.outcome !== "added") return;
    made.push(result.id);

    const first = await regulatorLibrary(sessionFor(["assessor"]));
    const second = await regulatorLibrary(sessionFor(["tenant_admin"]));
    expect(first.some((row) => row.id === result.id)).toBe(true);
    expect(second.some((row) => row.id === result.id)).toBe(true);
  });

  it("cannot be written by the application role, from any tenant", async () => {
    const result = await storeRegulatorDocument({ filename: "Test policy.pdf", bytes: fresh() });
    if (result.outcome !== "added") throw new Error("not added");
    made.push(result.id);

    await expect(
      withTenant(randomUUID(), (tx) =>
        tx.insert(regulatorDocuments).values({
          kind: "policy",
          title: "Planted",
          filename: "planted.pdf",
          mimeType: "application/pdf",
          sizeBytes: 1,
          storageKey: "x",
          contentHash: randomUUID(),
        }),
      ),
    ).rejects.toThrow();
    await expect(
      withTenant(randomUUID(), (tx) =>
        tx.update(regulatorDocuments).set({ title: "Altered" }).where(eq(regulatorDocuments.id, result.id)),
      ),
    ).rejects.toThrow();
    await expect(
      withTenant(randomUUID(), (tx) => tx.delete(regulatorDocuments).where(eq(regulatorDocuments.id, result.id))),
    ).rejects.toThrow();

    const [still] = await withPlatformScope("regulator library test check", (tx) =>
      tx.select({ title: regulatorDocuments.title }).from(regulatorDocuments).where(eq(regulatorDocuments.id, result.id)),
    );
    expect(still.title).toBe("Test policy");
  });

  it("is protected by row-level security, not by grants alone", async () => {
    const [row] = await withPlatformScope("regulator library test check", (tx) =>
      tx.execute<{ relrowsecurity: boolean }>(
        sql`select relrowsecurity from pg_class where relname = 'regulator_documents'`,
      ),
    );
    expect(row.relrowsecurity).toBe(true);
  });
});

describe("loading documents", () => {
  it("describes a known QCTO file from the catalogue", async () => {
    // The catalogue matches by name; the bytes are new, so it is added.
    const result = await storeRegulatorDocument({ filename: "QCTO SoR Template.docx", bytes: fresh() });
    if (result.outcome !== "added") throw new Error("not added");
    made.push(result.id);
    expect(result.fromCatalogue).toBe(true);
    expect(result.title).toBe("Statement of Results template");
  });

  it("recognises a file already held and does not store it twice", async () => {
    const bytes = fresh();
    const first = await storeRegulatorDocument({ filename: "Once.pdf", bytes });
    if (first.outcome !== "added") throw new Error("not added");
    made.push(first.id);
    const again = await storeRegulatorDocument({ filename: "Once again.pdf", bytes });
    expect(again).toEqual({ outcome: "already_held", id: first.id, title: "Once" });
  });

  it("skips working files", async () => {
    expect(await storeRegulatorDocument({ filename: ".DS_Store", bytes: fresh() })).toEqual({
      outcome: "skipped",
      filename: ".DS_Store",
    });
  });

  it("marks the edition it replaces as superseded", async () => {
    const old = await storeRegulatorDocument({ filename: "Edition one.pdf", bytes: fresh() });
    if (old.outcome !== "added") throw new Error("not added");
    made.push(old.id);
    const next = await storeRegulatorDocument({ filename: "Edition two.pdf", bytes: fresh(), supersedesId: old.id });
    if (next.outcome !== "added") throw new Error("not added");
    made.push(next.id);

    const rows = await regulatorLibrary(sessionFor(["moderator"]));
    expect(rows.find((row) => row.id === old.id)?.status).toBe("superseded");
    expect(rows.find((row) => row.id === next.id)?.status).toBe("current");
  });

  it("returns the bytes it stored", async () => {
    const bytes = fresh();
    const result = await storeRegulatorDocument({ filename: "Round trip.pdf", bytes });
    if (result.outcome !== "added") throw new Error("not added");
    made.push(result.id);
    const read = await readRegulatorDocument(sessionFor(["instructor"]), result.id);
    expect(read.mimeType).toBe("application/pdf");
    expect(Buffer.from(read.bytes).equals(Buffer.from(bytes))).toBe(true);
  });
});

describe("the catalogue", () => {
  it("matches a file name whatever its case", () => {
    expect(catalogueEntry("QCTO LEARNER ENROLMENTS GUIDELINE  July 2022.pdf")?.kind).toBe("guideline");
    expect(catalogueEntry("qcto learner enrolments guideline  july 2022.PDF")?.kind).toBe("guideline");
    expect(catalogueEntry("Something new.pdf")).toBeNull();
  });

  it("titles an unknown file from its name", () => {
    expect(titleFromFilename("QCTO_Circular 3 of 2027.pdf")).toBe("QCTO Circular 3 of 2027");
  });

  it("opens PDFs and pictures in the browser, and nothing that can carry script", () => {
    expect(viewableInBrowser("application/pdf")).toBe(true);
    expect(viewableInBrowser("image/png")).toBe(true);
    expect(viewableInBrowser("image/svg+xml")).toBe(false);
    expect(viewableInBrowser("text/html")).toBe(false);
    expect(viewableInBrowser(mimeTypeFor("form.docx"))).toBe(false);
  });

  it("knows which files are not documents", () => {
    expect(isNotADocument(".DS_Store")).toBe(true);
    expect(isNotADocument("Draft Joint Communique 2023 DoEL and QCTO v F.pdf")).toBe(true);
    expect(isNotADocument("Accreditation Policy_Rev June 2022.pdf")).toBe(false);
  });
});
