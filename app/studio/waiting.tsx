import Link from "next/link";
import type { AuthenticatedSession } from "@/lib/session";
import { waitingForLms } from "@/lib/studio/projects";
import { AttentionMascot } from "@/components/tenant-illustration";
import { SendForm } from "./studio-forms";

/**
 * Programmes from the studio waiting to become qualifications, at the top of
 * New qualification (Roland, 17 December 2026: "This must be under Upload a
 * New Qualification ... There should be a list of qualifications that have
 * moved from the Studio and are waiting for upload. I should be able to
 * select from the available list and start the upload process part of which
 * would automatically import the Identification Documents").
 *
 * Starting the upload hands the programme to the folder import with the
 * regulator's documents first, as on any new qualification. Only for the
 * studio's own users, so in the studio's English rather than the catalogue.
 */
export async function StudioWaiting({ session }: { session: AuthenticatedSession }) {
  const waiting = await waitingForLms(session);
  if (!waiting.length) return null;
  return (
    <section aria-label="From the programme studio" className="mb-6 rounded-xl border-2 border-[var(--brand-primary)] bg-[var(--surface)] p-4">
      <div className="flex gap-4">
        <AttentionMascot height={56} />
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold uppercase tracking-wide text-[var(--brand-primary)]">From the programme studio</p>
          <h2 className="text-base font-bold">
            {waiting.length === 1 ? "1 programme is waiting to be uploaded" : `${waiting.length} programmes are waiting to be uploaded`}
          </h2>
          <p className="mt-1 max-w-3xl text-sm text-[var(--muted)]">
            Approved and built in the studio. Start the upload: the regulator&apos;s documents go in first, as on any new qualification, then the study units and every document built. You check what was read and the qualification is created in draft.
          </p>
          <ul className="mt-3 space-y-2">
            {waiting.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--border)] bg-white px-3 py-2">
                <div className="min-w-0">
                  <div className="font-semibold">
                    {p.saqaId ? `${p.saqaId} ` : ""}
                    {p.title}
                  </div>
                  <div className="text-xs text-[var(--muted)]">
                    {p.documents} documents ·{" "}
                    <Link href={`/studio/${p.id}`} className="underline underline-offset-2">
                      open in the studio
                    </Link>
                    {p.ingestJobId ? " · upload started, not yet finished" : ""}
                  </div>
                </div>
                {p.ingestJobId ? (
                  <div className="flex items-center gap-2">
                    <Link href={`/imports/${p.ingestJobId}`} className="rounded-md bg-[var(--brand-primary)] px-3 py-1.5 text-sm font-medium text-white hover:opacity-90">
                      Continue the upload →
                    </Link>
                    <SendForm projectId={p.id} label="Start again" quiet />
                  </div>
                ) : (
                  <SendForm projectId={p.id} label="Start the upload" />
                )}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
