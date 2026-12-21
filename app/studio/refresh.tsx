"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/**
 * Reloads the page's data every few seconds while the studio is working.
 * Only when the server answers first: a refresh made while the connection is
 * down fails, and a failed refresh used to replace the page with "This page
 * could not be shown" (101321, 21 December 2026). Skipped while the tab is
 * hidden or the browser is offline; the next one catches up.
 */
export function Refresh({ seconds = 15 }: { seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    let busy = false;
    const timer = setInterval(() => {
      if (busy || document.hidden || navigator.onLine === false) return;
      busy = true;
      fetch("/api/health", { cache: "no-store" })
        .then((r) => {
          if (r.ok) router.refresh();
        })
        .catch(() => {})
        .finally(() => {
          busy = false;
        });
    }, seconds * 1000);
    return () => clearInterval(timer);
  }, [router, seconds]);
  return null;
}
