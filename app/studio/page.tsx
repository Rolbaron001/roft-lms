import Link from "next/link";
import { notFound } from "next/navigation";
import { pageLocale, requirePermission, requireTenant } from "@/lib/request";
import { hasStudio, listProjects } from "@/lib/studio/projects";
import { AppShell, Card } from "@/components/app-shell";
import { Guide } from "@/components/ui";
import { NewProjectForm } from "./studio-forms";
import { STATUS, nextAction } from "./status";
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
  // The most recent programme not yet sent is the one to carry on with.
  const first = projects.find((p) => !p.ingestJobId) ?? null;
  const firstNext = first ? nextAction(first.status, false, !!first.approvedAt) : null;

  return (
    <AppShell tenant={tenant} session={session}>
      <div className="mb-6">
        <h1 className="text-xl font-semibold">Programme studio</h1>
        <p className="mt-1 max-w-3xl text-sm text-[var(--muted)]">
          Builds a whole learning programme from the regulator&apos;s documents: the study units, the roll-out schedule, the handbook, the workbooks and summative assessments with their assessor guides and the learning programme matrix. You approve the study units; the rest is written through your AI extension, and you send the finished programme to the LMS as a draft qualification.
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
              <p className="text-base font-bold">Start your first programme</p>
              <p className="mt-1 text-sm">Upload the qualification document, the curriculum and the assessment specification under Start a programme. They are read at once.</p>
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
                const next = nextAction(p.status, !!p.ingestJobId, !!p.approvedAt);
                return (
                  <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                    <div className="min-w-0">
                      <Link href={`/studio/${p.id}`} className="font-semibold text-[var(--brand-primary)] hover:underline">
                        {p.saqaId ? `${p.saqaId} ` : ""}
                        {p.title}
                      </Link>
                      <p className="text-xs text-[var(--muted)]">
                        {STATUS[p.status] ?? p.status}
                        {p.approvedBy ? ` · study units approved by ${p.approvedBy}` : ""} · started {day(p.createdAt, { short: true })}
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
                "Upload the three documents. They are read at once, without AI.",
                "Switch on your AI extension and propose the study units; approve them or ask again.",
                "Build. It takes a few hours for a full qualification; you can leave the page and come back.",
                "Check the documents, write any of them again with your instruction, then send the programme to the LMS.",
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
