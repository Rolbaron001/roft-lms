import { describe, expect, it } from "vitest";
import { searchEntries, wordForms } from "@/lib/dictionary-search";

const entries = [
  { term: "Assessment", definition: "Judging evidence against the credits awarded." },
  { term: "Notional hours", definition: "Ten notional hours make one credit." },
  { term: "Credit", definition: "A measure of learning volume." },
  { term: "Credit accumulation", definition: "Gathering credits towards a qualification." },
  { term: "Transfer of credits", definition: "Recognising credits earned elsewhere." },
  { term: "Activity", definition: "A task." },
];

describe("dictionary search", () => {
  it("treats singular and plural as one word", () => {
    expect(wordForms("credits")).toEqual(expect.arrayContaining(["credits", "credit"]));
    expect(wordForms("credit")).toEqual(expect.arrayContaining(["credit", "credits"]));
    expect(wordForms("activities")).toContain("activity");
    expect(wordForms("class")).toEqual(expect.arrayContaining(["class", "classes"]));
  });

  it("puts the term itself first, then terms starting with it, then the rest", () => {
    const terms = searchEntries(entries, "credits").map((e) => e.term);
    expect(terms).toEqual(["Credit", "Credit accumulation", "Transfer of credits", "Assessment", "Notional hours"]);
  });

  it("leaves the list alone with no search", () => {
    expect(searchEntries(entries, "  ")).toBe(entries);
  });
});
