import Link from "next/link";
import { notFound } from "next/navigation";
import { pageLocale, requirePermission, requireTenant } from "@/lib/request";
import { getProject, hasStudio, isRunning } from "@/lib/studio/projects";
import { documentPlan, moduleByCode } from "@/lib/studio/plan";
import type { ProgrammeSource } from "@/lib/studio/model";
import { AppShell, Card } from "@/components/app-shell";
import { ApproveForm, BuildForm, ProposeForm, RewriteForm, SendForm } from "../studio-forms";
import { Refresh } from "../refresh";
import { studioDocuments } from "../documents";
import { STATUS } from "../status";
import { StudioGuide } from "../guide";
import { studioSteps } from "../steps";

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
  const groups = studioDocuments(files);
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

      <StudioGuide
        steps={studioSteps({
          id: project.id,
          hasPlan: !!plan,
          unitCount: plan?.studyUnits.length ?? 0,
          approvedAt: project.approvedAt,
          builtCount: built.length,
          working,
          ingestJobId: project.ingestJobId,
          firstDocumentId: groups[0]?.documents[0]?.id ?? null,
        })}
      />

      <div className="space-y-6">
        <div id="study-units" />
        <Card title="1. Study units">
          {plan ? (
            <div className="space-y-4">
              <ol className="space-y-3">
                {plan.studyUnits.map((u) => {
                  const credits = u.primary.reduce((a, c) => a + (moduleByCode(source, c)?.credits ?? 0), 0);
                  return (
                    <li key={u.number} className="overflow-hidden rounded-lg border border-[var(--border)] border-l-4 border-l-[var(--brand-primary)] bg-white">
                      <div className="flex flex-wrap items-start justify-between gap-3 px-4 pt-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-[var(--brand-primary)]">
                            <span>Study Unit {u.number}</span>
                            <span className="rounded-full bg-[var(--brand-primary)] px-2 py-0.5 text-[10px] text-white">ELO {u.outcomes.join(", ")}</span>
                          </div>
                          <h3 className="mt-1 text-base font-bold leading-snug">{u.title}</h3>
                        </div>
                        <div className="shrink-0 text-right">
                          <div className="text-xl font-bold leading-none text-[var(--brand-primary)]">{credits}</div>
                          <div className="text-xs text-[var(--muted)]">credits</div>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-1.5 px-4 pt-2">
                        {u.primary.map((c) => {
                          const m = moduleByCode(source, c);
                          const tone = c.startsWith("KM") ? "border-sky-200 bg-sky-50 text-sky-900" : c.startsWith("PM") ? "border-amber-200 bg-amber-50 text-amber-900" : "border-emerald-200 bg-emerald-50 text-emerald-900";
                          return (
                            <span key={c} title={m?.title} className={`rounded-md border px-2 py-0.5 text-xs font-medium ${tone}`}>
                              {c}
                              {m?.credits ? <span className="ml-1 font-normal opacity-70">{m.credits} cr</span> : null}
                            </span>
                          );
                        })}
                      </div>
                      <details className="group px-4 pb-3 pt-2">
                        <summary className="cursor-pointer select-none text-xs font-semibold text-[var(--muted)] hover:text-[var(--brand-primary)]">Why these modules</summary>
                        <p className="mt-1.5 text-sm leading-relaxed text-[var(--muted)]">{u.rationale}</p>
                      </details>
                    </li>
                  );
                })}
              </ol>
              <p className="flex flex-wrap gap-3 text-xs text-[var(--muted)]">
                <span><span className="mr-1 inline-block h-2.5 w-2.5 rounded-sm border border-sky-200 bg-sky-50 align-middle" />Knowledge</span>
                <span><span className="mr-1 inline-block h-2.5 w-2.5 rounded-sm border border-amber-200 bg-amber-50 align-middle" />Practical</span>
                <span><span className="mr-1 inline-block h-2.5 w-2.5 rounded-sm border border-emerald-200 bg-emerald-50 align-middle" />Work experience</span>
              </p>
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

        <div id="build" />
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

        <div id="documents" />
        {built.length ? (
          <Card title="3. Check the documents">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-[var(--muted)]">Open any document to read it here, then move through the rest with Next.</p>
              <div className="flex gap-2 text-sm">
                {groups[0]?.documents[0] ? (
                  <Link href={`/studio/${project.id}/read/${groups[0].documents[0].id}`} className="rounded-md bg-[var(--brand-primary)] px-3 py-1.5 font-medium text-white hover:opacity-90">
                    Start reading
                  </Link>
                ) : null}
                <a href={`/studio/${project.id}/zip`} className="rounded-md border border-[var(--border)] px-3 py-1.5 hover:bg-[var(--border)]/40">Download all (zip)</a>
              </div>
            </div>
            <div className="mb-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {groups.map((g) => (
                <div key={g.title} className="rounded-lg border border-[var(--border)] border-t-4 border-t-[var(--brand-primary)] bg-white p-3">
                  <div className="mb-1.5 flex items-baseline justify-between">
                    <h3 className="text-sm font-bold">{g.title}</h3>
                    <span className="text-xs text-[var(--muted)]">{g.documents.length}</span>
                  </div>
                  <ul className="space-y-0.5 text-sm">
                    {g.documents.map((d) => (
                      <li key={d.id} className={d.guide ? "pl-3 text-xs" : ""}>
                        <Link href={`/studio/${project.id}/read/${d.id}`} className={d.guide ? "text-[var(--muted)] hover:text-[var(--brand-primary)] hover:underline" : "text-[var(--brand-primary)] hover:underline"}>
                          {d.guide ? "Assessor guide" : d.label}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
            {!working ? <RewriteForm projectId={project.id} documents={rewritable} /> : null}
          </Card>
        ) : null}

        <div id="send" />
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
