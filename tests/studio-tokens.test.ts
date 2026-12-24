/**
 * Roland, 20 December 2026, on the fourth usage reset for one programme: "Run
 * through the coding, make sure that it is using tokens effectively" and
 * "There is no "Continue" button, only "Build Again". I don't want to build
 * again, I want to continue where it left off."
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { claudeCodeProvider, refusesPlain } from "@/lib/extensions/claude-code";
import { writtenLighter } from "@/lib/studio/build";
import { studioSteps } from "@/app/studio/steps";

const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");

describe("the Studio's requests carry no agent around them", () => {
  it("asks plainly: its own system prompt, no tools", () => {
    expect(read("lib/studio/projects.ts")).toMatch(/maxOutputTokens: STUDIO_MAX_OUTPUT, plain: true/);
    const provider = read("lib/extensions/claude-code.ts");
    expect(provider).toContain('"--system-prompt"');
    // No tool at all, except the web and nothing else for the one request that researches (23 December 2026).
    // A scanned page is opened with the file reader (24 December 2026); the Studio's writing sends no pictures.
    expect(provider).toContain('const tools = input.pictures?.length ? "Read" : input.research ? "WebSearch,WebFetch" : "";');
    expect(read("lib/studio/projects.ts")).not.toContain("pictures:");
    expect(provider).toContain('"--tools", tools');
    // Confined to its own directory: a bare Read opens the server's own files.
    expect(provider).toContain('const OWN_DIRECTORY = "Read(./**)";');
    expect(provider).not.toContain('"--allowedTools", "Read")');
  });

  it("falls back to the usual form only when the plain form itself was refused", () => {
    expect(refusesPlain("error: unknown option '--tools'")).toBe(true);
    expect(refusesPlain("Invalid request · Please run /login")).toBe(true);
    expect(refusesPlain("You've hit your 5-hour limit · resets 9:40pm (UTC)")).toBe(false);
    expect(refusesPlain("Claude Code did not answer within 1800 seconds.")).toBe(false);
    expect(refusesPlain("OAuth token has expired")).toBe(false);
  });
});

describe("Opus writes the content; a lighter model only rearranges it", () => {
  it("sends facilitation plans, handouts and reading lists to the lighter model", () => {
    for (const key of ["fp-1", "fp-26", "ho-3", "rl-2", "rl-2-again"]) expect(writtenLighter(key)).toBe(true);
  });

  it("keeps everything that decides coverage of the outcomes with the person's own model", () => {
    for (const key of ["study-units", "hb-KM-01-01", "hb-front", "hb-KM-01-extra", "wb-1", "wb-1-extra", "sa-2-v1", "sa-2-v2", "fisa-v1-written", "fisa-v2-practical", "mock-eisa"]) {
      expect(writtenLighter(key)).toBe(false);
    }
  });

  it("asks Claude Code's lighter model by alias, so it follows the latest Sonnet", () => {
    expect(claudeCodeProvider.lighterModel).toBe("sonnet");
    expect(read("lib/extensions/index.ts")).toMatch(/input\.lighter && provider\.lighterModel/);
  });
});

describe("the check's report follows the build", () => {
  it("checks again when a build ends, so a finished programme never shows the morning's gaps", () => {
    const source = read("lib/studio/projects.ts");
    const end = source.indexOf('status: failed.length ? "failed" : "built"');
    expect(end).toBeGreaterThan(0);
    expect(source.lastIndexOf("checkAndSave(session, id, input.source, plan, input.rules)", end)).toBeGreaterThan(source.indexOf("const out = await buildProgramme("));
  });
});

describe("a build that stopped continues where it stopped", () => {
  it("names the button Continue, not Build again, and says nothing is paid for twice", () => {
    expect(read("app/studio/[id]/page.tsx")).toContain('"Continue where it stopped"');
    const steps = studioSteps({
      id: "p",
      status: "failed",
      approvedAt: new Date(),
      builtCount: 12,
      working: false,
      ingestJobId: null,
      importStatus: null,
      unitCount: 4,
    } as Parameters<typeof studioSteps>[0]);
    const build = steps.find((s) => s.key === "build")!;
    expect(build.prompt).toContain("Continue where it stopped");
    expect(build.prompt).not.toContain("Build again");
  });
});
