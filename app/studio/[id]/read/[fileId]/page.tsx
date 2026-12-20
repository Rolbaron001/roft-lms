import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission, requireTenant } from "@/lib/request";
import { getProject, hasStudio, isRunning } from "@/lib/studio/projects";
import { signedOff } from "@/lib/studio/signoff";
import { fileTree, inOrder, type FilingFolder } from "@/lib/programme-filing";
import { AppShell } from "@/components/app-shell";
import { PageReader } from "@/components/page-reader";
import { HoldingFolder, MarkForEditing } from "@/components/holding-folder";

/**
 * A document read on screen, with the programme's filing system beside it
 * (Roland, 16 and 17 December 2026: "Look at a document and move to another";
 * "the folder view should appear in the left panel ... so that one keeps
 * track of where you are"; "Give me space please"). The whole screen's width,
 * so a page reads at 100% or more; a tick marks it for editing, and the
 * marked documents go to the holding folder and come back from it together.
 */
export default async function StudioReadPage({ params }: { params: Promise<{ id: string; fileId: string }> }) {
  const { id, fileId } = await params;
  const tenant = await requireTenant();
  const session = await requirePermission("qualification:manage");
  if (!hasStudio(session)) notFound();
  const found = await getProject(session, id);
  if (!found) notFound();
  const tree = fileTree(found.files.map((f) => ({ id: f.id, path: f.path, kind: f.kind })));
  const all = inOrder(tree);
  const index = all.findIndex((d) => d.id === fileId);
  if (index === -1) notFound();
  const current = all[index];
  const previous = all[index - 1];
  const next = all[index + 1];
  const byId = new Map(found.files.map((f) => [f.id, f]));
  const row = byId.get(current.id);
  const marked = all.filter((d) => byId.get(d.id)?.markedAt).map((d) => ({ id: d.id, name: d.name, folder: d.folder }));
  const programme = `${found.project.saqaId ?? ""} ${found.project.title}`.trim();
  const src = `/studio/${id}/file/${current.id}`;
  // Approved for the LMS, or still in the quality check (20 December 2026).
  const locked = signedOff(found.project);
  const checking = !locked && found.project.status === "built" && !!found.project.approvedAt && !isRunning(id);
  const openKeys = new Set(current.folder.split("/").map((_, i, parts) => parts.slice(0, i + 1).join("/")));

  const folderView = (folder: FilingFolder, depth: number) => (
    <details key={folder.key} open={openKeys.has(folder.key)} className={depth ? "ml-2" : "mb-1"}>
      <summary className={`flex cursor-pointer select-none items-center gap-1.5 rounded-md px-2 py-1 hover:bg-[var(--border)]/40 ${depth ? "text-xs font-semibold text-[var(--muted)]" : "font-semibold"}`}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden className="shrink-0 opacity-60">
          <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
        </svg>
        <span className="truncate">{folder.title}</span>
      </summary>
      <ul className="ml-3 border-l border-[var(--border)]">
        {folder.documents.map((d) => {
          const isMarked = Boolean(byId.get(d.id)?.markedAt);
          const isEdited = Boolean(byId.get(d.id)?.editedAt);
          return (
            <li key={d.id}>
              <Link
                href={`/studio/${id}/read/${d.id}`}
                aria-current={d.id === fileId ? "page" : undefined}
                className={`flex items-center gap-1.5 py-1 pl-3 pr-2 ${d.guide ? "pl-6 text-xs" : ""} ${
                  d.id === fileId ? "-ml-px border-l-2 border-[var(--brand-primary)] font-semibold text-[var(--brand-primary)]" : "text-[var(--muted)] hover:text-[var(--brand-primary)]"
                }`}
              >
                <span className="truncate">{d.guide ? "Assessor guide" : d.label}</span>
                {isMarked ? <span title="Marked for editing" className="ml-auto h-2 w-2 shrink-0 rounded-full bg-amber-400" /> : null}
                {isEdited && !isMarked ? <span title="Corrected by hand" className="ml-auto shrink-0 text-[10px] font-semibold text-emerald-700">edited</span> : null}
              </Link>
            </li>
          );
        })}
        {folder.folders.map((f) => (
          <li key={f.key}>{folderView(f, depth + 1)}</li>
        ))}
      </ul>
    </details>
  );

  return (
    <AppShell tenant={tenant} session={session} wide>
      <Link href={`/studio/${id}#documents`} className="text-sm text-[var(--muted)] hover:underline">
        ← {found.project.title}
      </Link>
      <div className="mt-3 grid gap-5 lg:grid-cols-[19rem_minmax(0,1fr)]">
        <div className="space-y-3 lg:sticky lg:top-4 lg:self-start">
          {found.qualificationId ? (
            <section className="rounded-xl border border-sky-200 bg-sky-50 p-3 text-xs text-sky-950">
              <h2 className="mb-1 font-bold uppercase tracking-wide">In the LMS</h2>
              <p className="mb-2">This programme was sent to the LMS. Its documents are corrected there now, so there is only ever one copy.</p>
              <Link href={`/qualifications/${found.qualificationId}/files`} className="inline-block rounded-md bg-[var(--brand-primary)] px-2.5 py-1 font-medium text-white hover:opacity-90">
                Open its programme files
              </Link>
            </section>
          ) : locked ? (
            // Approved for the LMS (20 December 2026): the upload must be the programme that was signed off.
            <section className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-950">
              <h2 className="mb-1 font-bold uppercase tracking-wide">Approved for the LMS</h2>
              <p className="mb-2">The documents are not changed here any more. To change one, recall the programme from the LMS first.</p>
              <Link href={`/studio/${id}#lms`} className="inline-block rounded-md bg-[var(--brand-primary)] px-2.5 py-1 font-medium text-white hover:opacity-90">
                Where it stands
              </Link>
            </section>
          ) : (
            <>
              <HoldingFolder endpoint={`/studio/${id}/holding`} programme={programme} marked={marked} fileBase={`/studio/${id}/file`} />
              {checking ? (
                <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 text-xs">
                  <h2 className="mb-1 font-bold uppercase tracking-wide text-[var(--brand-primary)]">Quality check</h2>
                  <p className="mb-2 text-[var(--muted)]">When every document has been read and is right, approve the programme for the LMS.</p>
                  <Link href={`/studio/${id}#check`} className="inline-block rounded-md bg-[var(--brand-primary)] px-2.5 py-1 font-medium text-white hover:opacity-90">
                    Approve the programme
                  </Link>
                </section>
              ) : null}
            </>
          )}
          <nav aria-label="Programme folders" className="max-h-[70vh] overflow-y-auto rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 text-sm">
            <div className="mb-2 truncate px-2 text-xs font-bold uppercase tracking-wide text-[var(--brand-primary)]" title={programme}>
              {programme}
            </div>
            {tree.map((folder) => folderView(folder, 0))}
          </nav>
        </div>

        <div className="min-w-0">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs font-semibold uppercase tracking-wide text-[var(--brand-primary)]">{current.folder.replace("/", " › ")}</div>
              <h1 className="text-xl font-bold">{current.label}</h1>
              <div className="text-xs text-[var(--muted)]">
                {current.name} · {index + 1} of {all.length}
                {row?.editedAt ? " · corrected by hand" : ""}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              {found.qualificationId || locked ? null : (
                <MarkForEditing key={`${current.id}-${Boolean(row?.markedAt)}`} endpoint={`/studio/${id}/holding`} fileId={current.id} marked={Boolean(row?.markedAt)} />
              )}
              {previous ? (
                <Link href={`/studio/${id}/read/${previous.id}`} title={previous.label} className="rounded-md border border-[var(--border)] px-3 py-1.5 hover:bg-[var(--border)]/40">
                  ← Previous
                </Link>
              ) : null}
              {next ? (
                <Link href={`/studio/${id}/read/${next.id}`} title={next.label} className="rounded-md bg-[var(--brand-primary)] px-3 py-1.5 font-medium text-white hover:opacity-90">
                  Next: {next.label} →
                </Link>
              ) : null}
            </div>
          </div>
          {current.readable ? (
            <section className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)]">
              <PageReader key={`${current.id}-${row?.storageKey ?? ""}`} src={src} downloadHref={src} kind={/\.pdf$/i.test(current.name) ? "pdf" : "word"} />
            </section>
          ) : (
            <p className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-5 py-4 text-sm text-[var(--muted)]">
              A spreadsheet is not shown on screen. <a href={src} className="font-medium text-[var(--brand-primary)] underline underline-offset-2">Download it</a> to open it in Excel, or mark it for editing.
            </p>
          )}
        </div>
      </div>
    </AppShell>
  );
}
