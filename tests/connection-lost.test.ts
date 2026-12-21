/**
 * A dropped connection is not a fault (21 December 2026): the error pages wait
 * for the server and come back by themselves, and the studio's refresh asks
 * the server first rather than fail the page.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CONNECTION_LOST, connectionLost } from "@/lib/connection-lost";

const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");

describe("a lost connection", () => {
  it("is told apart from a real fault, by what browsers say", () => {
    for (const message of ["network error", "Failed to fetch", "Load failed", "NetworkError when attempting to fetch resource.", "fetch failed"]) {
      expect(connectionLost(new TypeError(message))).toBe(true);
    }
    expect(connectionLost({ name: "ChunkLoadError", message: "Loading chunk 12 failed." })).toBe(true);
    expect(connectionLost(new Error("Cannot read properties of undefined (reading 'map')"))).toBe(false);
    expect(connectionLost(null)).toBe(false);
  });

  it("brings both error pages back by themselves, and never for a server fault", () => {
    for (const page of ["app/error.tsx", "app/global-error.tsx"]) {
      const source = read(page);
      expect(source).toMatch(/!error\.digest && connectionLost\(error\)/);
      expect(source).toMatch(/whenServerAnswers\(\(\) => location\.reload\(\)\)/);
    }
  });

  it("refreshes the studio only once the server answers", () => {
    const source = read("app/studio/refresh.tsx");
    expect(source).toMatch(/fetch\("\/api\/health"/);
    expect(source).toMatch(/if \(r\.ok\) router\.refresh\(\)/);
    expect(source).toMatch(/navigator\.onLine === false/);
  });

  it("reads as the house style asks", () => {
    for (const text of Object.values(CONNECTION_LOST)) {
      expect(text).not.toMatch(/—/);
      expect(text).not.toMatch(/, and /);
    }
  });
});
