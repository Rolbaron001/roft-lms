"use client";

import { useEffect, useState } from "react";
import { CONNECTION_LOST, connectionLost, whenServerAnswers } from "@/lib/connection-lost";

/**
 * The last resort, when the layout itself failed: its own page, since nothing
 * of the app's can be relied on. Reports to the server log as app/error.tsx does.
 */
export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  const [reference] = useState(() => error.digest ?? `F-${Math.random().toString(36).slice(2, 8).toUpperCase()}`);
  useEffect(() => {
    fetch("/api/client-error", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ url: location.pathname, message: error.message, digest: reference, stack: error.stack, global: true }),
    }).catch(() => {});
  }, [error, reference]);
  // A dropped connection is not a fault: wait for the server and come back by itself (21 December 2026).
  const lost = !error.digest && connectionLost(error);
  useEffect(() => (lost ? whenServerAnswers(() => location.reload()) : undefined), [lost]);

  return (
    <html lang="en-GB">
      <body style={{ fontFamily: "system-ui, sans-serif", background: "#fff", color: "#222", margin: 0 }}>
        {lost ? (
          <div role="status" style={{ maxWidth: 560, margin: "64px auto", padding: "0 16px" }}>
            <h1 style={{ fontSize: 18 }}>{CONNECTION_LOST.title}</h1>
            <p style={{ fontSize: 14, color: "#555" }}>{CONNECTION_LOST.body}</p>
            <p style={{ fontSize: 14 }}>{CONNECTION_LOST.waiting}…</p>
            <button type="button" onClick={() => location.reload()} style={{ padding: "8px 16px" }}>
              Reload now
            </button>
          </div>
        ) : (
        <div style={{ maxWidth: 560, margin: "64px auto", padding: "0 16px" }}>
          <h1 style={{ fontSize: 18 }}>This page could not be shown</h1>
          <p style={{ fontSize: 14, color: "#555" }}>
            What you did before this may well have been saved: a commit, an upload or a build finishes on the server even when the page
            after it fails. Reload the page, or go back and open the qualification to see what is there.
          </p>
          <button type="button" onClick={() => location.reload()} style={{ padding: "8px 16px", marginRight: 8 }}>
            Reload
          </button>
          <button type="button" onClick={() => history.back()} style={{ padding: "8px 16px" }}>
            Back
          </button>
          <p style={{ fontSize: 14, marginTop: 24 }}>
            {error.digest ? "The server could not build this page." : "Your browser could not show this page."} If reloading does not
            help, ask your IT support for help and give them reference <strong>{reference}</strong>.
          </p>
        </div>
        )}
      </body>
    </html>
  );
}
