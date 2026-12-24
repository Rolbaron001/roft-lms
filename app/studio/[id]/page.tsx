import Link from "next/link";
import { notFound } from "next/navigation";
import { pageLocale, requirePermission, requireTenant } from "@/lib/request";
import { BUILDING, getProject, hasStudio, isRunning, PROPOSING, piecesLeft, runningSince, writingNow, writingTimeLeft, type StudioSettings } from "@/lib/studio/projects";
import { Working } from "../working";
import { TokenClock } from "../token-clock";
import { requirementsOf } from "@/lib/studio/requirements";
import { documentPlan, moduleByCode, type DocumentPlan } from "@/lib/studio/plan";
import { needsPartChoice, type ProgrammeSource, type SourceModule } from "@/lib/studio/model";
import { AppShell, Card } from "@/components/app-shell";
import { fileTree } from "@/lib/programme-filing";
import { ApproveForm, BriefForm, BuildForm, CheckForm, PartForm, ProposeForm, RecallForm, RewriteForm, SignOffForm, StopForm } from "../studio-forms";
import type { StudioCheck } from "@/lib/studio/check";
import { Refresh } from "../refresh";
import { studioDocuments } from "../documents";
import { STATUS } from "../status";
import { StudioGuide } from "../guide";
import { canRecall, handover, handoverStatus, readyForCheck, signedOff, studioSteps } from "../steps";

/** One programme in the studio: its study units, the build and what was built. */
export default async function StudioProjectPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ module?: string }> }) {
  const { id } = await params;
  const { module: openModule } = await searchParams;
  const tenant = await requireTenant();
  const session = await requirePermission("qualification:manage");
  if (!hasStudio(session)) notFound();
  const { day } = await pageLocale();
  const found = await getProject(session, id);
  if (!found) notFound();
  const { project, files, plan } = found;
  const source = project.source as ProgrammeSource;
  const working = isRunning(project.id);
  const interrupted = !working && (project.message ?? "").startsWith(PROPOSING);
  // Waiting for the token allowance, or cut off by a restart: either way it carries on by itself (23 December 2026).
  const waiting = !working && !!project.runById;
  const minutesLeft = working || waiting ? await writingTimeLeft(session, found.remaining) : 0;
  const buildInterrupted = !working && (project.message ?? "").startsWith(BUILDING);
  const built = files.filter((f) => f.kind === "built");
  const groups = studioDocuments(files);
  // The programme's filing system (17 December 2026): the same folders as the reader's left panel.
  const tree = fileTree(files.filter((f) => f.kind === "built").map((f) => ({ id: f.id, path: f.path, kind: f.kind })));
  const marked = files.filter((f) => f.markedAt);
  const markedIds = new Set(marked.map((f) => f.id));
  const docs = plan ? documentPlan(source, plan) : null;
  // Where the hand-over to the LMS stands (17 December 2026).
  const facts = {
    status: project.status,
    approvedAt: project.approvedAt,
    signedOffAt: project.signedOffAt,
    builtCount: built.length,
    working,
    waiting,
    stillToWrite: piecesLeft(found.check),
    allWritten: !!found.check?.written.length && found.check.written.every((w) => w.done >= w.total) && !found.check.repairs,
    ingestJobId: project.ingestJobId,
    importStatus: found.importStatus,
    qualificationId: found.qualificationId,
  };
  const state = handover(facts);
  // The quality check (20 December 2026): built, not yet approved for the LMS.
  const checking = readyForCheck(facts) && !signedOff(facts) && !found.qualificationId;
  const locked = signedOff(facts) || !!found.qualificationId;
  const firstDocument = groups[0]?.documents[0] ?? null;
  const recall = canRecall(facts) ? <RecallForm projectId={project.id} uploadStarted={state === "uploading"} /> : null;
  // The documents set out part qualifications too: which programme this is comes first (D165).
  const choose = !plan && needsPartChoice(source);
  const steps = studioSteps({ ...facts, needsChoice: choose, hasChoice: !!source.parts?.length || typeof source.partChoice === "number", id: project.id, hasPlan: !!plan, unitCount: plan?.studyUnits.length ?? 0, firstDocumentId: firstDocument?.id ?? null, markedCount: marked.length });
  const signOff = (
    <div className="flex flex-wrap items-center gap-3">
      {firstDocument ? (
        <Link href={`/studio/${project.id}/read/${firstDocument.id}`} className="rounded-md border border-[var(--brand-primary)] px-4 py-2 text-sm font-medium text-[var(--brand-primary)] hover:bg-[var(--brand-primary)] hover:text-white">
          Start reading →
        </Link>
      ) : null}
      <SignOffForm projectId={project.id} documents={built.length} />
    </div>
  );
  const last = steps[steps.length - 1];
  const partForm = (
    <PartForm
      projectId={project.id}
      whole={`${source.title}: NQF Level ${source.nqfLevel ?? "?"}, ${source.totalCredits ?? "?"} credits, ${source.modules.length} modules`}
      parts={(source.parts ?? []).map((p) => ({ number: p.number, title: p.title, summary: `NQF Level ${p.nqfLevel ?? "?"}, ${p.credits ?? "?"} credits, ${p.modules.length} modules: ${p.modules.join(", ")}` }))}
    />
  );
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
      {working ? <Refresh seconds={5} /> : waiting ? <Refresh seconds={30} /> : null}
      <div className="mb-6">
        <Link href="/studio" className="text-sm text-[var(--muted)] hover:underline">← Programme studio</Link>
        <h1 className="mt-2 text-xl font-semibold">
          {project.saqaId ? `${project.saqaId} ` : ""}
          {project.title}
        </h1>
        {source.parent ? <p className="mt-1 text-sm">Part qualification of {source.parent.title}{source.parent.saqaId ? ` (${source.parent.saqaId})` : ""}</p> : null}
        <p className="mt-1 text-sm text-[var(--muted)]">
          {working
            ? "Working"
            : waiting
            ? "Waiting to carry on by itself"
            : !plan && project.status === "units"
              ? "Study units not proposed yet"
              : (handoverStatus(state) ?? (project.status === "built" && facts.stillToWrite ? `Built in part: ${facts.stillToWrite} pieces still to write` : project.status === "approved" && facts.allWritten ? "Everything written: the documents to put together" : (STATUS[project.status] ?? project.status)))}
          {project.status === "building" ? ` · ${project.done} of ${project.total} pieces written` : ""}
          {` · ${source.modules.length} modules, ${source.exitLevelOutcomes.length} exit level outcomes`}
        </p>
        {project.message && !working && !waiting ? (
          <p className="mt-2 max-w-3xl rounded-md bg-amber-50 p-3 text-sm text-amber-900">
            {/* Left by work that the server's restart cut off: say so, rather than seem to be working still. */}
            {interrupted
              ? "The work was interrupted, probably by a restart of the server, before the study units were ready. Press Propose the study units again; nothing is lost."
              : buildInterrupted
                ? "The build was interrupted, probably by a restart of the server. Everything written so far is kept; press Continue to carry on from where it stopped."
                : project.message}
          </p>
        ) : null}
        {state === "not_yet" ? (
          <div className="mt-3">
            <BriefForm projectId={project.id} brief={(project.settings as StudioSettings).brief ?? ""} />
          </div>
        ) : null}
      </div>

      {working ? (
        <Working
          since={runningSince(project.id)?.toISOString() ?? null}
          message={project.message}
          progress={project.status === "building" ? `${project.done} of ${project.total} pieces written` : undefined}
          building={project.status === "building"}
          {...writingNow(project.id)}
          minutesLeft={minutesLeft}
          runBy={found.runBy}
          stop={<StopForm projectId={project.id} />}
        />
      ) : waiting ? (
        <TokenClock
          resumeAt={project.resumeAt?.toISOString() ?? null}
          message={interrupted || buildInterrupted ? "The server was restarted while it was working." : project.message}
          left={found.remaining.length}
          minutesLeft={minutesLeft}
          runBy={found.runBy}
        >
          {project.runStage === "units" ? null : <BuildForm projectId={project.id} label="Try now" quietly />}
          <StopForm projectId={project.id} />
        </TokenClock>
      ) : null}

      <StudioGuide
        steps={steps}
        actions={
          working || waiting
            ? undefined
            : choose
            ? { choose: partForm }
            : !plan
            ? // The step's own button starts the work, rather than jumping to a button further down (19 December 2026).
              { propose: <ProposeForm projectId={project.id} again={false} /> }
            : plan && !project.approvedAt
            ? { approve: <ApproveForm projectId={project.id} /> }
            : checking
            ? { check: signOff }
            : state !== "not_yet"
              ? {
                  // The hand-over's own button, with the recall beside it while the LMS has not made the qualification.
                  lms: (
                    <div className="flex flex-wrap items-center gap-3">
                      <Link href={last.href} className="inline-block rounded-md bg-[var(--brand-primary)] px-4 py-2 text-sm font-medium text-white hover:opacity-90">
                        {last.button} →
                      </Link>
                      {recall}
                    </div>
                  ),
                }
              : undefined
        }
      />

      <div className="space-y-6">
        <Card title="What the programme requires">
          <RequirementsPanel source={source} />
        </Card>

        <div id="study-units" />
        <Card title="1. Study units">
          {plan ? (
            <div className="space-y-4">
              <ol className="space-y-3">
                {plan.studyUnits.map((u) => {
                  const credits = u.primary.reduce((a, c) => a + (moduleByCode(source, c)?.credits ?? 0), 0);
                  const shown = openModule && u.primary.includes(openModule) ? moduleByCode(source, openModule) : null;
                  return (
                    <li key={u.number} id={`unit-${u.number}`} className="scroll-mt-4 overflow-hidden rounded-lg border border-[var(--border)] border-l-4 border-l-[var(--brand-primary)] bg-white">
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
                          const open = shown?.code === c;
                          return (
                            <Link
                              key={c}
                              href={open ? `/studio/${project.id}#unit-${u.number}` : `/studio/${project.id}?module=${encodeURIComponent(c)}#unit-${u.number}`}
                              scroll={false}
                              title={open ? "Close" : `${m?.title ?? c}: its topics and documents`}
                              aria-expanded={open}
                              className={`rounded-md border px-2 py-0.5 text-xs font-medium transition hover:shadow-sm ${tone} ${open ? "ring-2 ring-[var(--brand-primary)] ring-offset-1" : ""}`}
                            >
                              {c}
                              {m?.credits ? <span className="ml-1 font-normal opacity-70">{m.credits} cr</span> : null}
                            </Link>
                          );
                        })}
                      </div>
                      {shown ? <ModulePanel projectId={project.id} module={shown} unit={u.number} files={files} docs={docs} progress={project.status === "building" ? { done: project.done, total: project.total } : null} /> : null}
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
              {/* Not once approved for the LMS: a recall comes first. */}
              {!working && !waiting && !locked ? <ProposeForm projectId={project.id} again /> : null}
            </div>
          ) : working || waiting ? (
            <p className="text-sm text-[var(--muted)]">Proposing the study units...</p>
          ) : choose ? (
            <p className="text-sm text-[var(--muted)]">Choose the programme to build first, in the step above.</p>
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
            ) : waiting ? (
              <p className="text-sm">{project.total ? `${project.done} of ${project.total} written. ` : ""}It carries on by itself; the clock at the top of the page says when.</p>
            ) : locked ? (
              // Approved for the LMS: building again would change what the LMS uploads (20 December 2026).
              <p className="text-sm text-[var(--muted)]">
                Built and approved for the LMS{project.signedOffBy ? ` by ${project.signedOffBy}` : ""}{project.signedOffAt ? `, ${day(project.signedOffAt, { short: true })}` : ""}. To build it again, recall it from the LMS first.
              </p>
            ) : (
              <div className="flex flex-wrap items-center gap-3">
                <BuildForm projectId={project.id} label={
                    // A build that stopped part-way (the usage limit, a sign-out, a restart) carries on: only what is missing is written (20 December 2026).
                    project.status === "failed" || project.status === "building" || facts.stillToWrite ? "Continue where it stopped" : facts.allWritten && project.status !== "built" ? "Put the documents together (no AI)" : built.length ? "Build again (keeps what is written)" : "Build the programme"
                  } />
                <CheckForm projectId={project.id} />
              </div>
            )}
            <p className="mt-2 text-xs text-[var(--muted)]">
              Before it writes anything, the Studio checks the programme against its documents and corrects what they settle. Check the programme does the same on its own; it uses no AI.
            </p>
            {found.check ? <CheckReport check={found.check} /> : null}
          </Card>
        ) : null}

        <div id="documents" />
        {built.length ? (
          <Card title="3. The documents">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <p className="max-w-3xl text-sm text-[var(--muted)]">
                {checking
                  ? "The quality check: read every document here with Next. Tick Mark for editing on one that needs correcting by hand and bring it back through the holding folder, or have it written again below. Then approve the programme under 4."
                  : !locked
                    ? "Open any document to read it here, then move through the rest with Next."
                    : found.qualificationId
                      ? "Open any document to read it here. They are corrected in the LMS now, in the qualification's Programme files."
                      : "Open any document to read it here. The programme is approved for the LMS, so they are not changed here; to change anything, recall it first."}
              </p>
              <div className="flex gap-2 text-sm">
                {groups[0]?.documents[0] ? (
                  <Link href={`/studio/${project.id}/read/${groups[0].documents[0].id}`} className="rounded-md bg-[var(--brand-primary)] px-3 py-1.5 font-medium text-white hover:opacity-90">
                    Start reading
                  </Link>
                ) : null}
                <a href={`/studio/${project.id}/zip`} className="rounded-md border border-[var(--border)] px-3 py-1.5 hover:bg-[var(--border)]/40">Download all (zip)</a>
              </div>
            </div>
            {marked.length ? (
              <p className="mb-3 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
                <span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-amber-400 align-middle" />
                {marked.length} marked for editing. <Link href={`/studio/${project.id}/read/${marked[0].id}`} className="font-medium underline underline-offset-2">Open the holding folder</Link> beside any document to save them out and take them back.
              </p>
            ) : null}
            <div className="mb-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {tree.map((folder) => (
                <div key={folder.key} className="rounded-lg border border-[var(--border)] border-t-4 border-t-[var(--brand-primary)] bg-white p-3">
                  <div className="mb-1.5 flex items-baseline justify-between">
                    <h3 className="text-sm font-bold">{folder.title}</h3>
                    <span className="text-xs text-[var(--muted)]">{folder.documents.length + folder.folders.reduce((a, f) => a + f.documents.length, 0)}</span>
                  </div>
                  {[{ key: "", title: "", documents: folder.documents }, ...folder.folders].map((sub) =>
                    sub.documents.length ? (
                      <div key={sub.key} className="mb-1.5">
                        {sub.title ? <div className="mt-1 text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">{sub.title}</div> : null}
                        <ul className="space-y-0.5 text-sm">
                          {sub.documents.map((d) => (
                            <li key={d.id} className={d.guide ? "pl-3 text-xs" : ""}>
                              <Link href={`/studio/${project.id}/read/${d.id}`} className={d.guide ? "text-[var(--muted)] hover:text-[var(--brand-primary)] hover:underline" : "text-[var(--brand-primary)] hover:underline"}>
                                {d.guide ? "Assessor guide" : d.label}
                              </Link>
                              {markedIds.has(d.id) ? <span title="Marked for editing" className="ml-1.5 inline-block h-2 w-2 rounded-full bg-amber-400 align-middle" /> : null}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null,
                  )}
                </div>
              ))}
            </div>
            {/* Written again only before the sign-off: after it, a recall comes first. */}
            {!working && !locked ? <RewriteForm projectId={project.id} documents={rewritable} /> : null}
          </Card>
        ) : null}

        <div id="check" />
        {checking ? (
          <Card title="4. Approve the programme for the LMS">
            <div className="space-y-3 text-sm">
              <p className="max-w-3xl">
                The quality sign-off. Approve once every document has been read and is right; only then is the programme transferred to the LMS, where it waits under New qualification. To change anything afterwards it has to be recalled.
              </p>
              {marked.length ? (
                <p className="rounded-md bg-amber-50 px-3 py-2 text-amber-900">
                  {marked.length} {marked.length === 1 ? "document is" : "documents are"} still marked for editing. Bring {marked.length === 1 ? "it" : "them"} back corrected through the holding folder, or untick {marked.length === 1 ? "it" : "them"}, before approving.
                </p>
              ) : null}
              {signOff}
            </div>
          </Card>
        ) : null}

        <div id="send" />
        <div id="lms" />
        {built.length && !working && !checking ? (
          <Card title={locked ? "5. To the LMS" : "4. To the LMS"}>
            {state === "created" ? (
              <p className="rounded-md bg-sky-50 px-3 py-2 text-sm text-sky-950">
                In the LMS as a draft qualification: its documents are read and corrected there, in the same folders.{" "}
                <Link href={`/qualifications/${found.qualificationId}/files`} className="font-medium underline underline-offset-2">
                  Open its programme files
                </Link>
              </p>
            ) : state !== "not_yet" ? (
              <div className="space-y-3 text-sm">
                <p className="font-semibold">
                  The programme has been transferred to the LMS
                  {project.signedOffBy ? `, approved by ${project.signedOffBy}` : ""}
                  {project.signedOffAt ? ` on ${day(project.signedOffAt, { short: true })}` : ""}.
                </p>
                <p className="max-w-3xl text-[var(--muted)]">{last.prompt}</p>
                <div className="flex flex-wrap items-center gap-3">
                  <Link href={last.href} className="rounded-md bg-[var(--brand-primary)] px-3 py-1.5 font-medium text-white hover:opacity-90">
                    {last.button} →
                  </Link>
                  {recall}
                </div>
              </div>
            ) : project.approvedAt ? (
              // Approved but not finished building: the quality check follows the build.
              <p className="text-sm text-[var(--muted)]">Once the build has finished without a document missing, its documents are checked and approved here; only then is it transferred to the LMS.</p>
            ) : (
              // Approved here, not by a jump back to section 1 (Heidi, 17 December 2026).
              <div className="space-y-2 text-sm">
                <p className="text-amber-800">
                  The study units are not approved yet. Approving them is the design sign-off; once approved{project.status === "built" ? "" : " and built"}, the documents are checked and the programme approved for the LMS.
                </p>
                <ApproveForm projectId={project.id} />
              </div>
            )}
          </Card>
        ) : null}
      </div>
    </AppShell>
  );
}

/**
 * What the regulator's documents require, set out before anything is built
 * (Roland, 23 December 2026), so the person approving the study units has it
 * beside them. Read from the documents by rules; what could not be found says so.
 */
function RequirementsPanel({ source }: { source: ProgrammeSource }) {
  const r = requirementsOf(source);
  const list = (title: string, items: string[]) =>
    items.length ? (
      <div>
        <p className="font-medium">{title}</p>
        <ul className="mt-1 list-disc space-y-0.5 pl-5 text-[var(--muted)]">{items.map((i) => <li key={i}>{i}</li>)}</ul>
      </div>
    ) : null;
  return (
    <div className="space-y-3 text-sm">
      <p className="max-w-4xl">{r.purpose ?? "No purpose statement could be read from the documents."}</p>
      <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          ["Learners enter with", r.entry ?? "Not found in the documents"],
          ["Outcomes to reach", `${r.outcomes} exit level outcomes with ${r.outcomeCriteria} assessment criteria`],
          ["To teach and assess", `${r.topics} topics with ${r.criteria} internal assessment criteria`],
          ["Hours of learning", `${r.hours.knowledge} knowledge, ${r.hours.practical} practical, ${r.hours.workplace} in the workplace`],
        ].map(([term, detail]) => (
          <div key={term} className="rounded-md border border-[var(--border)] bg-white p-3">
            <dt className="text-xs text-[var(--muted)]">{term}</dt>
            <dd className="mt-0.5 font-medium">{detail}</dd>
          </div>
        ))}
      </dl>
      {r.tasks.length + r.physical.length + r.human.length + r.legal.length ? (
        <details>
          <summary className="cursor-pointer font-medium text-[var(--brand-primary)]">The occupation&apos;s tasks and what the provider must have</summary>
          <div className="mt-2 grid gap-4 lg:grid-cols-2">
            {list("The occupation's tasks", r.tasks)}
            {list("Facilities and resources", r.physical)}
            {list("People", r.human)}
            {list("Legal requirements", r.legal)}
          </div>
        </details>
      ) : null}
      {source.notes.length ? (
        <details>
          <summary className="cursor-pointer font-medium text-[var(--brand-primary)]">Where the documents disagree or leave something out ({source.notes.length})</summary>
          <ul className="mt-2 list-disc space-y-0.5 pl-5 text-[var(--muted)]">{source.notes.map((n) => <li key={n}>{n}</li>)}</ul>
        </details>
      ) : null}
    </div>
  );
}

/** The Studio's last check (D148): what it corrected, what is written and what is left. */
function CheckReport({ check }: { check: StudioCheck }) {
  const left = check.written.reduce((a, w) => a + w.total - w.done, 0);
  const repairs = check.repairs ?? 0;
  const when = new Date(check.at).toLocaleString("en-ZA", { timeZone: "Africa/Johannesburg", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  return (
    <div className="mt-4 rounded-md border border-[var(--border)] p-4 text-sm">
      <p className="font-semibold text-[var(--brand-primary)]">Last check, {when}</p>
      {check.blocking.length ? (
        <div className="mt-2 rounded-md bg-red-50 p-3 text-red-900">
          <p className="font-medium">To put right before writing more:</p>
          <ul className="mt-1 list-disc pl-5">{check.blocking.map((b) => <li key={b}>{b}</li>)}</ul>
        </div>
      ) : (
        <p className="mt-1 text-[var(--muted)]">{left || repairs ? `Ready to continue: ${[left ? `${left} pieces still to write` : "", repairs ? `${repairs} written pieces with gaps to close` : ""].filter(Boolean).join(" and ")}.` : "Everything is written."}</p>
      )}
      {check.corrected.length ? (
        <div className="mt-2">
          <p className="font-medium">Corrected from the documents:</p>
          <ul className="mt-1 list-disc pl-5 text-[var(--muted)]">{check.corrected.map((c) => <li key={c}>{c}</li>)}</ul>
        </div>
      ) : null}
      {check.warnings.length ? (
        <div className="mt-2">
          <p className="font-medium">To look at (the build goes on):</p>
          <ul className="mt-1 list-disc pl-5 text-amber-900">{check.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
        </div>
      ) : null}
      {check.written.length ? (
        <table className="mt-3 w-full max-w-xl text-left">
          <thead>
            <tr className="text-xs text-[var(--muted)]">
              <th className="py-1 font-medium">Piece</th>
              <th className="py-1 font-medium">Written</th>
              <th className="py-1 font-medium">Still to write</th>
            </tr>
          </thead>
          <tbody>
            {check.written.map((w) => (
              <tr key={w.kind} className="border-t border-[var(--border)]">
                <td className="py-1">{w.kind}</td>
                <td className="py-1">{w.done} of {w.total}</td>
                <td className={`py-1 ${w.total - w.done ? "font-medium" : "text-[var(--muted)]"}`}>{w.total - w.done || "None"}</td>
              </tr>
            ))}
          </tbody>
          {check.countedAt ? (
            <caption className="caption-bottom pt-1 text-left text-xs text-[var(--muted)]">Counted as this page opened, so it follows the build.</caption>
          ) : null}
        </table>
      ) : null}
      {check.troubled.length ? (
        <details className="mt-3">
          <summary className="cursor-pointer font-medium">{check.troubled.length} pieces kept with problems the AI could not put right</summary>
          <p className="mt-1 text-xs text-[var(--muted)]">Once the build finishes, any of them can be written again with an instruction, under 3. The documents.</p>
          <ul className="mt-1 list-disc pl-5 text-xs text-[var(--muted)]">{check.troubled.map((t) => <li key={t}>{t}</li>)}</ul>
        </details>
      ) : null}
    </div>
  );
}

/**
 * One module, opened from its chip (Roland, 17 December 2026: "If it's listed
 * or displayed, I must be able to use it ... click on the blue, yellow and
 * green buttons and see applicable items"). What the curriculum says it
 * covers, then every document built for it, each opening in the reader.
 */
function ModulePanel({
  projectId,
  module,
  unit,
  files,
  docs,
  progress,
}: {
  projectId: string;
  module: SourceModule;
  unit: number;
  files: { id: string; path: string; kind: string; markedAt: Date | null }[];
  docs: DocumentPlan | null;
  /** While a build runs: how far its writing has got. */
  progress: { done: number; total: number } | null;
}) {
  const built = files.filter((f) => f.kind === "built");
  const named = (pattern: RegExp) => built.filter((f) => pattern.test(f.path.split("/").pop() ?? ""));
  const workbooks = (docs?.workbooks ?? []).filter((w) => w.module === module.code);
  const links: { label: string; note?: string; file: (typeof built)[number] | undefined }[] = [
    ...workbooks.flatMap((w) => [
      { label: `Workbook ${w.number}${w.parts > 1 ? ` (part ${w.part} of ${w.parts})` : ""}`, note: w.topics.join(", "), file: named(new RegExp(`\\bWB${w.number}\\.docx$`, "i"))[0] },
      { label: `Workbook ${w.number}: assessor guide`, file: named(new RegExp(`\\bWB${w.number} AG\\.docx$`, "i"))[0] },
    ]),
    ...(module.component === "workplace"
      ? []
      : [1, 2].flatMap((v) => [
          { label: `Summative ${unit}, Version ${v}`, note: "assesses the whole study unit", file: named(new RegExp(`\\bSA${unit} V${v}\\.docx$`, "i"))[0] },
          { label: `Summative ${unit}, Version ${v}: assessor guide`, file: named(new RegExp(`\\bSA${unit} V${v} AG\\.docx$`, "i"))[0] },
        ])),
    ...(module.component === "knowledge" ? [{ label: "Handbook", note: `its ${module.code} sections`, file: named(/Handbook\.docx$/i)[0] }] : []),
    { label: "Learning Programme Matrix", note: `where ${module.code} is delivered and assessed`, file: named(/Learning Programme Matrix\.docx$/i)[0] },
  ];
  const component = module.component === "knowledge" ? "Knowledge module" : module.component === "practical" ? "Practical skill module" : "Work experience module";
  return (
    <div className="mx-4 mt-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <div className="text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">
            {component} · {module.fullCode}
            {module.nqfLevel ? ` · NQF ${module.nqfLevel}` : ""}
            {module.credits ? ` · ${module.credits} credits` : ""}
          </div>
          <h4 className="text-base font-bold">{module.title}</h4>
        </div>
        <Link href={`/studio/${projectId}#unit-${unit}`} scroll={false} className="text-xs text-[var(--muted)] hover:underline">
          Close
        </Link>
      </div>
      <div className="mt-3 grid gap-4 md:grid-cols-2">
        <div>
          <h5 className="mb-1 text-xs font-bold uppercase tracking-wide text-[var(--brand-primary)]">Topics ({module.topics.length})</h5>
          <ul className="space-y-1 text-sm">
            {module.topics.map((t) => (
              <li key={t.code}>
                <span className="font-mono text-xs text-[var(--muted)]">{t.code}</span> {t.title}
                {t.weightPercent ? <span className="text-xs text-[var(--muted)]"> ({t.weightPercent}%)</span> : null}
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h5 className="mb-1 text-xs font-bold uppercase tracking-wide text-[var(--brand-primary)]">Its documents</h5>
          {built.length ? (
            <ul className="space-y-1 text-sm">
              {links.map((l) => (
                <li key={l.label} className={/assessor guide/.test(l.label) ? "pl-4 text-xs" : ""}>
                  {l.file ? (
                    <Link href={`/studio/${projectId}/read/${l.file.id}`} className="font-medium text-[var(--brand-primary)] hover:underline">
                      {l.label}
                    </Link>
                  ) : (
                    <span className="text-[var(--muted)]">{l.label} (not built yet)</span>
                  )}
                  {l.file?.markedAt ? <span title="Marked for editing" className="ml-1.5 inline-block h-2 w-2 rounded-full bg-amber-400 align-middle" /> : null}
                  {l.note ? <span className="text-xs text-[var(--muted)]"> · {l.note}</span> : null}
                </li>
              ))}
              {module.component === "workplace" ? <li className="text-xs text-[var(--muted)]">Work experience is done at the workplace and recorded in the logbook, not in workbooks.</li> : null}
            </ul>
          ) : (
            <p className="text-sm text-[var(--muted)]">
              {/* The Word documents are made only when the whole build ends; the writing before that is kept as it goes (19 December 2026). */}
              {progress ? (
                `Being written: ${progress.done} of ${progress.total} pieces are written so far. The Word documents appear here when the whole build finishes.`
              ) : (
                <>
                  Nothing is built yet. <a href="#build" className="underline underline-offset-2">Build the programme</a> once the study units are approved.
                </>
              )}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
