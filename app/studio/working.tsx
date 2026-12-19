"use client";

import { useEffect, useState } from "react";

/**
 * What the Studio is doing while it works (Roland, 19 December 2026: "there
 * needs to be a thinking icon or something that shows me that something is
 * happening"). A turning circle, the time since the work started, counted on
 * the page, and the server's latest word on what it is doing. The page itself
 * reloads its data every few seconds (Refresh), so the message moves on as
 * the work does.
 */
export function Working({ since, message, progress }: { since: string | null; message: string | null; progress?: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const seconds = since ? Math.max(0, Math.floor((now - new Date(since).getTime()) / 1000)) : null;
  const elapsed = seconds === null ? null : seconds < 60 ? `${seconds} seconds` : `${Math.floor(seconds / 60)} min ${String(seconds % 60).padStart(2, "0")} s`;
  return (
    <div role="status" aria-live="polite" className="mb-6 flex items-start gap-3 rounded-xl border border-[var(--brand-primary)]/30 bg-[var(--surface)] p-4">
      <span aria-hidden className="mt-0.5 inline-block h-6 w-6 shrink-0 animate-spin rounded-full border-[3px] border-[var(--brand-primary)] border-t-transparent" />
      <div className="min-w-0 text-sm">
        <p className="font-semibold">
          The Studio is working{elapsed ? `: ${elapsed} so far` : ""}
          {progress ? ` · ${progress}` : ""}
        </p>
        <p className="mt-0.5">{message ?? "Starting."}</p>
        <p className="mt-1 text-xs text-[var(--muted)]">
          This page updates itself every few seconds. Proposing study units usually takes 3 to 10 minutes; a whole build takes hours. You can leave the page and come back: the work carries on.
        </p>
      </div>
    </div>
  );
}
