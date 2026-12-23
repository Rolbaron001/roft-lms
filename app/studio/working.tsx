"use client";

import { useEffect, useState } from "react";
import { howLong, pieceName } from "@/lib/studio/piece-names";

/**
 * What the Studio is doing while it works (Roland, 19 December 2026: "there
 * needs to be a thinking icon or something that shows me that something is
 * happening"). A turning circle, the time since the work started, counted on
 * the page, and the server's latest word on what it is doing. The page itself
 * reloads its data every few seconds (Refresh), so the message moves on as
 * the work does.
 *
 * Since 21 December 2026 also what the AI is writing at this moment, for how
 * long, and when the last piece was finished: a workbook takes minutes, and a
 * count that stands still for that long looked like a stall ("A user becomes
 * concerned that things have stalled, because the status isn't keeping track
 * of the progress properly").
 */
export function Working({
  since,
  message,
  progress,
  building,
  pieces = [],
  lastPieceAt = null,
  minutesLeft = 0,
  runBy = null,
  stop,
}: {
  since: string | null;
  message: string | null;
  progress?: string;
  building: boolean;
  pieces?: { key: string; since: string; attempt: number }[];
  lastPieceAt?: string | null;
  /** Writing time left at the usual pace, waits for the allowance not counted. */
  minutesLeft?: number;
  runBy?: string | null;
  stop?: React.ReactNode;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const seconds = since ? Math.max(0, Math.floor((now - new Date(since).getTime()) / 1000)) : null;
  const elapsed = seconds === null ? null : seconds < 60 ? `${seconds} seconds` : `${Math.floor(seconds / 60)} min ${String(seconds % 60).padStart(2, "0")} s`;
  const ago = (at: string) => howLong(now - new Date(at).getTime());
  return (
    <div role="status" aria-live="polite" className="mb-6 flex items-start gap-3 rounded-xl border border-[var(--brand-primary)]/30 bg-[var(--surface)] p-4">
      <span aria-hidden className="mt-0.5 inline-block h-6 w-6 shrink-0 animate-spin rounded-full border-[3px] border-[var(--brand-primary)] border-t-transparent" />
      <div className="min-w-0 text-sm">
        <p className="font-semibold">
          The Studio is working{elapsed ? `: ${elapsed} so far` : ""}
          {progress ? ` · ${progress}` : ""}
        </p>
        <p className="mt-0.5">{message ?? "Starting."}</p>
        {pieces.length ? (
          <ul className="mt-1">
            {pieces.map((p) => (
              <li key={p.key}>
                Now writing {pieceName(p.key)}
                {p.attempt > 1 ? `, try ${p.attempt} of 3 (the last answer needed correcting)` : ""}: {ago(p.since)} so far.
              </li>
            ))}
          </ul>
        ) : null}
        {building && minutesLeft ? <p className="mt-0.5">About {howLong(minutesLeft * 60_000)} of writing left at the usual pace, not counting waits for the AI&apos;s allowance.</p> : null}
        {building && lastPieceAt ? <p className="mt-0.5 text-[var(--muted)]">Last piece finished {ago(lastPieceAt)} ago.</p> : null}
        <p className="mt-1 text-xs text-[var(--muted)]">
          {/* Only what applies to the work in hand (Roland, 21 December 2026: a build still spoke of proposing study units). */}
          This page updates itself every few seconds.{" "}
          {building
            ? // Live's own timings, 21 December 2026 (ai_runs, most requests): workbooks 4 to 7 minutes, summatives 8 to 12.
              "A whole programme takes several hours. A workbook usually takes 4 to 7 minutes and a summative assessment 8 to 12, so the count can stand still while one is written."
            : "Proposing the study units usually takes 3 to 10 minutes."}{" "}
          You can leave the page or sign out: the work carries on{runBy ? ` with ${runBy}'s AI extension` : ""} until it is finished or stopped. When the AI&apos;s allowance runs out it waits and carries on by itself.
        </p>
        {stop ? <div className="mt-2">{stop}</div> : null}
      </div>
    </div>
  );
}
