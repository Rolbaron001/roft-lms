/**
 * The employer's way through a cohort's evidentiary checklist (job sheet D137).
 */
import { describe, expect, it } from "vitest";
import { contactJourney, lineAnchor, type ContactLine } from "@/lib/contact-journey-shape";
import { en } from "@/lib/i18n/en";

const line = (over: Partial<ContactLine>): ContactLine => ({
  itemId: "i",
  learnerId: null,
  title: "Document",
  learnerName: null,
  providedBy: "contact",
  due: "at_start",
  applies: true,
  status: "outstanding",
  ...over,
});

const base = { header: { employerName: "Sasol", learnership: "no" }, started: false, finished: false, finalised: false };

describe("the employer's checklist, step by step", () => {
  it("has five stages from the employer's details to the provider's check", () => {
    expect(contactJourney({ ...base, lines: [] }).stages.map((one) => one.key)).toEqual(["details", "start", "during", "completion", "check"]);
  });

  it("asks for the employer's details first", () => {
    const journey = contactJourney({ ...base, header: { employerName: "" }, lines: [line({})] });
    expect(journey.next).toMatchObject({ key: "details", href: "#details" });
  });

  it("then the documents due before the start, pointing at the first", () => {
    const journey = contactJourney({ ...base, lines: [line({ itemId: "a", status: "accepted" }), line({ itemId: "b" }), line({ itemId: "c", learnerId: "L1" })] });
    expect(journey.next).toMatchObject({ key: "start", variant: "many", owed: 2, total: 3, href: "#line-b-cohort" });
    expect(journey.line?.itemId).toBe("b");
  });

  it("puts a document the provider returned before anything else", () => {
    const journey = contactJourney({ ...base, started: true, lines: [line({ itemId: "a" }), line({ itemId: "r", due: "during", status: "returned" })] });
    expect(journey.next).toMatchObject({ key: "during", variant: "returned" });
    expect(journey.line?.itemId).toBe("r");
    expect(journey.returned).toBe(1);
  });

  it("leaves documents not yet due to their time", () => {
    const journey = contactJourney({ ...base, lines: [line({ due: "during" }), line({ itemId: "z", due: "at_completion" })] });
    expect(journey.stages.find((one) => one.key === "during")).toMatchObject({ waiting: true, variant: "later" });
    // Nothing due now: the provider's check is what remains, waiting.
    expect(journey.waiting).toBe(true);
  });

  it("ignores the provider's own documents and those that do not apply", () => {
    const journey = contactJourney({ ...base, lines: [line({ providedBy: "provider" }), line({ applies: false })] });
    expect(journey.stages.find((one) => one.key === "start")).toMatchObject({ done: true, variant: "none" });
  });

  it("counts a document handed in as done for the employer", () => {
    const journey = contactJourney({ ...base, lines: [line({ status: "provided" })] });
    expect(journey.stages.find((one) => one.key === "start")?.done).toBe(true);
  });

  it("ends when the provider finalises", () => {
    const journey = contactJourney({ ...base, started: true, finished: true, finalised: true, lines: [line({ status: "accepted" })] });
    expect(journey.next).toBeNull();
  });

  it("anchors each line by item and learner", () => {
    expect(lineAnchor({ itemId: "x", learnerId: null })).toBe("line-x-cohort");
    expect(lineAnchor({ itemId: "x", learnerId: "L" })).toBe("line-x-L");
  });

  it("has a phrase for every stage and state, in house style", () => {
    const variants: Record<string, string[]> = {
      details: ["label", "done", "todo", "button"],
      start: ["label", "done", "none", "later", "returned", "one", "many", "button"],
      during: ["label", "done", "none", "later", "returned", "one", "many", "button"],
      completion: ["label", "done", "none", "later", "returned", "one", "many", "button"],
      check: ["label", "done", "waiting"],
    };
    for (const [key, list] of Object.entries(variants)) {
      for (const variant of list) {
        const phrase = (en as Record<string, string>)[`lj.contact.${key}.${variant}`];
        expect(phrase, `lj.contact.${key}.${variant}`).toBeTruthy();
        expect(phrase).not.toMatch(/—|, and /);
      }
    }
  });
});
