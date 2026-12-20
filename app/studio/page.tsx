import Link from "next/link";
import { notFound } from "next/navigation";
import { pageLocale, requirePermission, requireTenant } from "@/lib/request";
import { hasStudio, listProjects } from "@/lib/studio/projects";
import { AppShell, Card } from "@/components/app-shell";
import { Guide } from "@/components/ui";
import { NewProjectForm } from "./studio-forms";
import { isTransferred, nextAction, statusLabel } from "./status";
import { AttentionMascot } from "@/components/tenant-illustration";

/**
 * The programme studio (job sheet D133): builds a whole programme from the
 * regulator's documents. Granted to one person; to anybody else this page does
 * not exist.
 */
export default async function StudioPage() {
  const tenant = await requireTenant();
  const session = await requirePermission("qualification:manage");
  if (!hasStudio(session)) notFound();
  const { day } = await pageLocale();
  const projects = await listProjects(session);
  // The most recent programme not yet transferred to the LMS is the one to carry on with.
  const first = projects.find((p) => !isTransferred(p)) ?? null;
  const firstNext = first ? nextAction(first) : null;

  return (
    <AppShell tenant={tenant} session={session}>
      <div className="mb-6">
        <h1 className="text-xl font-semibold">Programme studio</h1>
        <p className="mt-1 max-w-3xl text-sm text-[var(--muted)]">
          Builds a whole learning programme from the regulator&apos;s documents: the study units, the roll-out schedule, the handbook, the workbooks and summative assessments with their assessor guides and the learning programme matrix. You approve the study units; the rest is written through your AI extension. Once built, its documents are checked and approved; only then is the programme transferred to the LMS, where its upload creates a draft qualification.
        </p>
      </div>
      <section aria-label="Your next step" className="mb-6 flex gap-4 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <AttentionMascot height={56} />
        <div className="min-w-0 flex-1">
          {first ? (
            <>
              <p className="text-base font-bold">
                {first.saqaId ? `${first.saqaId} ` : ""}
                {first.title}: {firstNext!.label.toLowerCase()}
              </p>
              <p className="mt-1 text-sm">The programme page shows every step, from the regulator&apos;s documents to the draft qualification, and which one you are on.</p>
              <Link href={`/studio/${first.id}${firstNext!.anchor}`} className="mt-3 inline-block rounded-md bg-[var(--brand-primary)] px-4 py-2 text-sm font-medium text-white hover:opacity-90">
                {firstNext!.label} →
              </Link>
            </>
          ) : (
            <>
              <p className="text-base font-bold">{projects.length ? "Every programme has been transferred to the LMS. Start the next one" : "Start your first programme"}</p>
              <p className="mt-1 text-sm">Upload the qualification document, the curriculum and the assessment specification under Start a programme; for a skills programme, its Skills Programme Document and curriculum. They are read at once.</p>
              <a href="#start" className="mt-3 inline-block rounded-md bg-[var(--brand-primary)] px-4 py-2 text-sm font-medium text-white hover:opacity-90">
                Start a programme →
              </a>
            </>
          )}
        </div>
      </section>
      <div className="space-y-6">
        <Card title="Your programmes">
          {projects.length === 0 ? (
            <p className="text-sm text-[var(--muted)]">None yet. Start one below.</p>
          ) : (
            <ul className="divide-y divide-[var(--border)] text-sm">
              {projects.map((p) => {
                const next = nextAction(p);
                return (
                  <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                    <div className="min-w-0">
                      <Link href={`/studio/${p.id}`} className="font-semibold text-[var(--brand-primary)] hover:underline">
                        {p.saqaId ? `${p.saqaId} ` : ""}
                        {p.title}
                      </Link>
                      <p className="text-xs text-[var(--muted)]">
                        {statusLabel(p)}
                        {p.approvedBy ? ` · study units approved by ${p.approvedBy}` : ""}
                        {p.signedOffBy ? ` · approved for the LMS by ${p.signedOffBy}` : ""} · started {day(p.createdAt, { short: true })}
                      </p>
                    </div>
                    <Link href={`/studio/${p.id}${next.anchor}`} className="rounded-md border border-[var(--brand-primary)] px-3 py-1 text-sm font-medium text-[var(--brand-primary)] hover:bg-[var(--brand-primary)] hover:text-white">
                      {next.label} →
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
        <div id="start" />
        <Card
          title="Start a programme"
          guide={
            <Guide
              label="How it works"
              points={[
                "Upload the regulator's documents: three for a qualification or part qualification, two for a skills programme. They are read at once, without AI.",
                "Switch on your AI extension and propose the study units; approve them or ask again.",
                "Build. It takes a few hours for a full qualification; you can leave the page and come back.",
                "Check the documents: read each one, correct by hand or have it written again, then approve the programme for the LMS. This is the quality sign-off.",
                "Once approved, the programme is transferred to the LMS. Start its upload under New qualification. Until the qualification is created you can recall it to change the study units and build again.",
              ]}
            />
          }
        >
          <NewProjectForm prefix="CF" />
        </Card>
      </div>
    </AppShell>
  );
}
