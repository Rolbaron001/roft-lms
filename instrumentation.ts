/**
 * Runs once when the server starts (Next.js calls it by this name).
 *
 * Starts the Studio's token clock. Only in the Node.js server, and only where
 * the platform-wide connection exists, since the clock looks across providers.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs" && process.env.DATABASE_ADMIN_URL) {
    const { startStudioClock } = await import("./lib/studio/clock-timer");
    startStudioClock();
  }
}
