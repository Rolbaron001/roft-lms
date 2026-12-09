/**
 * Reading what a QCTO circular changes (job sheet D120), from the real
 * circulars as the platform's own text extraction gives them.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { readCircular, writtenDate, type CircularReading } from "@/lib/circular-read";
import { searchableText } from "@/lib/document-text";

async function read(name: string): Promise<CircularReading> {
  const bytes = new Uint8Array(readFileSync(join(process.cwd(), "tests/fixtures/circulars", name)));
  return readCircular(await searchableText(name, bytes));
}

describe("Circular 2 of 2026: occupational certificates", () => {
  let reading: CircularReading;
  beforeAll(async () => {
    reading = await read("qcto-circular-2-of-2026.pdf");
  }, 60_000);

  it("moves Curiosa's three to 31 December 2027", () => {
    for (const id of ["118709", "118710", "118711"]) {
      expect(reading.changes.find((change) => change.id === id)).toMatchObject({
        kind: "registration_end",
        registrationEnd: "2027-12-31",
      });
    }
    expect(reading.changes.find((change) => change.id === "118709")?.title).toBe("Commercial Cleaner");
  });

  it("finds every entry its three lists announce", () => {
    expect(reading.lists.map((list) => [list.stated, list.found])).toEqual([
      [615, 615],
      [45, 45],
      [80, 80],
    ]);
  });

  it("reads a deregistration with its reason", () => {
    const healthcare = reading.changes.find((change) => change.id === "118730");
    expect(healthcare).toMatchObject({ kind: "deregistered" });
    expect(healthcare && "reason" in healthcare ? healthcare.reason : "").toContain("124935");
  });
});

describe("Circular 1 of 2026: skills programmes", () => {
  let reading: CircularReading;
  beforeAll(async () => {
    reading = await read("qcto-circular-1-of-2026.pdf");
  }, 60_000);

  it("reads all seventy-five, each with its four dates", () => {
    expect(reading.lists).toEqual([{ heading: "Skills programmes", stated: 75, found: 75 }]);
    expect(reading.changes.find((change) => change.id === "SP-191221")).toMatchObject({
      kind: "skills_programme_dates",
      title: "Basic Furniture Upholsterer",
      registrationStart: "2024-11-13",
      registrationEnd: "2027-11-13",
      lastEnrolment: "2028-11-13",
      lastAchievement: "2031-11-13",
    });
    // A row the extraction wrapped over three lines.
    expect(reading.changes.find((change) => change.id === "SP-201201")).toMatchObject({
      title: "Workplace Preparation",
      lastEnrolment: "2029-12-11",
    });
  });
});

describe("a written date", () => {
  it("is read as the QCTO writes it, and refused when it is not one", () => {
    expect(writtenDate("31 December 2027")).toBe("2027-12-31");
    expect(writtenDate("31 February 2027")).toBeNull();
    expect(writtenDate("soon")).toBeNull();
  });
});
