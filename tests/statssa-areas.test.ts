/**
 * STATSSA's area codes on the enrolment form (D127, 9 December 2026). Checked
 * against the real list, built from STATSSA's own spreadsheet.
 */
import { describe, expect, it } from "vitest";
import { findStatssaArea, searchStatssaAreas, statssaAreaProblem } from "@/lib/statssa-areas";
import { outstandingFor } from "@/lib/enrolment-form";

describe("the STATSSA area list", () => {
  it("holds the whole list, every area in one of the nine provinces", () => {
    const kliprand = findStatssaArea("2011-160001001");
    expect(kliprand).toEqual(expect.objectContaining({ area: "Kliprand SP", municipality: "Matzikama", province: "1" }));
    expect(findStatssaArea("798001")).toBeNull();
  });

  it("finds a place by name, within the province given", () => {
    const anywhere = searchStatssaAreas("bitterfontein");
    expect(anywhere[0]).toEqual(expect.objectContaining({ code: "2011-160004001", province: "1" }));
    expect(searchStatssaAreas("bitterfontein", "7")).toEqual([]);
    expect(searchStatssaAreas("b")).toEqual([]);
    expect(searchStatssaAreas("soweto", "7").length).toBeGreaterThan(0);
    expect(searchStatssaAreas("soweto", "7").every((area) => area.province === "7")).toBe(true);
  });

  it("says when a code is not on the list or is in another province", () => {
    expect(statssaAreaProblem(null, "1")).toBeNull();
    expect(statssaAreaProblem("2011-160001001", "1")).toBeNull();
    expect(statssaAreaProblem("2011-160001001", "N")).toBeNull();
    expect(statssaAreaProblem("798001", "1")).toMatch(/not on STATSSA's area code list/);
    expect(statssaAreaProblem("2011-160001001", "7")).toMatch(/another province/);
  });

  // Roland, 11 December 2026: the province is the province of work and the
  // area code the home's, so a learner may live in one and work in another.
  it("accepts a home area in another province from the province of work", () => {
    const profile = {
      homeLanguageCode: "Eng",
      citizenResidentStatusCode: "SA",
      socioeconomicStatusCode: "01",
      disabilityRating: null,
      immigrantStatus: "03",
      homeAddress1: "1 Main Road",
      homeAddressPostalCode: "8000",
      cellPhoneNumber: "0820000000",
      provinceCode: "7",
      statssaAreaCode: "2011-160001001",
      confirmedAt: new Date(),
    };
    const gaps = outstandingFor(profile, { disabilityCode: "N", consentGivenAt: new Date() });
    expect(gaps.find((gap) => gap.field === "STATSSA area code")).toBeUndefined();
    // A code that is not on STATSSA's list is still reported.
    const unknown = outstandingFor({ ...profile, statssaAreaCode: "798001" }, { disabilityCode: "N", consentGivenAt: new Date() });
    expect(unknown.find((gap) => gap.field === "STATSSA area code")?.why).toMatch(/not on STATSSA's area code list/);
  });
});
