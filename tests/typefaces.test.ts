/**
 * A provider's typeface (1 December 2026, for Curiosa Foundation): applied
 * only to the provider that chose it, and nothing for one that did not.
 */
import { describe, expect, it } from "vitest";
import { isTypeface, typefaceStyle } from "@/lib/typefaces";

describe("a provider's typeface", () => {
  it("gives Montserrat headings in the main colour and Open Sans text where chosen", () => {
    const style = typefaceStyle("montserrat-open-sans");
    expect(style.fontFamily).toMatch(/--font-open-sans/);
    expect(style["--font-heading"]).toMatch(/--font-montserrat/);
    expect(style["--heading-colour"]).toBe("var(--brand-primary)");
  });

  it("changes nothing for a provider that has not chosen one, or names one that does not exist", () => {
    expect(typefaceStyle(null)).toEqual({});
    expect(typefaceStyle("comic-sans")).toEqual({});
    expect(isTypeface("comic-sans")).toBe(false);
    expect(isTypeface("montserrat-open-sans")).toBe(true);
  });
});
