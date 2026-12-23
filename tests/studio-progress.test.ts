/**
 * Progress during a long build (Roland, 21 December 2026: "A user becomes
 * concerned that things have stalled, because the status isn't keeping track
 * of the progress properly"): what is being written now, for how long, when
 * the last piece finished, and wording that fits the work in hand.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { howLong, pieceName } from "@/lib/studio/piece-names";

const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");

describe("the pieces by name", () => {
  it("names every kind of piece the build writes", () => {
    expect(pieceName("wb-5")).toBe("workbook 5");
    expect(pieceName("wb-5-extra")).toBe("workbook 5, the topics it missed");
    expect(pieceName("sa-2-v1")).toBe("the summative assessment for study unit 2, version 1");
    expect(pieceName("hb-front")).toBe("the handbook's front matter");
    expect(pieceName("hb-KM01")).toBe("the handbook for KM01");
    expect(pieceName("fp-12")).toBe("the facilitation plan for lecture 12");
    expect(pieceName("ho-3")).toBe("the handouts for study unit 3");
    expect(pieceName("rl-3-again")).toBe("the reading list for study unit 3");
    expect(pieceName("fisa-v2-practical")).toBe("the FISA practical paper, version 2");
    expect(pieceName("mock-eisa")).toBe("the Mock EISA");
    expect(pieceName("study-units")).toBe("the study units");
  });

  it("says how long in words that fit a line", () => {
    expect(howLong(50_000)).toBe("50 seconds");
    expect(howLong(4 * 60_000 + 10_000)).toBe("4 min");
    expect(howLong(72 * 60_000)).toBe("1 h 12 min");
  });
});

describe("the working panel", () => {
  const working = read("app/studio/working.tsx");
  const projects = read("lib/studio/projects.ts");

  it("speaks of proposing only while proposing", () => {
    expect(working).toMatch(/building\s*\?\s*\/\/[^\n]*\n\s*"A whole programme takes several hours/);
    expect(working).toMatch(/: "Proposing the study units usually takes 3 to 10 minutes\."/);
  });

  it("shows what is being written now and when the last piece finished", () => {
    expect(working).toMatch(/Now writing \{pieceName\(p\.key\)\}/);
    expect(working).toMatch(/Last piece finished \{ago\(lastPieceAt\)\} ago/);
    expect(projects).toMatch(/ask: watched\(id, extensionAsk\(session, id\)\)/);
    expect(projects).toMatch(/forgetWriting\(id\)/);
    expect(read("app/studio/[id]/page.tsx")).toMatch(/\{\.\.\.writingNow\(project\.id\)\}/);
  });

  it("says so when every piece is written and the documents are being made", () => {
    expect(projects).toMatch(/Every piece is written; putting the documents together\./);
  });
});
