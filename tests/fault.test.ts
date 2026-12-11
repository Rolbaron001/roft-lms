import { describe, expect, it, vi } from "vitest";
import { faultReference, faultSummary, unexpected } from "@/lib/fault";

describe("faults the person on screen cannot put right (D129)", () => {
  it("says what kind of fault it was", () => {
    expect(faultSummary(Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" }))).toBe("the database did not answer");
    expect(faultSummary(Object.assign(new Error("write failed"), { code: "ENOSPC" }))).toBe("the server has run out of storage space");
    expect(faultSummary(new Error("wrapped", { cause: Object.assign(new Error("x"), { code: "ENOENT" }) }))).toBe(
      "a file the platform needs could not be found",
    );
    expect(faultSummary(new Error("Cannot read properties of undefined"))).toBe("the platform met a fault it could not handle");
  });

  it("gives a reference that the server log carries too", () => {
    expect(faultReference()).toMatch(/^F-[2-9A-HJ-NP-Z]{6}$/);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const message = unexpected(new Error("boom"), "submitted");
    const reference = message.match(/reference (F-\w{6})\.$/)?.[1];
    expect(message).toMatch(/^That could not be submitted: the platform met a fault it could not handle\. Try once more\./);
    expect(message).toContain("ask your IT support for help");
    expect(log).toHaveBeenCalledWith(`fault ${reference}`, expect.any(Error));
    log.mockRestore();
  });
});
