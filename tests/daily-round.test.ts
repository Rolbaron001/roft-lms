/**
 * Each role's daily round (job sheet D77): a step is done when nothing waits
 * at it, the next step is the first with something waiting, and every step
 * leads to a page that exists from wherever the round is shown.
 */
import { describe, expect, it } from "vitest";
import { translator } from "@/lib/i18n";
import { adminRound, nextInRounds, roundFromDashboard } from "@/lib/daily-round";
import type { RoleDashboard } from "@/lib/dashboard-kit";
import type { AdminDashboard } from "@/lib/dashboard";

const t = translator("en");

function dashboard(role: string, tiles: { key: string; count: number; href: string }[]): RoleDashboard {
  return {
    role,
    tiles: tiles.map((tile) => ({ ...tile, label: "Summatives to assess", detail: "The oldest has waited 2 days", open: "Open the queue", tone: "warning" })),
    main: [],
    side: [],
  };
}

describe("a role's daily round", () => {
  it("marks steps done where nothing waits, and names the first that has work as next", () => {
    const round = roundFromDashboard(dashboard("assessor", [{ key: "summatives", count: 3, href: "/assess" }]), t, "Assessor", ["enrolment:read_all"]);
    expect(round?.steps.map((step) => [step.key, step.done])).toEqual([
      ["referred", true],
      ["summatives", false],
      ["workbooksToMark", true],
      ["orals", true],
    ]);
    const next = nextInRounds([round!]);
    expect(next?.key).toBe("summatives");
    expect(next?.state).toBe("3 summatives to assess");
    expect(next?.href).toBe("/assess");
  });

  it("sends a step whose tile points down the home page to a page that exists", () => {
    const round = roundFromDashboard(dashboard("assessor", [{ key: "summatives", count: 3, href: "#to-assess" }]), t, "Assessor", []);
    expect(round?.steps.find((step) => step.key === "summatives")?.href).toBe("/assess");
    for (const step of round!.steps) expect(step.href.startsWith("/")).toBe(true);
  });

  it("leaves out steps the person cannot do", () => {
    const facilitator = roundFromDashboard(dashboard("instructor", []), t, "Facilitator", ["assessment:assess"]);
    expect(facilitator?.steps.some((step) => step.key === "workbooks")).toBe(false);
    const assessor = roundFromDashboard(dashboard("assessor", []), t, "Assessor", []);
    expect(assessor?.steps.some((step) => step.key === "orals")).toBe(false);
  });

  it("has no round for a role without one, and nothing next when all is done", () => {
    expect(roundFromDashboard(dashboard("external_verifier", []), t, "External Verifier", [])).toBeNull();
    const clear = roundFromDashboard(dashboard("moderator", []), t, "Moderator", []);
    expect(nextInRounds([clear!])).toBeNull();
  });

  it("gives the SDF, the workplace coach and the line manager a round of their own (D137)", () => {
    const sdf = roundFromDashboard(dashboard("skills_development_facilitator", [{ key: "leisa", count: 7, href: "/statutory/notify#overdue" }]), t, "SDF", []);
    expect(sdf?.steps.map((step) => [step.key, step.done])).toEqual([["leisa", false], ["statutoryGaps", true], ["noInduction", true]]);
    expect(nextInRounds([sdf!])?.href).toBe("/statutory/notify#overdue");
    const coach = roundFromDashboard(dashboard("workplace_coach", []), t, "Workplace coach", []);
    expect(coach?.steps.map((step) => step.key)).toEqual(["toSign", "returned"]);
    const manager = roundFromDashboard(dashboard("line_manager", []), t, "Line Manager", []);
    expect(manager?.steps.every((step) => step.done && step.href.startsWith("/"))).toBe(true);
  });

  it("builds the administrator's round from the provider's dashboard", () => {
    const data = {
      urgent: [{ key: "registers", count: 2, href: "/cohorts/c1/sessions/s1", on: "2026-12-01", tone: "warning" }],
      setup: [{ id: "c2", name: "New cohort", startDate: "2027-01-10", learners: 0, next: "learners", step: 1 }],
      running: [],
    } as unknown as AdminDashboard;
    const round = adminRound(data, t, "Administrator");
    const next = nextInRounds([round]);
    expect(next?.key).toBe("setup");
    expect(next?.href).toBe("/cohorts/c2");
    expect(round.steps.find((step) => step.key === "registers")?.state).toBe("2 class sessions with no register");
    expect(round.steps.find((step) => step.key === "appeals")?.done).toBe(true);
  });
});

describe("where the round shows", () => {
  it("is on the home page and the work pages, and obeys the guidance setting", async () => {
    const { readFileSync } = await import("node:fs");
    const component = readFileSync("components/daily-round.tsx", "utf8");
    expect(component.match(/guided\(\)/g)?.length).toBe(2);
    expect(readFileSync("app/page.tsx", "utf8")).toContain("<DailyRoundGuide rounds={rounds} />");
    for (const page of ["app/assess/page.tsx", "app/moderate/page.tsx", "app/fisa/page.tsx", "app/reassessments/page.tsx", "app/cohorts/[id]/sessions/[sessionId]/page.tsx"]) {
      expect(readFileSync(page, "utf8")).toContain("<RoundStrip");
    }
  });
});
