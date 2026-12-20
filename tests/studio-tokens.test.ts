/**
 * Roland, 20 December 2026, on the fourth usage reset for one programme: "Run
 * through the coding, make sure that it is using tokens effectively" and
 * "There is no "Continue" button, only "Build Again". I don't want to build
 * again, I want to continue where it left off."
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { refusesPlain } from "@/lib/extensions/claude-code";
import { studioSteps } from "@/app/studio/steps";

const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");

describe("the Studio's requests carry no agent around them", () => {
  it("asks plainly: its own system prompt, no tools", () => {
    expect(read("lib/studio/projects.ts")).toMatch(/maxOutputTokens: STUDIO_MAX_OUTPUT, plain: true/);
    const provider = read("lib/extensions/claude-code.ts");
    expect(provider).toContain('"--system-prompt"');
    expect(provider).toContain('"--tools", ""');
  });

  it("falls back to the usual form only when the plain form itself was refused", () => {
    expect(refusesPlain("error: unknown option '--tools'")).toBe(true);
    expect(refusesPlain("Invalid request · Please run /login")).toBe(true);
    expect(refusesPlain("You've hit your 5-hour limit · resets 9:40pm (UTC)")).toBe(false);
    expect(refusesPlain("Claude Code did not answer within 1800 seconds.")).toBe(false);
    expect(refusesPlain("OAuth token has expired")).toBe(false);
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
