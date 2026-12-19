/**
 * 19 December 2026: on live, every call to withPlatformScope made a new owner
 * pool and never closed it, because the pool was only remembered outside
 * production. 96 idle connections filled PostgreSQL's 100 slots and every
 * page failed with "sorry, too many clients already". The owner pool is now
 * one per process, in production too. This runs as production does.
 */
import { afterAll, describe, expect, it, vi } from "vitest";
import { sql } from "drizzle-orm";

describe("the owner connection does not leak (19 December 2026)", () => {
  afterAll(() => {
    vi.unstubAllEnvs();
  });

  it("opens at most a few connections however often it is used, in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.resetModules();
    const { withPlatformScope } = await import("@/db/client");
    const count = async () => {
      const [row] = await withPlatformScope("count this process's own owner connections", (tx) =>
        tx.execute(sql`select count(*)::int as n from pg_stat_activity where usename = current_user and application_name = current_setting('application_name')`),
      );
      return (row as { n: number }).n;
    };
    const before = await count();
    for (let i = 0; i < 50; i += 1) await withPlatformScope("test: the pool is reused, not made again", (tx) => tx.execute(sql`select 1`));
    const after = await count();
    expect(after - before).toBeLessThanOrEqual(3);
  });
});
