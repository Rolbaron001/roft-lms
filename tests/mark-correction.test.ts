/**
 * Marks that do not add up, corrected in the document itself (job sheet D68,
 * Roland, 1 December 2026). With the real 121151 SU5 Workbook 1 and its
 * assessor guide: Part D states 20 marks, and its questions in the guide add
 * up to 24 (4, 6, 4, 6 and 4).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { correctMarksInDocx, MarkCorrectionError } from "@/lib/mark-correction";
import { readDocxText } from "@/lib/office";

const fixture = (name: string) => new Uint8Array(readFileSync(join(process.cwd(), "tests/fixtures", name)));
const guide = fixture("121151-su5-wb1-ag.docx");
const partD = {
  title: "Part D: Short Answer Questions (Theoretical Foundations)",
  stated: 20,
  nextTitle: null,
  items: [4, 6, 4, 6, 4],
  numbers: ["1", "2", "3", "4", "5"],
};
const lines = (bytes: Uint8Array) => readDocxText(bytes).split("\n");
const line = (bytes: Uint8Array, start: RegExp) => lines(bytes).find((one) => start.test(one)) ?? "";

describe("correcting marks in the document", () => {
  it("makes the stated total the questions' total, where the questions were right", () => {
    const corrected = correctMarksInDocx(guide, partD, { total: 24 });
    expect(line(corrected, /^Part D:/)).toBe("Part D: Short Answer Questions Memorandum (24 Marks)");
    // Nothing else changed: the questions keep their marks.
    expect(line(corrected, /^Question 2 \(IAC0103\)/)).toMatch(/\(6 Marks\)$/);
    expect(lines(corrected).length).toBe(lines(guide).length);
  });

  it("corrects the questions' marks on their own lines, where the total was right, and nothing in the marking scheme", () => {
    const corrected = correctMarksInDocx(guide, partD, { items: [4, 4, 4, 4, 4] });
    expect(line(corrected, /^Question 2 \(IAC0103\)/)).toMatch(/\(4 Marks\)$/);
    expect(line(corrected, /^Question 4 \(IAC0107\)/)).toMatch(/\(4 Marks\)$/);
    expect(line(corrected, /^Question 1 \(IAC0101\)/)).toMatch(/\(4 Marks\)$/);
    expect(line(corrected, /^Part D:/)).toMatch(/\(20 Marks\)$/);
    // The marking scheme's own "(1 Mark)" lines are untouched.
    const scheme = (bytes: Uint8Array) => lines(bytes).filter((one) => /\(1 Mark\)/.test(one)).length;
    expect(scheme(corrected)).toBe(scheme(guide));
  });

  it("refuses a document that does not print the figures, saying to correct it by hand", () => {
    expect(() => correctMarksInDocx(fixture("121151-su5-wb1.docx"), partD, { total: 24 })).toThrow(MarkCorrectionError);
    expect(() => correctMarksInDocx(fixture("121151-su5-wb1.docx"), partD, { total: 24 })).toThrow(/by hand/);
  });
});
