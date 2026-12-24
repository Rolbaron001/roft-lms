/**
 * Reading a scanned document, and whose credits count.
 *
 * Roland, 24 December 2026: 91671's assessment specification is a scan, the
 * Studio said it could not read it and Heidi had it retyped elsewhere. The
 * fixture is two pages of that very scan: one upright, one fed in sideways.
 *
 * The AI's answer is stood in for here. What is tested is everything around
 * it: that a scan is recognised, drawn, asked about, kept, never paid for
 * twice and then found by every reader; and that a person is told what to do
 * when it cannot be read.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { withPlatformScope, withTenant } from "@/db/client";
import { organisations, scanReadings, users } from "@/db/schema";
import type { AuthenticatedSession } from "@/lib/session";

const asked = vi.hoisted(() => ({ calls: [] as { prompt: string; pictures: { name: string; bytes: Uint8Array }[] }[], on: true, answer: null as null | ((n: number) => { ok: boolean; text?: string; error?: string }) }));

vi.mock("@/lib/extensions", async (original) => ({
  ...(await original<typeof import("@/lib/extensions")>()),
  extensionState: async () => ({ on: asked.on, registered: true, available: true }),
  runExtension: async (_: unknown, input: { prompt: string; pictures: { name: string; bytes: Uint8Array }[] }) => {
    asked.calls.push(input);
    return asked.answer!(asked.calls.length);
  },
}));

const { describeScan, pagesFrom, readScans } = await import("@/lib/document-scans");
const { pdfPagePictures, readOfficeText, readPdfText } = await import("@/lib/office");
const { listedModuleCredits, settleModuleCredits } = await import("@/lib/qualification-document-parse");

const fixture = (name: string) => new Uint8Array(readFileSync(join(process.cwd(), "tests/fixtures", name)));
const scan = () => ({ filename: "91671 assessment specification.pdf", bytes: fixture("91671-assessment-spec-scan.pdf") });
const PAGES = { "1": "Integrated Assessment Focus Area 2\n• Compliance plans are designed", "2": "242207000-KM-06  Generic management principles  6  6" };
const good = { ok: true, text: JSON.stringify({ pages: [{ page: 1, text: PAGES["1"] }, { page: 2, text: PAGES["2"] }] }) };

const orgs: string[] = [];
let session: AuthenticatedSession;
let other: AuthenticatedSession;

beforeAll(async () => {
  const make = async (slug: string): Promise<AuthenticatedSession> => {
    const made = await withPlatformScope("scan fixture", async (tx) => {
      const [org] = await tx.insert(organisations).values({ slug, legalName: slug, displayName: slug, status: "active" }).returning({ id: organisations.id });
      const [person] = await tx.insert(users).values({ organisationId: org.id, email: `a@${slug}.test`, firstName: "S", lastName: "C", status: "active" }).returning({ id: users.id });
      return { org: org.id, user: person.id };
    });
    orgs.push(made.org);
    return { sessionId: "", userId: made.user, organisationId: made.org, email: "", firstName: "S", lastName: "C", roles: [], permissions: [], mustChangePassword: false, aiOn: true };
  };
  session = await make(`scan-a-${Date.now()}`);
  other = await make(`scan-b-${Date.now()}`);
});

afterAll(async () => {
  for (const id of orgs) await withPlatformScope("scan teardown", (tx) => tx.delete(organisations).where(eq(organisations.id, id)));
});

beforeEach(async () => {
  asked.calls.length = 0;
  asked.on = true;
  asked.answer = () => good;
  for (const id of orgs) await withTenant(id, (tx) => tx.delete(scanReadings));
});

describe("a scan", () => {
  it("is recognised by its pages, and its pages can be drawn", async () => {
    const read = await readPdfText(scan().bytes);
    expect(read).toMatchObject({ pages: 2, looksScanned: true, unread: [1, 2] });
    const pictures = await pdfPagePictures(scan().bytes, [2]);
    expect(Buffer.from(pictures[0].slice(1, 4)).toString()).toBe("PNG");
    expect(pictures[0].length).toBeGreaterThan(50_000);
  });

  it("is read once and then found by every reader", async () => {
    const file = scan();
    const [outcome] = await readScans(session, [file]);
    expect(outcome).toMatchObject({ pages: 2, read: 2, illegible: 0, problem: undefined });
    expect(asked.calls).toHaveLength(1);
    expect(asked.calls[0].pictures.map((p) => p.name)).toEqual(["page-001.png", "page-002.png"]);
    const text = await readOfficeText(file.filename, file.bytes);
    expect(text).toContain("Integrated Assessment Focus Area 2");
    expect(text).toContain("242207000-KM-06");
    expect((await readPdfText(file.bytes)).looksScanned).toBe(false);

    // The same file uploaded again costs nothing.
    const again = scan();
    await readScans(session, [again]);
    expect(asked.calls).toHaveLength(1);
    expect(await readOfficeText(again.filename, again.bytes)).toContain("242207000-KM-06");
  });

  it("read by one provider is not another provider's", async () => {
    await readScans(session, [scan()]);
    await readScans(other, [scan()]);
    expect(asked.calls).toHaveLength(2);
  });

  it("asks again once when the answer misses a page, never when it was refused", async () => {
    asked.answer = (n) => (n === 1 ? { ok: true, text: '{"pages":[{"page":1,"text":"x"}]}' } : good);
    expect((await readScans(session, [scan()]))[0].problem).toBeUndefined();
    expect(asked.calls).toHaveLength(2);

    await withTenant(session.organisationId, (tx) => tx.delete(scanReadings));
    asked.calls.length = 0;
    asked.answer = () => ({ ok: false, error: "Your Claude subscription's usage limit has been reached." });
    const [refused] = await readScans(session, [scan()]);
    expect(asked.calls).toHaveLength(1);
    expect(describeScan(refused)).toContain("usage limit has been reached");
  });

  it("says to switch the extension on when it is off, and asks nothing", async () => {
    asked.on = false;
    const [outcome] = await readScans(session, [scan()]);
    expect(asked.calls).toHaveLength(0);
    expect(describeScan(outcome)).toContain("Switch it on at the top of the page");
  });

  it("leaves a PDF that has its own text, and a file that is no PDF, alone", async () => {
    expect(await readScans(session, [{ filename: "a.pdf", bytes: fixture("121151-assessment-spec.pdf") }, { filename: "b.pdf", bytes: new TextEncoder().encode("no") }, { filename: "c.docx", bytes: new Uint8Array() }, null])).toEqual([]);
    expect(asked.calls).toHaveLength(0);
  });

  it("takes only an answer for exactly the pages asked about", () => {
    expect(pagesFrom(good.text, [1, 2])).toEqual(PAGES);
    expect(pagesFrom(good.text, [1, 2, 3])).toBeNull();
    expect(pagesFrom(good.text, [1])).toBeNull();
    expect(pagesFrom("I could not read it.", [1])).toBeNull();
  });
});

describe("whose credits count (Heidi, 24 December 2026)", () => {
  const rules = `QUALIFICATION RULES
Knowledge Standards: Enterprise Risk Management:
• Compliance Officer, 6 Credits.
• Compliance Principles, 12 Credits.
Total number of Credits for Knowledge Standards: 18.
Practical Skill Standards:
• Design Frameworks, 9 Credits.
Total number of Credits for Practical Skill Standards: 9.`;

  it("reads a list without codes in its order, only where it adds up", () => {
    expect([...listedModuleCredits(rules, ["KM-01", "KM-02", "PM-01"])]).toEqual([["KM01", 6], ["KM02", 12], ["PM01", 9]]);
    expect(listedModuleCredits(rules, ["KM-01", "KM-02", "KM-03"]).size).toBe(0);
  });

  it("uses the qualification document's where the curriculum does not add up", () => {
    const modules = [{ code: "KM-01", credits: 6 }, { code: "KM-02", credits: 12 }, { code: "PM-01", credits: 12 }];
    const { credits, note } = settleModuleCredits(rules, modules, 27);
    expect([...credits]).toEqual([["PM-01", 9]]);
    expect(note).toBe("The curriculum's module credits add up to 30; the qualification document's 27 are used: PM-01 9 (curriculum 12).");
  });

  it("reads them by code, a slip in the code included", () => {
    const listed = "242203000-PM-15, Report on problems, Level 8, 6 Credits.\n24203000-PM-16, Complete a range of tasks, Level 8, 8 Credits.";
    expect([...listedModuleCredits(listed, ["PM-15", "PM-16"])]).toEqual([["PM15", 6], ["PM16", 8]]);
  });

  it("leaves a curriculum that agrees alone and names a module the qualification does not list", () => {
    expect(settleModuleCredits(rules, [{ code: "KM-01", credits: 27 }], 27).note).toBeNull();
    const one = "242203000-PM-01, Tasks, Level 8, 8 Credits.";
    expect(settleModuleCredits(one, [{ code: "PM-01", credits: 6 }, { code: "PM-02", credits: 5 }], 8).note).toContain("does not list PM-02");
  });
});
