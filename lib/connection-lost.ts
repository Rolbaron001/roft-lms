/**
 * A page that failed because the browser lost its connection to the server,
 * not because anything on the server went wrong (Roland, 21 December 2026:
 * 101321's build page went to "This page could not be shown" when his
 * connection dropped for a moment at 07:33 while the page refreshed itself).
 * Imports nothing, so the error pages can use it when the rest of the app
 * cannot be relied on.
 */
export function connectionLost(error: { message?: string; name?: string } | null | undefined): boolean {
  if (!error) return false;
  return /network ?error|failed to fetch|load failed|fetch failed|networkerror|chunkloaderror|loading chunk|connection (was )?(closed|reset|lost)/i.test(`${error.name ?? ""} ${error.message ?? ""}`);
}

/** Wording for that case, the same on both error pages. */
export const CONNECTION_LOST = {
  title: "The connection to the server was lost",
  body: "Nothing you did is lost: work on the server, a build included, carries on without this page. The page comes back by itself as soon as the connection does.",
  waiting: "Waiting for the connection",
};

/**
 * Calls back once the server answers again: when the browser says it is
 * online, and every few seconds in case it never says. Returns the cancel.
 */
export function whenServerAnswers(back: () => void, seconds = 5): () => void {
  let stopped = false;
  const tryNow = () => {
    if (stopped || (typeof navigator !== "undefined" && navigator.onLine === false)) return;
    // The app's own health check: small, needs no sign-in and asks the database too.
    fetch("/api/health", { cache: "no-store" })
      .then((r) => {
        if (!stopped && r.ok) {
          stopped = true;
          back();
        }
      })
      .catch(() => {});
  };
  const timer = setInterval(tryNow, seconds * 1000);
  window.addEventListener("online", tryNow);
  return () => {
    stopped = true;
    clearInterval(timer);
    window.removeEventListener("online", tryNow);
  };
}
