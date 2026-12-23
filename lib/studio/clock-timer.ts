import { takeUpRuns } from "./projects";

/**
 * Looks every minute for Studio builds whose time has come: the allowance has
 * reset, or the server working on them was restarted (23 December 2026).
 * Started once by instrumentation.ts when the server starts.
 */
const kept = globalThis as unknown as { __studioClock?: ReturnType<typeof setInterval> };

export function startStudioClock() {
  if (kept.__studioClock) return;
  let busy = false;
  const look = async () => {
    if (busy) return;
    busy = true;
    try {
      const taken = await takeUpRuns();
      if (taken.length) console.info(`[studio clock] carried on with ${taken.length} build(s): ${taken.join(", ")}`);
    } catch (error) {
      // The database is briefly away during a release; the next minute asks again.
      console.warn(`[studio clock] ${(error as Error).message.split("\n")[0].slice(0, 200)}`);
    } finally {
      busy = false;
    }
  };
  kept.__studioClock = setInterval(() => void look(), 60_000);
  kept.__studioClock.unref?.();
}
