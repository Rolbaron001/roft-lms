"use client";

import { useEffect, useState } from "react";
import { CONNECTION_LOST, connectionLost, whenServerAnswers } from "@/lib/connection-lost";

/**
 * When a page fails in the browser: what to do next, and a report to the
 * server log so the cause can be found (see app/api/client-error/route.ts).
 *
 * Plain English rather than translated text, because the translation layer
 * may be what failed. Replaces the framework's bare "This page couldn't load",
 * which said nothing about whether the work just done had been saved
 * (Roland, 17 November 2026: it had been, both times).
 *
 * Says where the fault was and gives a reference for IT support (D129;
 * Roland, 11 December 2026: "They need to know what is wrong"). A fault on
 * the server carries the framework's digest, which the server log records
 * beside the cause; a fault in the browser gets a reference of its own,
 * reported to the log with it.
 */
export default function PageError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const [reference] = useState(() => error.digest ?? `F-${Math.random().toString(36).slice(2, 8).toUpperCase()}`);
  useEffect(() => {
    fetch("/api/client-error", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ url: location.pathname, message: error.message, digest: reference, stack: error.stack }),
    }).catch(() => {});
  }, [error, reference]);
  // A dropped connection is not a fault: wait for the server and come back by itself (21 December 2026).
  const lost = !error.digest && connectionLost(error);
  useEffect(() => (lost ? whenServerAnswers(() => location.reload()) : undefined), [lost]);

  if (lost) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16" role="status">
        <h1 className="text-lg font-semibold">{CONNECTION_LOST.title}</h1>
        <p className="mt-2 text-sm text-[var(--muted)]">{CONNECTION_LOST.body}</p>
        <p className="mt-4 flex items-center gap-2 text-sm">
          <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-[var(--border)] border-t-[var(--brand-primary)]" aria-hidden />
          {CONNECTION_LOST.waiting}
        </p>
        <button type="button" onClick={() => location.reload()} className="mt-4 rounded-md border border-[var(--border)] px-4 py-2 text-sm">
          Reload now
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-xl px-4 py-16">
      <h1 className="text-lg font-semibold">This page could not be shown</h1>
      <p className="mt-2 text-sm text-[var(--muted)]">
        What you did before this may well have been saved: a commit, an upload or a build finishes on the server even when the page
        after it fails. Reload the page, or go back and open the qualification to see what is there.
      </p>
      <div className="mt-4 flex gap-2">
        <button type="button" onClick={() => location.reload()} className="rounded-md bg-[var(--brand-primary)] px-4 py-2 text-sm font-medium text-white">
          Reload
        </button>
        <button type="button" onClick={() => history.back()} className="rounded-md border border-[var(--border)] px-4 py-2 text-sm">
          Back
        </button>
        <button type="button" onClick={() => reset()} className="rounded-md border border-[var(--border)] px-4 py-2 text-sm">
          Try again
        </button>
      </div>
      <p className="mt-6 text-sm">
        {error.digest ? "The server could not build this page." : "Your browser could not show this page."} If reloading does not help, ask
        your IT support for help and give them reference <strong>{reference}</strong>.
      </p>
    </div>
  );
}
