"use client";

import { useEffect, useState } from "react";
import { howLong } from "@/lib/studio/piece-names";

/**
 * The token clock (Roland, 23 December 2026: "A timer/clock should note the
 * time that tokens reset and then automatically restart a stalled process
 * once this time is reached"). Counts down to the moment the Studio carries
 * on by itself; the server keeps the time, so the page need not stay open.
 */
export function TokenClock({
  resumeAt,
  message,
  left,
  minutesLeft,
  runBy,
  children,
}: {
  resumeAt: string | null;
  message: string | null;
  left: number;
  minutesLeft: number;
  runBy: string | null;
  children: React.ReactNode;
}) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const timer = setInterval(tick, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, []);
  const at = resumeAt ? new Date(resumeAt) : null;
  const clock = at?.toLocaleString("en-ZA", { timeZone: "Africa/Johannesburg", weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", hour12: false });
  const seconds = at && now ? Math.max(0, Math.round((at.getTime() - now) / 1000)) : null;
  const two = (n: number) => String(n).padStart(2, "0");
  return (
    <div role="status" className="mb-6 rounded-xl border border-[var(--brand-primary)]/30 bg-[var(--surface)] p-4 text-sm">
      <div className="flex flex-wrap items-center gap-4">
        <span className="min-w-28 rounded-lg bg-[var(--brand-primary)] px-3 py-2 text-center font-mono text-xl font-bold tabular-nums text-white" aria-hidden>
          {seconds === null ? "--:--:--" : `${two(Math.floor(seconds / 3600))}:${two(Math.floor((seconds % 3600) / 60))}:${two(seconds % 60)}`}
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-semibold">{!at || seconds === 0 ? "The Studio carries on by itself within a few minutes" : `The Studio carries on by itself on ${clock}`}</p>
          {message ? <p className="mt-0.5">{message}</p> : null}
          <p className="mt-0.5 text-[var(--muted)]">
            {left ? `${left} pieces still to write${minutesLeft ? `, about ${howLong(minutesLeft * 60_000)} of writing at the usual pace` : ""}. ` : ""}
            Nothing has to be pressed and this page may be closed.{runBy ? ` It uses ${runBy}'s AI extension until the programme is finished or stopped.` : ""}
          </p>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3">{children}</div>
    </div>
  );
}
