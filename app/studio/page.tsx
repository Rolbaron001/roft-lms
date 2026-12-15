import Link from "next/link";
import { notFound } from "next/navigation";
import { pageLocale, requirePermission, requireTenant } from "@/lib/request";
import { hasStudio, listProjects } from "@/lib/studio/projects";
import { AppShell, Card } from "@/components/app-shell";
import { Guide } from "@/components/ui";
import { NewProjectForm } from "./studio-forms";
import { STATUS } from "./status";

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

  return (
    <AppShell tenant={tenant} session={session}>
      <div className="mb-6">
        <h1 className="text-xl font-semibold">Programme studio</h1>
        <p className="mt-1 max-w-3xl text-sm text-[var(--muted)]">
          Builds a whole learning programme from the regulator&apos;s documents: the study units, the roll-out schedule, the handbook, the workbooks and summative assessments with their assessor guides and the learning programme matrix. You approve the study units; the rest is written through your AI extension, and you send the finished programme to the LMS as a draft qualification.
        </p>
      </div>
      <div className="space-y-6">
        <Card title="Your programmes">
          {projects.length === 0 ? (
            <p className="text-sm text-[var(--muted)]">None yet. Start one below.</p>
          ) : (
            <ul className="divide-y divide-[var(--border)] text-sm">
              {projects.map((p) => (
                <li key={p.id} className="flex flex-wrap items-baseline justify-between gap-3 py-2">
                  <Link href={`/studio/${p.id}`} className="font-medium text-[var(--brand-primary)] hover:underline">
                    {p.saqaId ? `${p.saqaId} ` : ""}
                    {p.title}
                  </Link>
                  <span className="text-xs text-[var(--muted)]">
                    {STATUS[p.status] ?? p.status} · {day(p.createdAt, { short: true })}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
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
