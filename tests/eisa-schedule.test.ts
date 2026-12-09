/**
 * The EISA year against each cohort (D112, meeting of 8 December 2026): the
 * first published sitting after a cohort's expected end whose registration
 * is still open.
 */
import { describe, expect, it } from "vitest";
import { suggestSitting, type Sitting } from "@/lib/eisa-schedule";

const sittings: Sitting[] = [
  { id: "march", name: "Sitting 1", qualificationId: null, sittingDate: "2027-03-15", registrationCloses: "2026-12-15" },
  { id: "june", name: "Sitting 2", qualificationId: null, sittingDate: "2027-06-14", registrationCloses: "2027-03-14" },
  { id: "june-own", name: "Sitting 2 (HRM)", qualificationId: "hrm", sittingDate: "2027-06-14", registrationCloses: "2027-03-01" },
  { id: "sept", name: "Sitting 3", qualificationId: "other", sittingDate: "2027-09-13", registrationCloses: "2027-06-13" },
];

describe("choosing a cohort's sitting", () => {
  it("is the first sitting on or after the cohort's end", () => {
    expect(suggestSitting(sittings, { qualificationId: null, endDate: "2027-02-28" }, "2026-12-09")?.id).toBe("march");
    expect(suggestSitting(sittings, { qualificationId: null, endDate: "2027-03-15" }, "2026-12-09")?.id).toBe("march");
    expect(suggestSitting(sittings, { qualificationId: null, endDate: "2027-04-01" }, "2026-12-09")?.id).toBe("june");
  });

  it("skips a sitting whose registration has closed", () => {
    expect(suggestSitting(sittings, { qualificationId: null, endDate: "2027-02-28" }, "2026-12-20")?.id).toBe("june");
  });

  it("prefers the qualification's own sitting on the same date, and ignores another qualification's", () => {
    expect(suggestSitting(sittings, { qualificationId: "hrm", endDate: "2027-04-01" }, "2026-12-09")?.id).toBe("june-own");
    expect(suggestSitting(sittings, { qualificationId: "hrm", endDate: "2027-07-01" }, "2026-12-09")).toBeNull();
  });

  it("suggests nothing without an expected end", () => {
    expect(suggestSitting(sittings, { qualificationId: null, endDate: null }, "2026-12-09")).toBeNull();
  });
});
