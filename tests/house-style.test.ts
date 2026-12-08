/**
 * The house style that a reader would notice, checked on every phrase the
 * platform shows: the screens' catalogue and the server's messages.
 *
 * Heidi, 8 December 2026: "there is no comma before the word AND." Neither a
 * serial comma in a list ("shelves, search and the reader") nor a comma
 * joining two clauses ("The backup ran and the log was clean"). A sentence
 * that wants the pause is split in two or takes a semicolon instead.
 *
 * Wording that is not ours keeps its own punctuation and is not in these
 * catalogues: the QCTO's sentence on a Statement of Results and its FISA
 * checklist live in files the server-phrase collector leaves in English.
 */
import { describe, expect, it } from "vitest";
import { en } from "@/lib/i18n/en";
import { server } from "@/lib/i18n/en-server";

const phrases: Record<string, string> = {
  ...(en as Record<string, string>),
  ...(server as Record<string, string>),
};

describe("house style in what the platform says", () => {
  it("reads a decent number of phrases, or this test is measuring nothing", () => {
    expect(Object.keys(phrases).length).toBeGreaterThan(1000);
  });

  it("never puts a comma before 'and'", () => {
    const offending = Object.entries(phrases)
      .filter(([, text]) => /,\s+and\b/.test(text))
      .map(([key, text]) => `${key}: ${text}`);

    expect(offending, "Drop the comma, or split the sentence. See CLAUDE.md, 'How generated text must read'.").toEqual([]);
  });
});
