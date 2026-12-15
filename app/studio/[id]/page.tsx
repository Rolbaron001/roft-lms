import Link from "next/link";
import { notFound } from "next/navigation";
import { pageLocale, requirePermission, requireTenant } from "@/lib/request";
import { getProject, hasStudio, isRunning } from "@/lib/studio/projects";
import { documentPlan, moduleByCode } from "@/lib/studio/plan";
import type { ProgrammeSource } from "@/lib/studio/model";
import { AppShell, Card } from "@/components/app-shell";
import { ApproveForm, BuildForm, ProposeForm, RewriteForm, SendForm } from "../studio-forms";
import { Refresh } from "../refresh";
import { STATUS } from "../status";

/** One programme in the studio: its study units, the build and what was built. */
export default async function StudioProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const tenant = await requireTenant();
  const session = await requirePermission("qualification:manage");
  if (!hasStudio(session)) notFound();
  const { day } = await pageLocale();
  const found = await getProject(session, id);
  if (!found) notFound();
  const { project, files, plan } = found;
  const source = project.source as ProgrammeSource;
  const working = isRunning(project.id);
  const built = files.filter((f) => f.kind === "built");
  const docs = plan ? documentPlan(source, plan) : null;
  const rewritable = docs
    ? [
        { key: "hb-front", label: "Handbook: introduction and conclusion" },
        ...docs.workbooks.map((w) => ({ key: `wb-${w.number}`, label: `Workbook ${w.number} (SU${w.studyUnit}, ${w.module}${w.parts > 1 ? ` part ${w.part}` : ""})` })),
        ...docs.summatives.flatMap((s) => [1, 2].map((v) => ({ key: `sa-${s.studyUnit}-v${v}`, label: `Summative ${s.studyUnit}, Version ${v}` }))),
        ...source.modules.filter((m) => m.component !== "workplace").flatMap((m) => m.topics.map((t) => ({ key: `hb-${t.code}`, label: `Handbook: ${t.code} ${t.title}` }))),
      ]
    : [];

  return (
    <AppShell tenant={tenant} session={session}>
      {working ? <Refresh /> : null}
      <div className="mb-6">
        <Link href="/studio" className="text-sm text-[var(--muted)] hover:underline">← Programme studio</Link>
        <h1 className="mt-2 text-xl font-semibold">
          {project.saqaId ? `${project.saqaId} ` : ""}
          {project.title}
        </h1>
        <p className="mt-1 text-sm text-[var(--muted)]">
          {working ? "Working" : (STATUS[project.status] ?? project.status)}
          {project.status === "building" || working ? ` · ${project.done} of ${project.total} documents` : ""}
          {` · ${source.modules.length} modules, ${source.exitLevelOutcomes.length} exit level outcomes`}
        </p>
        {project.message ? <p className="mt-2 max-w-3xl rounded-md bg-amber-50 p-3 text-sm text-amber-900">{project.message}</p> : null}
      </div>

      <div className="space-y-6">
        <div id="study-units" />
        <Card title="1. Study units">
          {plan ? (
            <div className="space-y-4">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-[var(--muted)]">
                  <tr><th className="py-1 pr-3">Unit</th><th className="pr-3">Title</th><th className="pr-3">Modules</th><th>Credits</th></tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {plan.studyUnits.map((u) => (
                    <tr key={u.number} className="align-top">
                      <td className="py-2 pr-3 font-medium">SU{u.number}<div className="text-xs text-[var(--muted)]">ELO {u.outcomes.join(", ")}</div></td>
                      <td className="pr-3">{u.title}<div className="text-xs text-[var(--muted)]">{u.rationale}</div></td>
                      <td className="pr-3">{u.primary.join(", ")}</td>
                      <td>{u.primary.reduce((a, c) => a + (moduleByCode(source, c)?.credits ?? 0), 0)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {project.approvedAt ? (
                <p className="text-sm" style={{ color: "var(--success)" }}>
                  Approved{project.approvedBy ? ` by ${project.approvedBy}` : ""}, {day(project.approvedAt, { short: true })}.
                </p>
              ) : (
                <ApproveForm projectId={project.id} />
              )}
              {!working ? <ProposeForm projectId={project.id} again /> : null}
            </div>
          ) : working ? (
            <p className="text-sm text-[var(--muted)]">Proposing the study units...</p>
          ) : (
            <ProposeForm projectId={project.id} again={false} />
          )}
        </Card>

        {project.approvedAt ? (
          <Card title="2. Build the programme">
            {docs ? (
              <p className="mb-3 text-sm text-[var(--muted)]">
                {docs.workbooks.length} workbooks and {docs.summatives.length} summative assessments in two versions, each with an assessor guide; the handbook; the roll-out schedule; the study unit alignment; the learning programme matrix.
              </p>
            ) : null}
            {working ? (
              <p className="text-sm">Building: {project.done} of {project.total}. You can leave this page.</p>
            ) : (
              <BuildForm projectId={project.id} label={built.length ? "Build again (keeps what is written)" : project.status === "failed" || project.status === "building" ? "Continue" : "Build"} />
            )}
          </Card>
        ) : null}

        {built.length ? (
          <Card title="3. Check the documents">
            <p className="mb-3 text-sm">
              <a href={`/studio/${project.id}/zip`} className="font-medium text-[var(--brand-primary)] hover:underline">Download them all (zip)</a>
            </p>
            <ul className="mb-6 columns-1 text-sm sm:columns-2">
              {built.map((f) => (
                <li key={f.id} className="py-0.5">
                  <a href={`/studio/${project.id}/file/${f.id}`} className="text-[var(--brand-primary)] hover:underline">{f.path}</a>
                </li>
              ))}
            </ul>
            {!working ? <RewriteForm projectId={project.id} documents={rewritable} /> : null}
          </Card>
        ) : null}

        {built.length && !working ? (
          <Card title="4. Send to the LMS">
            <p className="mb-3 text-sm text-[var(--muted)]">
              Sends the regulator&apos;s documents and everything built to the folder import, as if the folder had been uploaded. You check what was read there, and the qualification is created in draft.
              {project.ingestJobId ? " It was sent before; sending again starts a new import." : ""}
            </p>
            {project.approvedAt ? (
              <SendForm projectId={project.id} />
            ) : (
              <p className="text-sm text-amber-800">
                <a href="#study-units" className="underline">Approve the study units</a> first: they are the subject-matter sign-off.
              </p>
            )}
          </Card>
        ) : null}
      </div>
    </AppShell>
  );
}
