import { describe, expect, it } from "vitest";
import { byKind, riskKind } from "@/lib/risk";

describe("the three kinds of risk (D93)", () => {
  it("files each reason under its kind", () => {
    expect(riskKind("closed")).toBe("academic");
    expect(riskKind("overdue")).toBe("academic");
    expect(riskKind("documents")).toBe("administrative");
    expect(riskKind("absent")).toBe("behavioural");
  });

  it("lists academic first, then administrative, then behavioural, by name within each", () => {
    const rows = [
      { name: "Zola", reason: "absent" as const },
      { name: "Bongi", reason: "documents" as const },
      { name: "Yusuf", reason: "overdue" as const },
      { name: "Anna", reason: "closed" as const },
    ];
    expect(byKind(rows).map((row) => row.name)).toEqual(["Anna", "Yusuf", "Bongi", "Zola"]);
  });
});
